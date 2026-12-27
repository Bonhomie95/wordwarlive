// Ranked matchmaking.
//
// Flow:
//   1. enqueue(): start the player's search, look for an opponent within ±RANGE_START
//   2. every second: widen the radius after 5 s
//   3. every second: bring in a bot opponent after 8–10 s
//
// A player stays in the queue until their match exists (then onPlayerMatched
// takes them out), so a start that fails costs nobody their search.

import { env } from '../config/env.js';
import { findUserById } from '../services/userService.js';
import { getBlockedIdsFor } from '../services/blocksService.js';
import { syntheticMatchPolicy } from '../services/syntheticHistory.js';
import { createBotUser, difficultyForRank, adaptiveDifficulty } from '../ai/bot.js';
import { getRecentResultsSummary } from '../services/matchService.js';
import { logger } from '../utils/logger.js';
import { matchRegistry } from './matchHandler.js';
import { isShuttingDown } from './drain.js';
import { SearchQueue, sendHome, type Search } from './searchQueue.js';
import type { AppIOServer, AppSocket } from './server.js';

class MatchmakingHub {
    readonly queue = new SearchQueue();
    private tickTimer: NodeJS.Timeout | null = null;
    private ticking = false;

    /** Start (or carry on) this player's search and look for a match. */
    async enqueue(io: AppIOServer, socket: AppSocket): Promise<void> {
        if (isShuttingDown()) return sendHome(io, socket.id);
        const { userId } = socket.data.session;
        // Still in a live match (it started, or went on, while their phone was
        // away): show it. Ignoring them here left the app searching forever.
        if (matchRegistry.isInMatch(userId) && (await matchRegistry.handleResume(io, socket)).ok) return;

        // Before any await, so a Cancel right behind it finds the search.
        const search = this.queue.join(io, socket);
        const user = await findUserById(userId);
        if (!user) throw new Error('User not found');
        search.rankPoints = user.rank_points;
        logger.info({ userId, rank: user.rank_points }, 'Searching');

        io.to(search.socketId).emit('queue_status', { state: 'searching', waitedMs: Date.now() - search.enqueuedAt });
        this.ensureTimer(io);
        await this.tryMatchNow(io, search, env.MATCHMAKING_RANGE_START);
    }

    /** Pair this player with the closest-ranked one within `radius`. */
    private async tryMatchNow(io: AppIOServer, me: Search, radius: number): Promise<void> {
        const gap = (s: Search) => Math.abs(s.rankPoints - me.rankPoints);
        const near = this.queue
            .ready(io)
            .filter((s) => s !== me && gap(s) <= radius)
            .sort((a, b) => gap(a) - gap(b));
        if (near.length === 0) return;
        // A pair blocked in either direction is never matched.
        const blocked = new Set(await getBlockedIdsFor(me.userId));
        const rival = near.find((s) => !blocked.has(s.userId) && this.queue.isReady(io, s));
        if (!rival || !this.queue.isReady(io, me)) return;

        me.starting = rival.starting = true;
        try {
            await matchRegistry.startMatch(io, {
                p1SocketId: me.socketId,
                p2SocketId: rival.socketId,
                p1UserId: me.userId,
                p2UserId: rival.userId,
                p1IsBot: false,
                p2IsBot: false,
            });
        } catch (err) {
            logger.warn({ err, p1: me.userId, p2: rival.userId }, 'Pairing failed; both still searching');
        } finally {
            me.starting = rival.starting = false;
        }
    }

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
        for (const search of this.queue.ready(io)) {
            if (Number.isNaN(search.rankPoints)) continue; // enqueue() is still reading it
            const waited = Date.now() - search.enqueuedAt;
            // Re-emit status so the client can update its wait UI.
            io.to(search.socketId).emit('queue_status', {
                state: waited >= search.botAfterMs ? 'finalizing' : waited >= 5_000 ? 'expanded_search' : 'searching',
                waitedMs: waited,
            });
            if (waited >= 5_000) await this.tryMatchNow(io, search, env.MATCHMAKING_RANGE_EXPANDED);
            if (waited >= search.botAfterMs && this.queue.isReady(io, search)) {
                search.starting = true;
                void this.startBotMatch(io, search)
                    .catch((err) => {
                        // Trying again every second would make a new bot each time.
                        logger.error({ err, userId: search.userId }, 'bot match spawn failed');
                        this.queue.drop(io, search);
                    })
                    .finally(() => { search.starting = false; });
            }
        }
        if (this.queue.size === 0 && this.tickTimer) {
            clearInterval(this.tickTimer);
            this.tickTimer = null;
        }
    }

    private async startBotMatch(io: AppIOServer, search: Search): Promise<void> {
        const policy = await syntheticMatchPolicy();
        if (!policy.allowed || Date.now() - search.enqueuedAt < search.botAfterMs * policy.waitMultiplier) return;

        // A bot user with a fresh realistic username and plausible stats,
        // generated each match so the player doesn't see the same opponent twice.
        const bot = await createBotUser(search.rankPoints);

        // Adaptive difficulty: rank gives the baseline, recent results
        // shift it. Players on hot streaks get harder bots; players in a
        // slump get a chance to break out.
        const recentSummary = await getRecentResultsSummary(search.userId);
        const difficulty = adaptiveDifficulty(search.rankPoints + policy.rankOffset, recentSummary);
        // Cancelled or dropped meanwhile. If they dropped, their search waits for them.
        if (!this.queue.isLive(io, search)) return;
        logger.info(
            {
                userId: search.userId,
                botId: bot.id,
                botName: bot.username,
                difficulty,
                baseDifficulty: difficultyForRank(search.rankPoints),
                recentSummary,
            },
            'Starting bot match'
        );

        await matchRegistry.startMatch(io, {
            p1SocketId: search.socketId,
            p2SocketId: null,
            p1UserId: search.userId,
            p2UserId: bot.id,
            p1IsBot: false,
            p2IsBot: true,
            botDifficulty: difficulty,
        });
    }
}

export const matchmakingHub = new MatchmakingHub();
matchRegistry.onPlayerMatched.push((userId) => matchmakingHub.queue.leave(userId));
