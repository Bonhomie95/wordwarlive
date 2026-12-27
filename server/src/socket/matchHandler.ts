import { col, inTransactionScope, registerIndexes } from '../db/mongo.js';
// Per-match runtime state. The server owns the target word and the clock;
// clients see only their own letters and the opponent's tile colors. Guesses
// are rate-limited via Redis so a malicious client can't hammer the engine.

import { randomUUID } from 'node:crypto';
import { redis } from '../db/redis.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import {
    scoreGuess,
    validateGuess,
    decideOutcome,
    shouldEnd,
    type GuessResult,
    outOfGuesses,
    hintCap,
} from '../game/engine.js';
import { isValidWord, pickRandomWord, rankAwareLength, wordsOfLength } from '../game/words.js';
import {
    findUserById,
    applyMatchResult,
} from '../services/userService.js';
import { computeRankDelta } from '../game/ranks.js';
import { persistMatch, recentWords } from '../services/matchService.js';
import { awardMatchXp } from '../services/battlePassService.js';
import { grantCoins, matchCoins } from '../services/coinsService.js';
import { advanceStreakOnMatchComplete } from '../services/streakService.js';
import { redeemHint, pickHintPosition } from '../services/hintService.js';
import { recordMatchResult } from '../services/leaderboardService.js';
import { updatePeak as updateSeasonPeak } from '../services/rankSeasonService.js';
import { saveReplay } from '../services/replayService.js';
import { warmMeaning } from '../services/wordMeaningService.js';
import { payInviteIfDue } from '../services/inviteService.js';
import { chooseBotGuess, thinkTimeMs, type BotDifficulty } from '../ai/bot.js';
import type { AppIOServer, AppSocket } from './server.js';
import { keepLease, LEASE_MS } from './lease.js';
import type { GuessAck, HintAck, MatchOver, PublicUser } from '../types/index.js';

/** Coins awarded to the winner of a match. Bot games still pay out — the
 *  human earns them, the bot doesn't because we skip applyMatchResult / grants
 *  for the bot side. */

interface ActiveMatch {
    checkpointVersion?: number;
    pendingEnd?: {reason:'time_up'|'engine_decided'|'disconnect';forfeitedSlot?:1|2};
    id: string;
    /** Per-player target words, server-only — never sent until match_over.
     *  Classic matches use the same word for both. Mystery matches give each
     *  player the OPPONENT's submission, so nobody ever races a word they
     *  submitted themselves (instant-win exploit otherwise). Lengths always
     *  match — matchmaking pairs same-length submissions only. */
    p1Word: string;
    p2Word: string;
    p1UserId: string;
    p2UserId: string;
    p1SocketId: string | null;
    p2SocketId: string | null;
    p1IsBot: boolean;
    p2IsBot: boolean;
    p1Guesses: GuessResult[];
    p2Guesses: GuessResult[];
    /** Per-match hint counter. Each player gets ONE hint per match total,
     *  regardless of payment kind (free/credit/coins). */
    p1HintsUsed: number;
    p2HintsUsed: number;
    p1Revealed?: Record<number, string>;
    p2Revealed?: Record<number, string>;
    /** Match mode: 'classic' (rank-aware word) or 'mystery' (player-submitted). */
    mode: 'classic' | 'mystery';
    /** See StartArgs.unranked. */
    unranked?: boolean;
    startedAtMs: number;
    durationMs: number;
    botDifficulty?: BotDifficulty;
    /** Set when match has ended so duplicate end-calls become no-ops. */
    ended: boolean;
    timerHandle: NodeJS.Timeout | null;
    /** Hard-stop timeout at durationMs; cleared on early end. */
    endTimerHandle: NodeJS.Timeout | null;
    botTimerHandle: NodeJS.Timeout | null;
    /** When the pending bot guess fires (epoch ms), and time a Scramble
     *  added while the bot was mid-guess, paid by its next think time. */
    botDueAt?: number;
    botPenaltyMs?: number;
    /** When each player was last heard (any packet: the 5 s pong, a guess…)
     *  and whether their opponent was told they've gone quiet. See
     *  watchConnections. */
    p1HeardAt?: number;
    p2HeardAt?: number;
    p1Quiet?: boolean;
    p2Quiet?: boolean;
    /** Bot match whose player went quiet: when the bot and the clock stopped
     *  to wait. botHeld: a bot guess (due at botDueAt) waits for them too. */
    pausedAt?: number | null;
    botHeld?: boolean;
    /** Lock state — if non-null and in the future, the player can't use
     *  powerups. Set by the opponent's Lock powerup. */
    p1LockedUntilMs: number | null;
    p2LockedUntilMs: number | null;
    /** Emoji-spam rate limit per slot — ms-epoch of last emoji. */
    p1LastEmojiMs?: number;
    p2LastEmojiMs?: number;
}

/** Connection watch (watchConnections). Sockets ping every 5 s (server.ts),
 *  so a player quiet for QUIET_MS has missed a ping and their opponent is told
 *  their connection is weak. Against a person, QUIET_FORFEIT_MS without a word
 *  while the opponent is fine loses the match. A bot waits instead, clock and
 *  guesses paused, for up to BOT_WAIT_MS. */
export const QUIET_MS = 8_000;
const QUIET_FORFEIT_MS = 15_000;
const BOT_WAIT_MS = 10 * 60_000;
/** How long a Scramble jumbles the rival's board (or holds a bot back). */
export const SCRAMBLE_MS = 5_000;

interface StartArgs {
    p1SocketId: string;
    p2SocketId: string | null;
    p1UserId: string;
    p2UserId: string;
    p1IsBot: boolean;
    p2IsBot: boolean;
    botDifficulty?: BotDifficulty;
    /** Optional. If provided, this exact word is used for BOTH players
     *  instead of a picked one. */
    explicitWord?: string;
    /** Optional length for the picked word (private codes); else it follows
     *  the higher rank of the two. */
    wordLength?: number | null;
    /** Optional per-player words (mystery human-vs-human: each player gets
     *  the opponent's submission; mystery-vs-bot). Takes precedence over
     *  explicitWord. Both must be the same length. */
    p1Word?: string;
    p2Word?: string;
    mode?: 'classic' | 'mystery';
    /** Challenge and private-code matches: rank points still move, but no
     *  leaderboard wins, so two accounts can't trade forfeits into prizes. */
    unranked?: boolean;
}

// Wait for every branch before rolling back a shared transaction: Promise.all
// rejects early and could leave sibling writes running after ROLLBACK.
async function allRequired<T extends readonly unknown[] | []>(values: T): Promise<{ -readonly [P in keyof T]: Awaited<T[P]> }> {
    const results = await Promise.allSettled(values);
    const failure = results.find(r => r.status === 'rejected');
    if (failure?.status === 'rejected') throw failure.reason;
    return results.map(r => (r as PromiseFulfilledResult<unknown>).value) as { -readonly [P in keyof T]: Awaited<T[P]> };
}

registerIndexes('match_checkpoints', [
    { key: { id: 1 }, unique: true },
    { key: { node_id: 1, 'state.ended': 1 } },
]);
registerIndexes('node_leases', [{ key: { id: 1 }, unique: true }]);

// Replaces pg_try_advisory_lock: a lease doc per NODE_ID, renewed by a
// heartbeat and expiring on its own if the process dies without releasing.
interface NodeLease { id: string; lease_until: Date }
const LEASE_ACQUIRE_TIMEOUT_MS = 180_000;

export class MatchRegistry {
    private stopLease: (() => void) | null = null;
    async releaseOwnership(): Promise<void> {
        if (!this.stopLease) return;
        this.stopLease(); this.stopLease = null;
        await col<NodeLease>('node_leases').deleteOne({ id: env.nodeId });
    }
    private byMatchId = new Map<string, ActiveMatch>();
    /** userId -> matchId */
    private byUserId = new Map<string, string>();
    /** ONE process-wide 1 Hz ticker drives the clock for every active match,
     *  instead of one setInterval per match. At hundreds/thousands of
     *  concurrent matches this is far cheaper on the event loop and timer
     *  heap. Started lazily when the first match begins, stopped when the
     *  last one ends. */
    private globalTicker: NodeJS.Timeout | null = null;
    private io: AppIOServer | null = null;

