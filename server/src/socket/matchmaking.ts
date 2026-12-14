import { syntheticMatchPolicy } from '../services/syntheticHistory.js';
// Matchmaking. Stores queued players in Redis (sorted set keyed by rank
// points) so multiple server instances could share the queue. Even running
// single-process, Redis gives us trivial atomic pop semantics.
//
// Flow:
//   1. enqueue(userId): add to queue, find an opponent within ±RANGE_START
//   2. periodic tick: expand match radius after EXPANDED_AFTER seconds
//   3. periodic tick: spawn a bot opponent after BOT_AFTER seconds
//
// We DO NOT poll Redis on a hot loop. Each enqueue triggers an immediate
// match check, and every queued player gets a per-second tick from a single
// timer for radius expansion / bot spawn.

import { redis } from '../db/redis.js';
import { env } from '../config/env.js';
import { findUserById } from '../services/userService.js';
import { getBlockedIdsFor } from '../services/blocksService.js';
import { createBotUser, difficultyForRank, adaptiveDifficulty } from '../ai/bot.js';
import { getRecentResultsSummary } from '../services/matchService.js';
import { logger } from '../utils/logger.js';
import { matchRegistry } from './matchHandler.js';
import { isShuttingDown } from './drain.js';
import type { AppIOServer, AppSocket } from './server.js';

// The matchmaking queue is scoped PER NODE (`mm:queue:{nodeId}`). A node only
// ever enqueues players whose sockets it holds, and only scans its own queue,
// so both sides of every ranked match are guaranteed to live on the same
// instance — which is required because the live match runtime (timers, guess
// handling, in-memory registry) is node-local. This is what makes ranked play
// correct behind a sticky-session load balancer with more than one node. See
// README "Scaling & sticky routing".
const QUEUE_KEY = `mm:queue:${env.nodeId}`;
const META_KEY = (userId: string) => `mm:meta:${env.nodeId}:${userId}`;

/** Drop any stale queue members left over from a previous run of THIS node id
 *  (e.g. a crash without clean shutdown). Safe: the queue only ever holds
 *  this node's own players. */
export async function resetMatchmakingQueue(): Promise<void> {
    try {
        await redis.del(QUEUE_KEY);
    } catch {
        // best-effort
    }
}

/** Lower / upper bound for the randomized "spawn a bot" timeout, ms. Each
 *  enqueued user gets a value picked uniformly from this range so the bot
 *  appearance feels less mechanical. */
const BOT_AFTER_MS_MIN = 8_000;
const BOT_AFTER_MS_MAX = 10_000;

interface QueueMeta {
    userId: string;
    socketId: string;
    rankPoints: number;
    enqueuedAt: number; // ms epoch
    /** Randomized threshold past which we'll spawn a bot for this user.
     *  Picked at enqueue time so the same player gets a stable threshold
     *  for the duration of their queue session. */
    botAfterMs: number;
}

class MatchmakingHub {
    private tickTimer: NodeJS.Timeout | null = null;
    private ticking = false;
    /** Userids we've started a bot match for, so we don't double-spawn. */
    private botSpawning = new Set<string>();

    /** Add a user to the queue and look for a match. */
    async enqueue(io: AppIOServer, socket: AppSocket): Promise<void> {
        if (isShuttingDown()) {
            socket.emit('error', {
                message: 'Server is restarting — try again in a moment.',
            });
            return;
        }
        const session = socket.data.session;
        // Already in a live match? Ignore a stray queue_join (a buggy or
        // modified client) — otherwise startMatch would overwrite this user's
        // byUserId pointer to a second match and desync cleanup of the first.
        if (matchRegistry.isInMatch(session.userId)) {
            return;
        }
        const user = await findUserById(session.userId);
        if (!user) throw new Error('User not found');

        const botAfterMs =
            BOT_AFTER_MS_MIN +
            Math.floor(Math.random() * (BOT_AFTER_MS_MAX - BOT_AFTER_MS_MIN));

        const meta: QueueMeta = {
            userId: user.id,
            socketId: socket.id,
            rankPoints: user.rank_points,
            enqueuedAt: Date.now(),
            botAfterMs,
        };
        // ZADD by rank for cheap range queries.
        await redis.zadd(QUEUE_KEY, user.rank_points, user.id);
        await redis.set(META_KEY(user.id), JSON.stringify(meta), 'EX', 600);
        logger.debug({ userId: user.id, rank: user.rank_points }, 'Enqueued');

        socket.emit('queue_status', { state: 'searching', waitedMs: 0 });
        this.ensureTimer(io);

        await this.tryMatchNow(io, user.id, user.rank_points, env.MATCHMAKING_RANGE_START);
    }