    private ensureTicker(io: AppIOServer): void {
        this.io = io;
        if (this.globalTicker) return;
        this.globalTicker = setInterval(() => {
            const server = this.io;
            if (!server) return;
            for (const match of this.byMatchId.values()) {
                if (!match.ended) this.tick(server, match);
            }
        }, 1000);
        // Don't keep the process alive solely for the ticker.
        this.globalTicker.unref?.();
    }

    private stopTickerIfIdle(): void {
        if (this.byMatchId.size === 0 && this.globalTicker) {
            clearInterval(this.globalTicker);
            this.globalTicker = null;
        }
    }

    private recoveredFlag = false;
    /** True once this node holds its lease and has reloaded its checkpoints. */
    isRecovered(): boolean {
        return this.recoveredFlag;
    }

    /** Number of live (not-ended) matches — used by ops/metrics. */
    activeMatchCount(): number {
        return this.byMatchId.size;
    }

    /** Durable state excludes socket IDs and timer handles. Targets remain server-only. */
    async checkpointUser(userId: string): Promise<void> {
        const id = this.byUserId.get(userId);
        const match = id ? this.byMatchId.get(id) : undefined;
        if (match) await this.checkpoint(match);
    }

    private async checkpoint(match: ActiveMatch): Promise<void> {
        match.checkpointVersion = (match.checkpointVersion ?? 0) + 1;
        const state = JSON.parse(JSON.stringify(match, (key, value) =>
            key.endsWith('Handle') || key.endsWith('SocketId') ? null : value)) as ActiveMatch;
        // Upsert only over a live, older checkpoint. If the row exists but is
        // ended / newer, the filter misses and the upsert-insert hits the
        // unique id index — that duplicate is the "DO UPDATE ... WHERE" no-op.
        try {
            await col('match_checkpoints').updateOne(
                {
                    id: match.id,
                    'state.ended': false,
                    $or: [
                        { 'state.checkpointVersion': { $exists: false } },
                        { 'state.checkpointVersion': { $lt: match.checkpointVersion } },
                    ],
                },
                { $set: { state, updated_at: new Date() }, $setOnInsert: { id: match.id, node_id: env.nodeId } },
                { upsert: true }
            );
        } catch (err) {
            if ((err as { code?: number }).code !== 11000) throw err;
        }
    }

    /** Called after listening. Deployments must retain a unique stable NODE_ID. */
    async recover(io: AppIOServer): Promise<number> {
        const leases = col<NodeLease>('node_leases');
        const renew = () => leases.updateOne(
            { id: env.nodeId, lease_until: { $lt: new Date() } },
            { $set: { lease_until: new Date(Date.now() + LEASE_MS) }, $setOnInsert: { id: env.nodeId } },
            { upsert: true }
        );
        // Acquire: insert if absent, or take over an expired lease. A live
        // lease makes the upsert collide on the unique id index (11000).
        // During a rolling deploy the previous instance holds the lease until
        // it is told to stop (which happens once this one is serving), so
        // keep trying for a while instead of dying.
        const deadline = Date.now() + LEASE_ACQUIRE_TIMEOUT_MS;
        let heldUntil = 0;
        for (;;) {
            try { heldUntil = Date.now() + LEASE_MS; await renew(); break; } catch (err) {
                if ((err as { code?: number }).code !== 11000) throw err;
                if (Date.now() > deadline) throw new Error('NODE_ID is already running; use one unique stable NODE_ID per instance.');
                logger.warn({ nodeId: env.nodeId }, 'Match ownership lease held by another instance; retrying');
                await new Promise((r) => setTimeout(r, 2_000));
            }
        }
        // Heartbeat renews our own (unexpired) lease. A DB outage that outlasts
        // it kills the node like the old advisory-lock connection error did.
        this.stopLease = keepLease(
            (until) => leases.updateOne({ id: env.nodeId }, { $set: { lease_until: until } }),
            heldUntil,
            () => { logger.fatal({ nodeId: env.nodeId }, 'Match ownership lease lost'); process.exit(1); },
            (err) => logger.warn({ err }, 'Match ownership lease renewal failed; retrying'),
        );
        const rows = await col<{ state: ActiveMatch }>('match_checkpoints')
            .find({ node_id: env.nodeId, 'state.ended': false }, { projection: { _id: 0, state: 1 } })
            .toArray();
        for (const row of rows) {
            const match = row.state;
            match.p1SocketId = null; match.p2SocketId = null;
            match.timerHandle = null; match.endTimerHandle = null; match.botTimerHandle = null;
            // Everyone gets a fresh QUIET_FORFEIT_MS to reconnect after a restart.
            match.p1HeardAt = match.p2HeardAt = Date.now();
            this.byMatchId.set(match.id, match);
            this.byUserId.set(match.p1UserId, match.id); this.byUserId.set(match.p2UserId, match.id);
            // A paused clock stands still.
            const remaining = Math.max(0, match.startedAtMs + match.durationMs - (match.pausedAt ?? Date.now()));
            if (match.pendingEnd || !remaining || shouldEnd(match.p1Guesses, match.p2Guesses)) {
                await this.endMatch(io, match, match.pendingEnd ?? { reason: remaining ? 'engine_decided' : 'time_up' });
                continue;
            }
            this.ensureTicker(io);
            if (!match.pausedAt) match.endTimerHandle = setTimeout(() => { void this.endMatch(io, match, { reason: 'time_up' }).catch((err) => logger.error({ err }, 'Recovered match settlement failed')); }, remaining);
            if(match.p1IsBot || match.p2IsBot) this.scheduleBotGuess(io, match);
        }
        // Ended checkpoints commit atomically with all rewards and prevent replay after a crash.
        await col('match_checkpoints').deleteMany({
            node_id: env.nodeId, 'state.ended': true, updated_at: { $lt: new Date(Date.now() - 7 * 86_400_000) },
        });
        this.recoveredFlag = true;
        return rows.length;
    }

    private startingPlayers = new Set<string>();
    /** Called with each player's id as a match starts. The queues subscribe, so
     *  a player matched any other way (friend challenge, private code, the other
     *  queue) can't be paired again from an entry they left behind. */
    readonly onPlayerMatched: Array<(userId: string) => void> = [];

    /** In a match or starting one: what startMatch refuses. */
    isBusy(userId: string): boolean {
        return this.byUserId.has(userId) || this.startingPlayers.has(userId);
    }

    async startMatch(io: AppIOServer, args: StartArgs): Promise<void> {
        const ids = [args.p1UserId, args.p2UserId];
        if (ids[0] === ids[1] || ids.some((id) => this.isBusy(id))) {
            throw new Error('Player already has an active match');
        }
        ids.forEach((id) => this.startingPlayers.add(id));
        try { await this.createMatch(io, args); }
        finally { ids.forEach((id) => this.startingPlayers.delete(id)); }
    }

    private async createMatch(io: AppIOServer, args: StartArgs): Promise<void> {
        // Co-location guard. The live match runtime is node-local, so BOTH
        // human sockets must be connected to THIS instance. `io.sockets.sockets`
        // only contains sockets on the local node (the Redis adapter routes
        // emits cross-node, but inbound events land on whichever node holds the
        // socket). Ranked matchmaking guarantees this by construction (per-node
        // queue); friend challenges / private joins can span nodes, so we check
        // and refuse rather than start a match whose guesses would silently
        // fail on the other node. See README "Scaling & sticky routing".
        const p1Local = io.sockets.sockets.has(args.p1SocketId);
        const p2Local =
            args.p2IsBot ||
            args.p2SocketId == null ||
            io.sockets.sockets.has(args.p2SocketId);
        if (!p1Local || !p2Local) {
            logger.warn(
                {
                    p1UserId: args.p1UserId,
                    p2UserId: args.p2UserId,
                    p1Local,
                    p2Local,
                },
                'Refusing to start a match whose players are not on the same node'
            );
            const msg = {
                message:
                    'Could not start the match — the other player is on a different server. Please try again.',
            };
            if (args.p1SocketId) io.to(args.p1SocketId).emit('error', msg);
            if (args.p2SocketId) io.to(args.p2SocketId).emit('error', msg);
            throw new Error('Match players not co-located on this node');
        }

        const [p1, p2] = await Promise.all([
            findUserById(args.p1UserId),
            findUserById(args.p2UserId),
        ]);
        if (!p1 || !p2) throw new Error('Player(s) not found for match');

        let { p1Word, p2Word } = args;
        if (!p1Word || !p2Word) {
            p1Word = p2Word =
                args.explicitWord ??
                pickRandomWord(
                    args.wordLength ?? rankAwareLength(Math.max(p1.rank_points, p2.rank_points)),
                    await recentWords([p1.id, p2.id])
                );
        }
        if (p1Word.length !== p2Word.length) {
            throw new Error('Per-player words must be the same length');
        }

        const match: ActiveMatch = {
            id: randomUUID(),
            p1Word,
            p2Word,
            mode: args.mode ?? 'classic',
            unranked: args.unranked ?? false,
            p1UserId: p1.id,
            p2UserId: p2.id,
            p1SocketId: args.p1SocketId,
            p2SocketId: args.p2SocketId,
            p1IsBot: args.p1IsBot,
            p2IsBot: args.p2IsBot,
            p1Guesses: [],
            p2Guesses: [],
            p1HintsUsed: 0,
            p2HintsUsed: 0,
            startedAtMs: Date.now(),
            durationMs: env.MATCH_DURATION_SECONDS * 1000,
            botDifficulty: args.botDifficulty,
            ended: false,
            timerHandle: null,
            endTimerHandle: null,
            botTimerHandle: null,
            p1HeardAt: Date.now(),
            p2HeardAt: Date.now(),
            p1LockedUntilMs: null,
            p2LockedUntilMs: null,
        };
        this.byMatchId.set(match.id, match);
        this.byUserId.set(p1.id, match.id);
        this.byUserId.set(p2.id, match.id);

        try { await this.checkpoint(match); }
        catch (error) {
            this.byMatchId.delete(match.id);this.byUserId.delete(p1.id);this.byUserId.delete(p2.id);
            throw error;
        }
        // Only now that the match exists: a refused start must not cost anyone their queue spot.
        for (const id of [p1.id, p2.id]) this.onPlayerMatched.forEach((leaveQueue) => leaveQueue(id));
        // The results screen shows each answer's meaning: look it up while the match runs.
        for (const w of new Set([p1Word, p2Word])) warmMeaning(w);
        const p1Public: PublicUser = userToPublic(p1);
        const p2Public: PublicUser = userToPublic(p2);

        if (match.p1SocketId) {
            io.to(match.p1SocketId).emit('match_found', {
                matchId: match.id,
                wordLength: p1Word.length,
                durationSeconds: env.MATCH_DURATION_SECONDS,
                you: p1Public,
                opponent: p2Public,
                slot: 1,
                mode: match.mode,
            });
            io.to(match.p1SocketId).emit('match_start', {
                matchId: match.id,
                startedAt: match.startedAtMs,
            });
        }
        if (match.p2SocketId) {
            io.to(match.p2SocketId).emit('match_found', {
                matchId: match.id,
                wordLength: p2Word.length,
                durationSeconds: env.MATCH_DURATION_SECONDS,
                you: p2Public,
                opponent: p1Public,
                slot: 2,
                mode: match.mode,
            });
            io.to(match.p2SocketId).emit('match_start', {
                matchId: match.id,
                startedAt: match.startedAtMs,
            });
        }

        // Per-second clock is driven by the shared global ticker (started
        // here if it isn't already running). A per-match hard-stop timer
        // still guarantees the match ends exactly at durationMs even if a
        // tick is briefly delayed.
        this.ensureTicker(io);
        match.endTimerHandle = setTimeout(
            () => this.endMatch(io, match, { reason: 'time_up' }).catch(() => {}),
            match.durationMs
        );

        // Bot guess loop, if applicable.
        if (args.p1IsBot || args.p2IsBot) {
            this.scheduleBotGuess(io, match);
        }

        logger.info(
            {
                matchId: match.id,
                p1: p1.username,
                p2: p2.username,
                wordLength: p1Word.length,
                botGame: args.p1IsBot || args.p2IsBot,
            },
            'Match started'
        );
    }

    /** Per-second clock tick — emit msRemaining to both sides. */
    private tick(io: AppIOServer, match: ActiveMatch): void {
        if (match.ended) return;
        this.watchConnections(io, match);
        // A bot waiting for its player: the clock stands still.
        if (match.pausedAt || this.settling.has(match.id)) return;
        const elapsed = Date.now() - match.startedAtMs;
        const remaining = Math.max(0, match.durationMs - elapsed);
        if (match.p1SocketId)
            io.to(match.p1SocketId).emit('match_tick', { msRemaining: remaining });
        if (match.p2SocketId)
            io.to(match.p2SocketId).emit('match_tick', { msRemaining: remaining });
        if (remaining === 0 && !match.ended) {
            this.endMatch(io, match, { reason: 'time_up' }).catch(() => {});
        }
    }

    /**
     * Who has gone quiet (QUIET_MS without a packet, or no socket). Against a
     * person: tell the other player, and at QUIET_FORFEIT_MS hand them the
     * win, but only while they are fine themselves, so a server hiccup that
     * silences both never decides a match. Against a bot: pause the bot and
     * the clock until the player is back (BOT_WAIT_MS at most).
     */
    private watchConnections(io: AppIOServer, match: ActiveMatch): void {
        if (this.settling.has(match.id)) return;
        const now = Date.now();
        const heard = (socketId: string | null, last = now) =>
            Math.max(last, (socketId && io.sockets.sockets.get(socketId)?.data.heardAt) || 0);
        match.p1HeardAt = heard(match.p1SocketId, match.p1HeardAt);
        match.p2HeardAt = heard(match.p2SocketId, match.p2HeardAt);
        const quiet1 = now - match.p1HeardAt;
        const quiet2 = now - match.p2HeardAt;
        const gone1 = !match.p1SocketId || quiet1 >= QUIET_MS;
        const gone2 = !match.p2SocketId || quiet2 >= QUIET_MS;

        if (match.p1IsBot || match.p2IsBot) {
            const human: 1 | 2 = match.p1IsBot ? 2 : 1;
            if (!(human === 1 ? gone1 : gone2)) this.resumeForPlayer(io, match);
            else if (!match.pausedAt) this.pauseForPlayer(match);
            else if (now - match.pausedAt >= BOT_WAIT_MS) {
                logger.info({ matchId: match.id, slot: human }, 'Player never came back to a bot match — forfeit');
                void this.endMatch(io, match, { reason: 'disconnect', forfeitedSlot: human }).catch((err) => logger.error({ err }, 'forfeit failed'));
            }
            return;
        }

        const sides = [
            { slot: 1 as const, gone: gone1, quiet: quiet1, told: !!match.p1Quiet, rival: match.p2SocketId },
            { slot: 2 as const, gone: gone2, quiet: quiet2, told: !!match.p2Quiet, rival: match.p1SocketId },
        ];
        for (const side of sides) {
            if (side.gone === side.told) continue;
            if (side.slot === 1) match.p1Quiet = side.gone;
            else match.p2Quiet = side.gone;
            if (side.rival) {
                io.to(side.rival).emit('opponent_connection', side.gone
                    ? { state: 'weak', forfeitInMs: Math.max(0, QUIET_FORFEIT_MS - side.quiet) }
                    : { state: 'ok' });
            }
        }
        const loser = quiet1 >= QUIET_FORFEIT_MS && !gone2 ? 1 : quiet2 >= QUIET_FORFEIT_MS && !gone1 ? 2 : null;
        if (loser) {
            logger.info({ matchId: match.id, slot: loser }, 'Player quiet too long — opponent wins');
            void this.endMatch(io, match, { reason: 'disconnect', forfeitedSlot: loser }).catch((err) => logger.error({ err }, 'forfeit failed'));
        }
    }