    leave(userId: string): void {
        redis.zrem(QUEUE_KEY, userId).catch(() => {});
        redis.del(META_KEY(userId)).catch(() => {});
        this.botSpawning.delete(userId);
    }

    /** Look for an opponent within `radius` rank points. */
    private async tryMatchNow(
        io: AppIOServer,
        userId: string,
        rankPoints: number,
        radius: number
    ): Promise<void> {
        const lo = rankPoints - radius;
        const hi = rankPoints + radius;
        // ZRANGEBYSCORE (with scores, one round trip) to find candidates;
        // exclude self and anyone blocked in either direction so a blocked pair
        // is never matched. Blocks are only read when someone is in range.
        const flat = await redis.zrangebyscore(QUEUE_KEY, lo, hi, 'WITHSCORES');
        const others: Array<[string, number]> = [];
        for (let i = 0; i < flat.length; i += 2) {
            if (flat[i] !== userId) others.push([flat[i]!, Number(flat[i + 1])]);
        }
        if (others.length === 0) return;
        const blocked = new Set(await getBlockedIdsFor(userId));

        // Pick the closest by rank.
        let bestId: string | null = null;
        let bestDelta = Number.POSITIVE_INFINITY;
        for (const [id, score] of others) {
            if (blocked.has(id)) continue;
            const d = Math.abs(score - rankPoints);
            if (d < bestDelta) {
                bestDelta = d;
                bestId = id;
            }
        }
        if (!bestId) return;

        // Try to atomically remove both — if either is already gone, abort.
        const removed = await redis
            .multi()
            .zrem(QUEUE_KEY, userId)
            .zrem(QUEUE_KEY, bestId)
            .exec();
        if (!removed) return;
        const [r1, r2] = removed;
        if (r1?.[1] !== 1 || r2?.[1] !== 1) {
            // Someone else grabbed the opponent first. Best effort: re-add
            // ourselves if we lost the race, since we still want to play.
            if (r1?.[1] !== 1) return; // we're not in the queue anymore
            // r2 missing: opponent is gone, put us back
            await redis.zadd(QUEUE_KEY, rankPoints, userId);
            return;
        }

        const opponentMetaRaw = await redis.get(META_KEY(bestId));
        const myMetaRaw = await redis.get(META_KEY(userId));
        if (!opponentMetaRaw || !myMetaRaw) {
            // One side's meta TTL expired while its (TTL-less) queue entry
            // lingered. Both were just ZREM'd above — re-enqueue whichever side
            // still has a live meta so an actively-waiting player isn't silently
            // dropped from matchmaking; let the genuinely-stale side fall out.
            if (myMetaRaw) {
                await redis.zadd(QUEUE_KEY, rankPoints, userId);
            } else {
                await redis.del(META_KEY(userId));
            }
            if (opponentMetaRaw) {
                const om: QueueMeta = JSON.parse(opponentMetaRaw);
                await redis.zadd(QUEUE_KEY, om.rankPoints, bestId);
            } else {
                await redis.del(META_KEY(bestId));
            }
            return;
        }
        await redis.del(META_KEY(userId), META_KEY(bestId));
        const oppMeta: QueueMeta = JSON.parse(opponentMetaRaw);
        const myMeta: QueueMeta = JSON.parse(myMetaRaw);

        try {
            await matchRegistry.startMatch(io, {
                p1SocketId: myMeta.socketId,
                p2SocketId: oppMeta.socketId,
                p1UserId: myMeta.userId,
                p2UserId: oppMeta.userId,
                p1IsBot: false,
                p2IsBot: false,
            });
        } catch (err) {
            // Refused because one side got into a match another way while we
            // paired them (friend challenge, private code, Mystery). Put them
            // back instead of dropping them; anything else is unexpected.
            if (!matchRegistry.isBusy(myMeta.userId) && !matchRegistry.isBusy(oppMeta.userId)) throw err;
            await this.putBack(myMeta);
            await this.putBack(oppMeta);
            logger.info({ p1: myMeta.userId, p2: oppMeta.userId }, 'Pairing lost a player to another match; requeued');
        }
    }

    /** Undo taking a player out of the queue for a match that didn't start:
     *  their entry goes back as it was, unless they are in a live match now.
     *  If a match they are still starting does go ahead, it takes them out. */
    private async putBack(m: QueueMeta): Promise<void> {
        if (matchRegistry.isInMatch(m.userId)) return;
        await redis.zadd(QUEUE_KEY, m.rankPoints, m.userId);
        await redis.set(META_KEY(m.userId), JSON.stringify(m), 'EX', 600);
    }