    /** Bot match: stop the clock and the bot's next guess until the player is back. */
    private pauseForPlayer(match: ActiveMatch): void {
        if (match.pausedAt || match.ended) return;
        match.pausedAt = Date.now();
        if (match.endTimerHandle) { clearTimeout(match.endTimerHandle); match.endTimerHandle = null; }
        if (match.botTimerHandle) { clearTimeout(match.botTimerHandle); match.botTimerHandle = null; match.botHeld = true; }
        logger.info({ matchId: match.id }, 'Bot match paused until its player is back');
    }

    /** The player is back: restart the clock and the bot where they stopped. */
    private resumeForPlayer(io: AppIOServer, match: ActiveMatch): void {
        if (!match.pausedAt || match.ended) return;
        const pausedFor = Date.now() - match.pausedAt;
        match.pausedAt = null;
        match.startedAtMs += pausedFor;
        const remaining = Math.max(0, match.startedAtMs + match.durationMs - Date.now());
        match.endTimerHandle = setTimeout(() => this.endMatch(io, match, { reason: 'time_up' }).catch(() => {}), remaining);
        if (match.botHeld && match.botDueAt) {
            match.botHeld = false;
            match.botDueAt += pausedFor;
            match.botTimerHandle = setTimeout(() => this.botStep(io, match), Math.max(0, match.botDueAt - Date.now()));
        }
        logger.info({ matchId: match.id, pausedFor }, 'Bot match resumed');
    }

    /** True if the user is currently assigned to a live (not-ended) match.
     *  Used by friend-challenge to refuse pulling someone into a 2nd game. */
    isInMatch(userId: string): boolean {
        const matchId = this.byUserId.get(userId);
        if (!matchId) return false;
        const match = this.byMatchId.get(matchId);
        return !!match && !match.ended;
    }

    /** Their match, if any, sends to this connection. */
    isAttached(socket: AppSocket): boolean {
        const match = this.byMatchId.get(this.byUserId.get(socket.data.session.userId) ?? '');
        return match?.p1SocketId === socket.id || match?.p2SocketId === socket.id;
    }

    async handleGuess(
        io: AppIOServer,
        socket: AppSocket,
        rawGuess: string
    ): Promise<GuessAck> {
        const userId = socket.data.session.userId;
        const matchId = this.byUserId.get(userId);
        if (!matchId) return { ok: false, error: 'Not in a match', errorCode: 'GAME_NOT_ACTIVE' };
        const match = this.byMatchId.get(matchId);
        if (!match || match.ended) return { ok: false, error: 'Game not active', errorCode: 'GAME_NOT_ACTIVE' };

        const isP1 = match.p1UserId === userId;
        const target = isP1 ? match.p1Word : match.p2Word;
        const list = isP1 ? match.p1Guesses : match.p2Guesses;
        // Six guesses and done: a 7th (even a correct one) must not count.
        if (outOfGuesses(list)) return { ok: false, error: 'No guesses left', errorCode: 'NO_GUESSES_LEFT' };

        // Validate BEFORE the rate limit so a typo ("not in word list")
        // doesn't burn the cooldown and lock the player out for 2s.
        const guess = rawGuess.trim().toUpperCase();
        const valError = validateGuess(guess, target.length, isValidWord);
        if (valError) return { ok: false, error: valError.message, errorCode: valError.code };

        // Rate limit via Redis. SET NX PX with the duration we want between
        // guesses for this user. If the key exists, it's too soon.
        const rlKey = `rl:guess:${userId}`;
        const ok = await redis.set(rlKey, '1', 'PX', env.GUESS_RATE_LIMIT_MS, 'NX');
        if (ok !== 'OK') return { ok: false, error: 'Slow down', errorCode: 'RATE_LIMITED' };

        const result = scoreGuess(guess, target);
        list.push(result);
        const guessIndex = list.length - 1;

        // Broadcast — both players see the tiles, but only the guesser sees
        // the literal letters.
        const myPayload = {
            matchId: match.id,
            side: 'me' as const,
            guessIndex,
            guess: result.guess,
            tiles: result.tiles,
            solved: result.solved,
        };
        const oppPayload = {
            matchId: match.id,
            side: 'opponent' as const,
            guessIndex,
            guess: null,
            tiles: result.tiles,
            solved: result.solved,
        };
        if (isP1) {
            if (match.p1SocketId) io.to(match.p1SocketId).emit('guess_result', myPayload);
            if (match.p2SocketId) io.to(match.p2SocketId).emit('guess_result', oppPayload);
        } else {
            if (match.p2SocketId) io.to(match.p2SocketId).emit('guess_result', myPayload);
            if (match.p1SocketId) io.to(match.p1SocketId).emit('guess_result', oppPayload);
        }

        await this.checkpoint(match);
        if (shouldEnd(match.p1Guesses, match.p2Guesses)) {
            await this.endMatch(io, match, { reason: 'engine_decided' });
        }
        return { ok: true };
    }

    /**
     * Power-up handling.
     *
     * - REVEAL: tell only the requesting player one position+letter that
     *   they haven't yet greened. Consumes 1 from inventory.
     * - SCRAMBLE: for SCRAMBLE_MS the opposing player's board shows its
     *   letters in jumbled positions (visual only: their guesses submit as
     *   typed). A bot opponent loses the same time instead: its next guess
     *   comes SCRAMBLE_MS later. Consumes 1 from inventory.
     * - LOCK: opposing player can't use powerups for 8 seconds. Server
     *   tracks lock expiry on the match record. Consumes 1.
     *
     * Note on inventory: we decrement on use (not on award) so failed
     * uses (e.g. tried to scramble after match ended) don't consume.
     */
    private itemRequests = new Set<string>();
    async handlePowerUp(io: AppIOServer, socket: AppSocket, kind: 'reveal' | 'scramble' | 'lock', target: number | null, typed?: string): Promise<{ ok: boolean; error?: string }> {
        const userId = socket.data.session.userId;
        if (this.itemRequests.has(userId)) return { ok: false, error: 'Wait for the previous item request.' };
        this.itemRequests.add(userId);
        try { return await this.usePowerUp(io, socket, kind, target, typed); }
        finally { this.itemRequests.delete(userId); }
    }

    private async usePowerUp(
        io: AppIOServer,
        socket: AppSocket,
        kind: 'reveal' | 'scramble' | 'lock',
        _targetGuessIndex: number | null,
        typed?: string
    ): Promise<{ ok: boolean; error?: string }> {
        const userId = socket.data.session.userId;
        const matchId = this.byUserId.get(userId);
        if (!matchId) return { ok: false, error: 'Not in a match' };
        const match = this.byMatchId.get(matchId);
        if (!match || match.ended) return { ok: false, error: 'Game not active' };

        const isP1 = match.p1UserId === userId;
        const lockedUntil = isP1 ? match.p1LockedUntilMs : match.p2LockedUntilMs;
        if (lockedUntil && Date.now() < lockedUntil) {
            return {
                ok: false,
                error: 'Your powerups are locked. Wait a moment.',
            };
        }

        const revealed = isP1 ? (match.p1Revealed ??= {}) : (match.p2Revealed ??= {});
        const pick = kind === 'reveal' ? pickHintPosition(isP1 ? match.p1Word : match.p2Word, isP1 ? match.p1Guesses : match.p2Guesses, Object.keys(revealed).map(Number), typed) : null;
        if (kind === 'reveal' && !pick) return { ok: false, error: 'Nothing left to reveal: every letter is already in place.' };

        // Check + decrement inventory atomically. `kind` is whitelisted below
        // (never trust the wire type at runtime) and mapped to a fixed column
        // name — no client string is ever interpolated into the update.
        const COLS = {
            reveal: 'powerup_reveal',
            scramble: 'powerup_scramble',
            lock: 'powerup_lock',
        } as const;
        const field = COLS[kind];
        if (!field) return { ok: false, error: 'Unknown powerup' };
        const updated = await col('users').findOneAndUpdate(
            { id: userId, [field]: { $gt: 0 } },
            { $inc: { [field]: -1 }, $set: { updated_at: new Date() } },
            { returnDocument: 'after', projection: { _id: 0, [field]: 1 } }
        );
        if (!updated) {
            return { ok: false, error: `You have no ${kind} powerups left.` };
        }

        const opponentSocketId = isP1 ? match.p2SocketId : match.p1SocketId;

        // The match can end while the inventory update is waiting on the DB.
        if (match.ended) {
            await col('users').updateOne({ id: userId }, { $inc: { [field]: 1 } });
            return { ok: false, error: 'Game not active' };
        }
        if (kind === 'reveal' && pick) {
            revealed[pick.position] = pick.letter;
            socket.emit('powerup_reveal_letter', pick);
            return { ok: true };
        }

        if (kind === 'scramble') {
            if (isP1 ? match.p2IsBot : match.p1IsBot) this.delayBot(io, match, SCRAMBLE_MS);
            else if (opponentSocketId) io.to(opponentSocketId).emit('opponent_scramble', { durationMs: SCRAMBLE_MS });
            return { ok: true };
        }

        if (kind === 'lock') {
            const LOCK_DURATION_MS = 8_000;
            const lockUntil = Date.now() + LOCK_DURATION_MS;
            if (isP1) match.p2LockedUntilMs = lockUntil;
            else match.p1LockedUntilMs = lockUntil;
            if (opponentSocketId) {
                io.to(opponentSocketId).emit('powerup_locked', {
                    durationMs: LOCK_DURATION_MS,
                });
            }
            return { ok: true };
        }

        return { ok: false, error: 'Unknown powerup' };
    }

    /**
     * Forward an emoji reaction to the opponent. Server-side rate limit:
     * one emoji per user per 1.5s. Outside whitelist → silently dropped.
     */
    async handleEmoji(io: AppIOServer, socket: AppSocket, emoji: string): Promise<void> {
        const userId = socket.data.session.userId;
        const matchId = this.byUserId.get(userId);
        if (!matchId) return;
        const match = this.byMatchId.get(matchId);
        if (!match || match.ended) return;

        // Whitelist of safe emojis. Anything outside this is dropped.
        const ALLOWED = new Set(['👍', '😂', '😮', '🔥', '🤔', '🤯', '🎉', '😭']);
        if (!ALLOWED.has(emoji)) return;

        // Rate limit: stash last-emoji timestamp on the match record.
        const isP1 = match.p1UserId === userId;
        const now = Date.now();
        const lastKey = isP1 ? 'p1LastEmojiMs' : 'p2LastEmojiMs';
        const last = match[lastKey] ?? 0;
        if (now - last < 1500) return;
        match[lastKey] = now;

        const opponentSocketId = isP1 ? match.p2SocketId : match.p1SocketId;
        if (opponentSocketId) {
            io.to(opponentSocketId).emit('opponent_emoji', { emoji });
        }
    }

    async handleHint(socket: AppSocket, typed?: string): Promise<HintAck> {
        const id = socket.data.session.userId;
        if (this.itemRequests.has(id)) return { ok: false, error: 'Wait for the previous item request.', errorCode: 'PER_MATCH_LIMIT' };
        this.itemRequests.add(id);
        try { return await this.useHint(socket, typed); }
        finally { this.itemRequests.delete(id); }
    }

    private async useHint(socket: AppSocket, typed?: string): Promise<HintAck> {
        const userId = socket.data.session.userId;
        const matchId = this.byUserId.get(userId);
        if (!matchId) {
            return {
                ok: false,
                error: 'Not in a match',
                errorCode: 'GAME_NOT_ACTIVE',
            };
        }
        const match = this.byMatchId.get(matchId);
        if (!match || match.ended) {
            return {
                ok: false,
                error: 'Game not active',
                errorCode: 'GAME_NOT_ACTIVE',
            };
        }
        const isP1 = match.p1UserId === userId;
        const history = isP1 ? match.p1Guesses : match.p2Guesses;
        const usedSoFar = isP1 ? match.p1HintsUsed : match.p2HintsUsed;
        const target = isP1 ? match.p1Word : match.p2Word;

        // Word-length-aware: 1 hint for 4-5 letters, 2 for 6+ (hintCap).
        const cap = hintCap(target.length);
        if (usedSoFar >= cap) {
            return {
                ok: false,
                error:
                    cap === 1
                        ? 'You already used your hint for this match.'
                        : `You've used both hints for this match.`,
                errorCode: 'PER_MATCH_LIMIT',
            };
        }

        const result = await redeemHint({
            userId,
            matchId: match.id,
            target,
            history,
            excluded: Object.keys((isP1 ? match.p1Revealed : match.p2Revealed) ?? {}).map(Number),
            typed,
        });
        if (!result.ok) {
            const message =
                result.error === 'NO_POSITIONS_LEFT'
                    ? 'Nothing left to hint: every letter is already in place.'
                    : result.error === 'NOT_AFFORDABLE'
                    ? 'Not enough coins to buy a hint.'
                    : result.error === 'PER_MATCH_LIMIT'
                    ? 'You already used your hint for this match.'
                    : 'Hint unavailable.';
            return {
                ok: false,
                error: message,
                errorCode: result.error,
            };
        }

        const revealed = isP1 ? (match.p1Revealed ??= {}) : (match.p2Revealed ??= {});
        revealed[result.position] = result.letter;
        // Successful redeem — burn the per-match slot.
        if (isP1) match.p1HintsUsed += 1;
        else match.p2HintsUsed += 1;

        return {
            ok: true,
            position: result.position,
            letter: result.letter,
            paidWith: result.paidWith,
            coinsSpent: result.coinsSpent,
            coinsRemaining: result.coinsRemaining,
            hintCreditsRemaining: result.hintCreditsRemaining,
            // No more free hints possible in THIS match (cap already burned).
            freeRemaining: false,
            lifetimeHintsUsed: result.lifetimeHintsUsed,
        };
    }

    /**
     * Player's socket disconnected mid-match. We only clear their socketId so
     * we stop sending to a dead socket; watchConnections (every tick) decides
     * what happens: against a person, the silence counts from their last
     * packet and loses the match at QUIET_FORFEIT_MS; against a bot, the bot
     * and the clock wait. A player who calls match_resume in time is
     * reattached with a fresh socket id.
     */
    async handleDisconnect(io: AppIOServer, socket: AppSocket): Promise<void> {
        const userId = socket.data.session.userId;
        const matchId = this.byUserId.get(userId);
        if (!matchId) return;
        const match = this.byMatchId.get(matchId);
        if (!match || match.ended) return;

        const isP1 = match.p1UserId === userId;
        // Only respond if this is the CURRENT socket — a stale disconnect
        // from a socket the player has already replaced shouldn't kick in.
        const currentSocketId = isP1 ? match.p1SocketId : match.p2SocketId;
        if (currentSocketId !== null && currentSocketId !== socket.id) return;

        if (isP1) match.p1SocketId = null;
        else match.p2SocketId = null;

        logger.info(
            { matchId: match.id, userId, slot: isP1 ? 1 : 2 },
            'Player dropped'
        );
        void io;
    }

    /**
     * Player came back. Reattach their new socket to the match, cancel the
     * grace timer, and replay current state so the UI snaps back to where
     * the match actually is. Called on the new socket via match_resume.
     *
     * If the player's match has already ended (e.g. opponent solved while
     * they were dropped), we emit `match_over` on the new socket so the
     * loss screen renders correctly.
     */
    /**
     * Explicit forfeit by the player. Different from disconnect:
     *   - No grace period — match ends immediately
     *   - Quitter is recorded as the loser (same outcome as going quiet
     *     for QUIET_FORFEIT_MS would have produced)
     *
     * Used when the user taps the "Quit Match" button. The opponent
     * sees match_over right away rather than waiting out the silence.
     */
    async handleQuit(
        io: AppIOServer,
        socket: AppSocket
    ): Promise<{ ok: boolean; reason?: string }> {
        const userId = socket.data.session.userId;
        const matchId = this.byUserId.get(userId);
        if (!matchId) return { ok: false, reason: 'No active match' };
        const match = this.byMatchId.get(matchId);
        if (!match || match.ended) return { ok: false, reason: 'Match not active' };

        const slot: 1 | 2 = match.p1UserId === userId ? 1 : 2;
        logger.info(
            { matchId: match.id, userId, slot },
            'Player quit — forfeiting immediately'
        );
        await this.endMatch(io, match, { reason: 'disconnect', forfeitedSlot: slot });
        return { ok: true };
    }