    /**
     * Per-second tick: expand search radius and spawn bots for users that
     * have waited too long.
     */
    private ensureTimer(io: AppIOServer): void {
        if (this.tickTimer) return;
        this.tickTimer = setInterval(() => {
            // A slow tick must not overlap the next one and pile up work.
            if (this.ticking) return;
            this.ticking = true;
            this.tick(io)
                .catch((err) => logger.error({ err }, 'mm tick failed'))
                .finally(() => { this.ticking = false; });
        }, 1000);
    }

    private async tick(io: AppIOServer): Promise<void> {
        const ids = await redis.zrange(QUEUE_KEY, 0, -1);
        if (ids.length === 0) {
            // Idle queue — clear the timer to save CPU.
            if (this.tickTimer) clearInterval(this.tickTimer);
            this.tickTimer = null;
            return;
        }

        const metas = await redis.mget(ids.map(META_KEY));
        for (const metaRaw of metas) {
            if (!metaRaw) continue;
            const meta: QueueMeta = JSON.parse(metaRaw);
            const waited = Date.now() - meta.enqueuedAt;

            // Re-emit status so the client can update its wait UI.
            io.to(meta.socketId).emit('queue_status', {
                state:
                    waited >= meta.botAfterMs
                        ? 'finalizing'
                        : waited >= 5_000
                        ? 'expanded_search'
                        : 'searching',
                waitedMs: waited,
            });

            // Try to match with an expanded radius.
            if (waited >= 5_000) {
                await this.tryMatchNow(
                    io,
                    meta.userId,
                    meta.rankPoints,
                    env.MATCHMAKING_RANGE_EXPANDED
                );
            }

            // Spawn a bot match if the user has waited past their (randomized)
            // threshold.
            if (
                waited >= meta.botAfterMs &&
                !this.botSpawning.has(meta.userId)
            ) {
                this.botSpawning.add(meta.userId);
                this.spawnBotMatch(io, meta).catch((err) => {
                    logger.error({ err, userId: meta.userId }, 'bot match spawn failed');
                    this.botSpawning.delete(meta.userId);
                });
            }
        }
    }

    private async spawnBotMatch(io: AppIOServer, humanMeta: QueueMeta): Promise<void> {
        const policy = await syntheticMatchPolicy();
        if (!policy.allowed || Date.now()-humanMeta.enqueuedAt < humanMeta.botAfterMs*policy.waitMultiplier) { this.botSpawning.delete(humanMeta.userId); return; }
        // Remove the human from the queue first.
        const removed = await redis.zrem(QUEUE_KEY, humanMeta.userId);
        // Someone else matched them already. Clear the flag either way, or no
        // bot would ever be spawned for this player's next search.
        if (removed === 0) { this.botSpawning.delete(humanMeta.userId); return; }
        await redis.del(META_KEY(humanMeta.userId));
        // Matched another way meanwhile: don't create a bot that can't start.
        if (matchRegistry.isBusy(humanMeta.userId)) {
            await this.putBack(humanMeta);
            this.botSpawning.delete(humanMeta.userId);
            logger.info({ userId: humanMeta.userId }, 'Matched another way before the bot match; no bot');
            return;
        }

        // Create a bot user with a fresh realistic username and plausible
        // stats — generated each match so the player doesn't see the same
        // opponent twice.
        const bot = await createBotUser(humanMeta.rankPoints);

        // Adaptive difficulty: rank gives the baseline, recent results
        // shift it. Players on hot streaks get harder bots; players in a
        // slump get a chance to break out.
        const recentSummary = await getRecentResultsSummary(humanMeta.userId);
        const difficulty = adaptiveDifficulty(humanMeta.rankPoints + policy.rankOffset, recentSummary);
        logger.info(
            {
                userId: humanMeta.userId,
                botId: bot.id,
                botName: bot.username,
                difficulty,
                baseDifficulty: difficultyForRank(humanMeta.rankPoints),
                recentSummary,
            },
            'Starting bot match'
        );

        await matchRegistry.startMatch(io, {
            p1SocketId: humanMeta.socketId,
            p2SocketId: null,
            p1UserId: humanMeta.userId,
            p2UserId: bot.id,
            p1IsBot: false,
            p2IsBot: true,
            botDifficulty: difficulty,
        });

        this.botSpawning.delete(humanMeta.userId);
    }
}

export const matchmakingHub = new MatchmakingHub();
matchRegistry.onPlayerMatched.push((userId) => matchmakingHub.leave(userId));