    async handleResume(
        io: AppIOServer,
        socket: AppSocket
    ): Promise<{ ok: boolean; reason?: string }> {
        const userId = socket.data.session.userId;
        const matchId = this.byUserId.get(userId);
        if (!matchId) return { ok: false, reason: 'No active match' };
        const match = this.byMatchId.get(matchId);
        if (!match) return { ok: false, reason: 'Match not found' };
        if (match.ended) {
            // Match ended while player was away. The match_over emit
            // already happened with their old socket. We can't replay it
            // — the registry deletes ended matches. So tell the client
            // to navigate to home and refresh /me, where their stats
            // reflect the result.
            return { ok: false, reason: 'Match already ended' };
        }

        const isP1 = match.p1UserId === userId;
        if (isP1) {
            match.p1SocketId = socket.id;
            match.p1HeardAt = Date.now();
        } else {
            match.p2SocketId = socket.id;
            match.p2HeardAt = Date.now();
        }
        // Back in a bot match: restart its clock before we replay it.
        this.resumeForPlayer(io, match);

        // Replay match state to the new socket — match_found re-establishes
        // opponent info, then match_start so the client phase flips to
        // 'playing', then we send each historical guess so the grids fill.
        const elapsed = Date.now() - match.startedAtMs;
        const remaining = Math.max(0, match.durationMs - elapsed);
        const opponent: PublicUser = isP1
            ? await this.publicUserFor(match.p2UserId)
            : await this.publicUserFor(match.p1UserId);
        const me: PublicUser = isP1
            ? await this.publicUserFor(match.p1UserId)
            : await this.publicUserFor(match.p2UserId);

        socket.emit('match_found', {
            matchId: match.id,
            wordLength: (isP1 ? match.p1Word : match.p2Word).length,
            durationSeconds: Math.ceil(match.durationMs / 1000),
            slot: isP1 ? 1 : 2,
            you: me,
            opponent,
            mode: match.mode,
        });
        socket.emit('match_start', {
            matchId: match.id,
            startedAt: match.startedAtMs,
        });
        // Re-send tile colors so the grids fill in.
        const myHistory = isP1 ? match.p1Guesses : match.p2Guesses;
        const oppHistory = isP1 ? match.p2Guesses : match.p1Guesses;
        for (let i = 0; i < myHistory.length; i++) {
            socket.emit('guess_result', {
                matchId: match.id,
                side: 'me',
                guessIndex: i,
                guess: myHistory[i]!.guess,
                tiles: myHistory[i]!.tiles,
                solved: myHistory[i]!.tiles.every((t) => t === 'correct'),
            });
        }
        for (let i = 0; i < oppHistory.length; i++) {
            socket.emit('guess_result', {
                matchId: match.id,
                side: 'opponent',
                guessIndex: i,
                guess: null,
                tiles: oppHistory[i]!.tiles,
                solved: oppHistory[i]!.tiles.every((t) => t === 'correct'),
            });
        }
        for (const [position, letter] of Object.entries((isP1 ? match.p1Revealed : match.p2Revealed) ?? {})) {
            socket.emit('powerup_reveal_letter', { position: Number(position), letter });
        }
        const lockedUntil = isP1 ? match.p1LockedUntilMs : match.p2LockedUntilMs;
        if (lockedUntil && lockedUntil > Date.now()) socket.emit('powerup_locked', { durationMs: lockedUntil - Date.now() });
        socket.emit('match_tick', { msRemaining: remaining });
        if (isP1 ? match.p2Quiet : match.p1Quiet) {
            const quietFor = Date.now() - ((isP1 ? match.p2HeardAt : match.p1HeardAt) ?? Date.now());
            socket.emit('opponent_connection', { state: 'weak', forfeitInMs: Math.max(0, QUIET_FORFEIT_MS - quietFor) });
        }
        return { ok: true };
    }

    /** Hydrate a public-user view for the resume payload. */
    private async publicUserFor(userId: string): Promise<PublicUser> {
        const u = await findUserById(userId);
        if (!u) throw new Error(`User ${userId} not found`);
        return {
            id: u.id,
            username: u.username,
            provider: u.auth_provider,
            rankPoints: u.rank_points,
            rankTier: u.rank_tier as PublicUser['rankTier'],
            wins: u.wins,
            losses: u.losses,
            equipped: {
                boardTheme: u.equipped_board_theme,
                victoryAnim: u.equipped_victory_anim,
                avatar: u.equipped_avatar,
                nameplate: u.equipped_nameplate,
                profileBorder: u.equipped_profile_border,
            },
        };
    }

    private scheduleBotGuess(io: AppIOServer, match: ActiveMatch): void {
        // Bots get six guesses too; then they wait like a human would.
        if (match.ended || outOfGuesses(match.p1IsBot ? match.p1Guesses : match.p2Guesses)) return;
        const delay = thinkTimeMs(match.botDifficulty ?? 'medium', {
            wordLength: (match.p1IsBot ? match.p1Word : match.p2Word).length,
            guessCount: (match.p1IsBot ? match.p1Guesses : match.p2Guesses).length,
        }) + (match.botPenaltyMs ?? 0);
        match.botPenaltyMs = 0;
        // While the bot waits for its player, the guess is due `delay` after
        // the pause began; resumeForPlayer shifts it past the pause.
        match.botDueAt = (match.pausedAt ?? Date.now()) + delay;
        if (match.pausedAt) { match.botHeld = true; return; }
        match.botTimerHandle = setTimeout(() => this.botStep(io, match), delay);
    }

    /** Scramble against a bot: its pending guess comes `ms` later. If it is
     *  thinking right now (no timer pending), the next one pays instead. */
    private delayBot(io: AppIOServer, match: ActiveMatch, ms: number): void {
        if (!match.botTimerHandle || !match.botDueAt) {
            match.botPenaltyMs = (match.botPenaltyMs ?? 0) + ms;
            return;
        }
        clearTimeout(match.botTimerHandle);
        match.botDueAt += ms;
        match.botTimerHandle = setTimeout(() => this.botStep(io, match), Math.max(0, match.botDueAt - Date.now()));
    }

    private async botStep(io: AppIOServer, match: ActiveMatch): Promise<void> {
        match.botTimerHandle = null;
        if (match.ended) return;
        try {
            const isP1Bot = match.p1IsBot;
            const history = isP1Bot ? match.p1Guesses : match.p2Guesses;
            const target = isP1Bot ? match.p1Word : match.p2Word;
            // Candidate pool comes from the in-memory word bank — no reason
            // to hit Postgres for every bot guess.
            const candidates = [...wordsOfLength(target.length)];

            const guess = await chooseBotGuess({
                wordLength: target.length,
                history,
                difficulty: match.botDifficulty ?? 'medium',
                candidates,
            });

            const result = scoreGuess(guess, target);
            history.push(result);
            const guessIndex = history.length - 1;

            // Bot's letters are revealed to the human (the human's "opponent"
            // grid shows what the bot guessed). Per the brief, opponent guesses
            // show only color tiles, not letters — keep that consistency.
            const humanSocketId = isP1Bot ? match.p2SocketId : match.p1SocketId;
            if (humanSocketId) {
                io.to(humanSocketId).emit('guess_result', {
                    matchId: match.id,
                    side: 'opponent',
                    guessIndex,
                    guess: null,
                    tiles: result.tiles,
                    solved: result.solved,
                });
            }

            await this.checkpoint(match);
        if (shouldEnd(match.p1Guesses, match.p2Guesses)) {
                await this.endMatch(io, match, { reason: 'engine_decided' });
                return;
            }
            this.scheduleBotGuess(io, match);
        } catch (err) {
            logger.error({ err }, 'Bot step failed');
            this.scheduleBotGuess(io, match);
        }
    }

    private settling = new Set<string>();
    private async endMatch(io: AppIOServer, match: ActiveMatch, opts: NonNullable<ActiveMatch['pendingEnd']>): Promise<void> {
        if(match.ended || this.settling.has(match.id)) return;
        this.settling.add(match.id);
        match.pendingEnd = opts;
        try {
            // Persist terminal intent before settlement. A crash rolls back every
            // reward and leaves this intent available to the next process.
            await this.checkpoint(match);
            const result = await inTransactionScope(() => this.settleMatch(io,match,opts));
            if(result){
                if(match.p1SocketId)io.to(match.p1SocketId).emit('match_over',result.p1);
                if(match.p2SocketId)io.to(match.p2SocketId).emit('match_over',result.p2);
                // A match the player really played (guessed, didn't quit, and it pays
                // rewards at all) pays an invited player's invite, once.
                const noRewards = !!match.unranked && opts.forfeitedSlot != null;
                for (const [slot, userId, isBot, guesses] of [[1, match.p1UserId, match.p1IsBot, match.p1Guesses], [2, match.p2UserId, match.p2IsBot, match.p2Guesses]] as const) {
                    if (!isBot && !noRewards && opts.forfeitedSlot !== slot && guesses.length > 0) {
                        void payInviteIfDue(userId).catch((err) => logger.error({ err, userId }, 'invite reward failed'));
                    }
                }
            }
            this.byMatchId.delete(match.id);this.byUserId.delete(match.p1UserId);this.byUserId.delete(match.p2UserId);this.stopTickerIfIdle();
        } catch(error) {
            match.ended=false;
            match.endTimerHandle=setTimeout(()=>{void this.endMatch(io,match,opts).catch(err=>logger.error({err},'Settlement retry failed'));},2000);
            throw error;
        } finally {this.settling.delete(match.id);}
    }

    private async settleMatch(
        io: AppIOServer,
        match: ActiveMatch,
        opts: {
            reason: 'time_up' | 'engine_decided' | 'disconnect';
            forfeitedSlot?: 1 | 2;
        }
    ): Promise<{p1:MatchOver;p2:MatchOver}|undefined> {
        if (match.ended) return;
        match.ended = true;
        try { await this.checkpoint(match); } catch (error) { match.ended = false; throw error; }
        if (match.timerHandle) clearInterval(match.timerHandle);
        if (match.endTimerHandle) clearTimeout(match.endTimerHandle);
        if (match.botTimerHandle) clearTimeout(match.botTimerHandle);

        const outcome = decideOutcome({
            p1Guesses: match.p1Guesses,
            p2Guesses: match.p2Guesses,
            forfeitedPlayer: opts.forfeitedSlot,
        });

        let winner: 'p1' | 'p2' | 'tie';
        if (outcome === 'p1_solved' || outcome === 'p1_more_correct') winner = 'p1';
        else if (outcome === 'p2_solved' || outcome === 'p2_more_correct') winner = 'p2';
        else winner = 'tie';

        const [p1, p2] = await allRequired([
            findUserById(match.p1UserId),
            findUserById(match.p2UserId),
        ]);
        if (!p1 || !p2) {
            logger.error({ matchId: match.id }, 'Could not load players at end of match');
            this.byMatchId.delete(match.id);
            this.byUserId.delete(match.p1UserId);
            this.byUserId.delete(match.p2UserId);
            this.stopTickerIfIdle();
            return;
        }

        const { p1Delta, p2Delta } = computeRankDelta({
            p1Points: p1.rank_points,
            p2Points: p2.rank_points,
            winner,
            forfeit: opts.reason === 'disconnect',
            p1IsBot: match.p1IsBot,
            p2IsBot: match.p2IsBot,
        });

        // Every grant must succeed; the enclosing transaction rolls back all
        // ranks, inventory, match history and the terminal checkpoint on error.
        const safe = <T>(p: Promise<T>, _fallback: T, _label: string): Promise<T> => p;

        // Apply both players' results in the shared transaction; skip bot rows.
        const [updatedP1, updatedP2] = await allRequired([
            match.p1IsBot
                ? Promise.resolve(p1)
                : safe(
                      applyMatchResult({
                          userId: p1.id,
                          isWinner: winner === 'p1',
                          rankDelta: p1Delta,
                      }),
                      p1,
                      'applyMatchResult p1 failed at match end'
                  ),
            match.p2IsBot
                ? Promise.resolve(p2)
                : safe(
                      applyMatchResult({
                          userId: p2.id,
                          isWinner: winner === 'p2',
                          rankDelta: p2Delta,
                      }),
                      p2,
                      'applyMatchResult p2 failed at match end'
                  ),
        ]);

        // Match history and replay participate in the same reward transaction.
        const winnerId = winner === 'p1' ? p1.id : winner === 'p2' ? p2.id : null;
        const durationSec = Math.round((Date.now() - match.startedAtMs) / 1000);
        try {
            await persistMatch({
                matchId: match.id,
                player1Id: p1.id,
                player2Id: p2.id,
                word: match.p1Word,
                p2Word: match.p2Word === match.p1Word ? null : match.p2Word,
                durationSeconds: durationSec,
                outcome,
                winnerId,
                p1RankDelta: p1Delta,
                p2RankDelta: p2Delta,
                p1IsBot: match.p1IsBot,
                p2IsBot: match.p2IsBot,
                p1Guesses: match.p1Guesses,
                p2Guesses: match.p2Guesses,
                startedAtMs: match.startedAtMs,
            });

            // Replay only when at least one human participated.
            if (!match.p1IsBot || !match.p2IsBot) {
                await saveReplay({
                    matchId: match.id,
                    mode: match.mode,
                    word: match.p1Word,
                    p2Word: match.p2Word === match.p1Word ? null : match.p2Word,
                    p1UserId: p1.id,
                    p2UserId: p2.id,
                    p1Username: p1.username,
                    p2Username: p2.username,
                    p1Guesses: match.p1Guesses,
                    p2Guesses: match.p2Guesses,
                    winner: winner === 'p1' ? 'p1' : winner === 'p2' ? 'p2' : 'tie',
                    outcome,
                    durationMs: Date.now() - match.startedAtMs,
                    startedAtMs: match.startedAtMs,
                });
            }
        } catch (persistErr) {
            logger.error(
                { err: persistErr, matchId: match.id },
                'Match settlement will roll back and retry'
            );
            throw persistErr;
        }

        // Post-match grants. These are independent between the two players
        // and independent across categories (XP / coins / streak /
        // leaderboard), so we fan them out concurrently instead of running
        // a long sequential await chain — the match-end path was the main
        // per-match DB-latency cost. Every human who played earns a few coins
        // (see matchCoins); bots earn nothing and never touch the leaderboards.
        const resultFor = (slot: 'p1' | 'p2'): 'win' | 'loss' | 'tie' =>
            winner === 'tie' ? 'tie' : winner === slot ? 'win' : 'loss';
        // A challenge / private match someone quit pays nobody: otherwise two
        // accounts can trade instant forfeits for coins and Pass XP.
        const noRewards = !!match.unranked && opts.forfeitedSlot != null;
        let p1CoinsAwarded = match.p1IsBot || noRewards
            ? 0
            : matchCoins({ result: resultFor('p1'), forfeited: opts.forfeitedSlot === 1, guessed: match.p1Guesses.length > 0 });
        let p2CoinsAwarded = match.p2IsBot || noRewards
            ? 0
            : matchCoins({ result: resultFor('p2'), forfeited: opts.forfeitedSlot === 2, guessed: match.p2Guesses.length > 0 });
        let p1CoinsTotal = updatedP1.coins;
        let p2CoinsTotal = updatedP2.coins;

        const noXp = { xpAwarded: 0, newXp: 0, newTier: 0 };
        const [
            p1XpResult,
            p2XpResult,
            p1CoinsTotalRes,
            p2CoinsTotalRes,
            p1Streak,
            p2Streak,
        ] = await allRequired([
            match.p1IsBot
                ? Promise.resolve(noXp)
                : safe(
                      awardMatchXp({
                          userId: p1.id,
                          result: winner === 'p1' ? 'win' : winner === 'tie' ? 'tie' : 'loss',
                          forfeited: noRewards || opts.forfeitedSlot === 1,
                          guessed: match.p1Guesses.length > 0,
                      }),
                      noXp,
                      'awardMatchXp p1 failed'
                  ),
            match.p2IsBot
                ? Promise.resolve(noXp)
                : safe(
                      awardMatchXp({
                          userId: p2.id,
                          result: winner === 'p2' ? 'win' : winner === 'tie' ? 'tie' : 'loss',
                          forfeited: noRewards || opts.forfeitedSlot === 2,
                          guessed: match.p2Guesses.length > 0,
                      }),
                      noXp,
                      'awardMatchXp p2 failed'
                  ),
            p1CoinsAwarded > 0
                ? safe(
                      grantCoins({
                          userId: p1.id,
                          amount: p1CoinsAwarded,
                          source: winner === 'p1' ? 'match_win' : 'match_play',
                          metadata: { matchId: match.id },
                      }),
                      null as number | null,
                      'grantCoins p1 failed'
                  )
                : Promise.resolve<number | null>(null),
            p2CoinsAwarded > 0
                ? safe(
                      grantCoins({
                          userId: p2.id,
                          amount: p2CoinsAwarded,
                          source: winner === 'p2' ? 'match_win' : 'match_play',
                          metadata: { matchId: match.id },
                      }),
                      null as number | null,
                      'grantCoins p2 failed'
                  )
                : Promise.resolve<number | null>(null),
            match.p1IsBot ? Promise.resolve(null) : safe(advanceStreakOnMatchComplete(p1.id), null, 'streak p1 failed'),
            match.p2IsBot ? Promise.resolve(null) : safe(advanceStreakOnMatchComplete(p2.id), null, 'streak p2 failed'),
        ]);
        // If a coin grant failed, don't tell the client they earned coins they
        // didn't actually receive.
        if (p1CoinsAwarded > 0) {
            if (p1CoinsTotalRes != null) p1CoinsTotal = p1CoinsTotalRes;
            else p1CoinsAwarded = 0;
        }
        if (p2CoinsAwarded > 0) {
            if (p2CoinsTotalRes != null) p2CoinsTotal = p2CoinsTotalRes;
            else p2CoinsAwarded = 0;
        }
        // Streak coins land alongside the match coins above, so that balance
        // can miss them: re-read it when the streak paid out today.
        const balance = (id: string, fallback: number): Promise<number> =>
            col<{ coins: number }>('users')
                .findOne({ id }, { projection: { coins: 1 } })
                .then((u) => u?.coins ?? fallback)
                .catch(() => fallback);
        [p1CoinsTotal, p2CoinsTotal] = await Promise.all([
            p1Streak?.advanced ? balance(p1.id, p1CoinsTotal) : p1CoinsTotal,
            p2Streak?.advanced ? balance(p2.id, p2CoinsTotal) : p2CoinsTotal,
        ]);

        // Leaderboards and season peaks commit alongside the match rewards.
        await safe(
            allRequired([
                match.p1IsBot
                    ? Promise.resolve()
                    : allRequired([
                          match.unranked ? Promise.resolve() : recordMatchResult({
                              userId: p1.id,
                              isWin: winner === 'p1',
                              rankPoints: updatedP1.rank_points,
                              mode: match.mode,
                          }),
                          updateSeasonPeak(p1.id, updatedP1.rank_points),
                      ]).then(() => undefined),
                match.p2IsBot
                    ? Promise.resolve()
                    : allRequired([
                          match.unranked ? Promise.resolve() : recordMatchResult({
                              userId: p2.id,
                              isWin: winner === 'p2',
                              rankPoints: updatedP2.rank_points,
                              mode: match.mode,
                          }),
                          updateSeasonPeak(p2.id, updatedP2.rank_points),
                      ]).then(() => undefined),
            ]).then(() => undefined),
            undefined,
            'leaderboard/season update failed at match end'
        );

        const p1Result: 'win' | 'loss' | 'tie' =
            winner === 'p1' ? 'win' : winner === 'tie' ? 'tie' : 'loss';
        const p2Result: 'win' | 'loss' | 'tie' =
            winner === 'p2' ? 'win' : winner === 'tie' ? 'tie' : 'loss';

        // Players see 'forfeit' when a quit or a dropped connection decided it;
        // match history keeps the solved outcome.
        const shownOutcome: MatchOver['outcome'] = opts.reason === 'disconnect' ? 'forfeit' : outcome;
        const p1Payload: MatchOver = {
            matchId: match.id,
            result: p1Result,
            outcome: shownOutcome,
            word: match.p1Word,
            rankDelta: p1Delta,
            previousRankPoints: p1.rank_points,
            previousRankTier: p1.rank_tier as MatchOver['previousRankTier'],
            newRankPoints: updatedP1.rank_points,
            newRankTier: updatedP1.rank_tier as MatchOver['newRankTier'],
            battlePassXpAwarded: p1XpResult.xpAwarded,
            yourGuesses: match.p1Guesses.map((g) => ({ guess: g.guess, tiles: g.tiles })),
            opponentGuesses: match.p2Guesses.map((g) => ({ guess: g.guess, tiles: g.tiles })),
            coinsAwarded: p1CoinsAwarded,
            coinsTotal: p1CoinsTotal,
            matchDurationSec: durationSec,
            streakUpdate:
                p1Streak && p1Streak.advanced
                    ? {
                          playStreak: p1Streak.playStreak,
                          dailyCoins: p1Streak.dailyCoins,
                          next: p1Streak.nextMilestone ?? undefined,
                          milestone: p1Streak.milestone
                              ? {
                                    day: p1Streak.milestone.day,
                                    coins: p1Streak.milestone.coins,
                                    hintCredits: p1Streak.milestone.hintCredits,
                                }
                              : undefined,
                      }
                    : undefined,
        };
        const p2Payload: MatchOver = {
            matchId: match.id,
            result: p2Result,
            outcome: shownOutcome,
            word: match.p2Word,
            rankDelta: p2Delta,
            previousRankPoints: p2.rank_points,
            previousRankTier: p2.rank_tier as MatchOver['previousRankTier'],
            newRankPoints: updatedP2.rank_points,
            newRankTier: updatedP2.rank_tier as MatchOver['newRankTier'],
            battlePassXpAwarded: p2XpResult.xpAwarded,
            yourGuesses: match.p2Guesses.map((g) => ({ guess: g.guess, tiles: g.tiles })),
            opponentGuesses: match.p1Guesses.map((g) => ({ guess: g.guess, tiles: g.tiles })),
            coinsAwarded: p2CoinsAwarded,
            coinsTotal: p2CoinsTotal,
            matchDurationSec: durationSec,
            streakUpdate:
                p2Streak && p2Streak.advanced
                    ? {
                          playStreak: p2Streak.playStreak,
                          dailyCoins: p2Streak.dailyCoins,
                          next: p2Streak.nextMilestone ?? undefined,
                          milestone: p2Streak.milestone
                              ? {
                                    day: p2Streak.milestone.day,
                                    coins: p2Streak.milestone.coins,
                                    hintCredits: p2Streak.milestone.hintCredits,
                                }
                              : undefined,
                      }
                    : undefined,
        };

        logger.info(
            { matchId: match.id, outcome, winner, durationSec },
            'Match settlement prepared'
        );
        return {p1:p1Payload,p2:p2Payload};
    }
}

function userToPublic(
    u: NonNullable<Awaited<ReturnType<typeof findUserById>>>
): PublicUser {
    return {
        id: u.id,
        username: u.username,
        provider: u.auth_provider,
        rankPoints: u.rank_points,
        rankTier: u.rank_tier as PublicUser['rankTier'],
        wins: u.wins,
        losses: u.losses,
        equipped: {
            boardTheme: u.equipped_board_theme,
            victoryAnim: u.equipped_victory_anim,
            avatar: u.equipped_avatar,
            nameplate: u.equipped_nameplate,
            profileBorder: u.equipped_profile_border,
        },
    };
}

export const matchRegistry = new MatchRegistry();
