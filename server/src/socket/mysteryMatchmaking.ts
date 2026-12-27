// Mystery-mode matchmaking.
//
// Flow:
//   1. Player POSTs /api/mystery/submit to drop a word in the pool
//   2. Player emits `mystery_queue` on the socket → enters this hub
//   3. Every 1s we attempt to pair them with another player who submitted
//      a same-length word AND push a status update so the UI can show
//      a "Searching… 12s" counter
//   4. If no human match within 8–10s (same as classic matchmaking), we spawn
//      a bot opponent that plays against the player's submitted word.

import { logger } from '../utils/logger.js';
import {
    getMyPendingSubmission,
    releaseSubmissions,
    tryMatch,
    withdrawSubmission,
} from '../services/mysteryService.js';
import { syntheticMatchPolicy } from '../services/syntheticHistory.js';
import { getRecentResultsSummary, recentWords } from '../services/matchService.js';
import { findUserById } from '../services/userService.js';
import { getBlockedIdsFor } from '../services/blocksService.js';
import { createBotUser, adaptiveDifficulty } from '../ai/bot.js';
import { pickRandomWord } from '../game/words.js';
import { matchRegistry } from './matchHandler.js';
import { SearchQueue, type Search } from './searchQueue.js';
import type { AppIOServer, AppSocket } from './server.js';

class MysteryHub {
    readonly queue = new SearchQueue();
    private tickTimer: NodeJS.Timeout | null = null;
    private ticking = false;

    enqueue(io: AppIOServer, socket: AppSocket): void {
        this.queue.join(io, socket);
        // 1Hz tick. Cheap; smooth countdown on the client.
        this.tickTimer ??= setInterval(() => this.tick(io), 1000);
        // At once too, so a same-length opponent already waiting is met without a delay.
        this.tick(io);
    }

    private tick(io: AppIOServer): void {
        if (this.ticking) return;
        this.ticking = true;
        this.matchEveryone(io)
            .catch((err) => logger.error({ err }, 'mystery tick failed'))
            .finally(() => { this.ticking = false; });
    }

    private async matchEveryone(io: AppIOServer): Promise<void> {
        for (const me of this.queue.ready(io)) {
            if (!this.queue.isReady(io, me)) continue; // someone else's opponent since
            const waitedMs = Date.now() - me.enqueuedAt;

            // Push status so the UI can show "Searching… 6s / 9s"
            io.to(me.socketId).emit('mystery_queue_status', {
                state: waitedMs >= me.botAfterMs ? 'finalizing' : 'searching',
                waitedMs,
                botAfterMs: me.botAfterMs,
            });

            await this.tryPair(io, me);

            if (waitedMs >= me.botAfterMs && this.queue.isReady(io, me)) {
                me.starting = true;
                void this.startBotMatch(io, me)
                    .catch((err) => {
                        logger.error({ err, userId: me.userId }, 'mystery bot spawn failed');
                        this.queue.drop(io, me);
                    })
                    .finally(() => { me.starting = false; });
            }
        }
        if (this.queue.size === 0 && this.tickTimer) {
            clearInterval(this.tickTimer);
            this.tickTimer = null;
        }
    }

    /** Another searching player with a same-length word, nobody blocked. Only
     *  this node's queue: the match runtime is node-local. */
    private async tryPair(io: AppIOServer, me: Search): Promise<void> {
        if (this.queue.ready(io).length < 2) return;
        const blocked = new Set(await getBlockedIdsFor(me.userId));
        const others = this.queue.ready(io).filter((s) => s !== me && !blocked.has(s.userId));
        if (others.length === 0 || !this.queue.isReady(io, me)) return;
        const result = await tryMatch(me.userId, others.map((s) => s.userId));
        if (!result.matched) return;

        // Both words are claimed now. If the match can't start (one of them left
        // or dropped meanwhile), they go back and whoever is there searches on.
        const rival = others.find((s) => s.userId === result.opponentUserId)!;
        me.starting = rival.starting = true;
        try {
            if (!this.queue.isLive(io, me) || !this.queue.isLive(io, rival)) throw new Error('A player left as they were paired');
            logger.info(
                { p1: me.userId, p2: rival.userId, wordLength: result.wordLength },
                'starting mystery match (human vs human)'
            );
            // Each player races the OPPONENT's submission — see
            // mysteryService.tryMatch for why nobody plays their own.
            await matchRegistry.startMatch(io, {
                p1SocketId: me.socketId,
                p2SocketId: rival.socketId,
                p1UserId: me.userId,
                p2UserId: rival.userId,
                p1IsBot: false,
                p2IsBot: false,
                p1Word: result.myWord,
                p2Word: result.opponentWord,
                mode: 'mystery',
            });
        } catch (err) {
            logger.warn({ err, p1: me.userId, p2: rival.userId }, 'Mystery pairing failed; words given back');
            await releaseSubmissions(result.submissionIds);
        } finally {
            me.starting = rival.starting = false;
        }
    }

    private async startBotMatch(io: AppIOServer, me: Search): Promise<void> {
        const policy = await syntheticMatchPolicy();
        if (!policy.allowed) return;
        const [sub, human, seen] = await Promise.all([
            getMyPendingSubmission(me.userId),
            findUserById(me.userId),
            recentWords([me.userId]),
        ]);
        if (!sub || !human) throw new Error('No Mystery word to play');

        // The human races a DIFFERENT random word of the same length —
        // solving their OWN submission would be trivial. The bot, meanwhile,
        // races the human's submission — so the player's word really does get
        // played against, same as a human-vs-human mystery match.
        const word = pickRandomWord(sub.wordLength, seen.add(sub.word));

        const bot = await createBotUser(human.rank_points);
        const recentSummary = await getRecentResultsSummary(human.id);
        const difficulty = adaptiveDifficulty(human.rank_points + policy.rankOffset, recentSummary);
        // Cancelled or dropped meanwhile. If they dropped, their search waits for them.
        if (!this.queue.isLive(io, me)) return;

        logger.info(
            {
                userId: human.id,
                botId: bot.id,
                botName: bot.username,
                submittedWord: sub.word,
                matchWord: word,
                difficulty,
            },
            'starting mystery match (vs bot)'
        );
        await matchRegistry.startMatch(io, {
            p1SocketId: me.socketId,
            p2SocketId: null,
            p1UserId: human.id,
            p2UserId: bot.id,
            p1IsBot: false,
            p2IsBot: true,
            botDifficulty: difficulty,
            p1Word: word,
            p2Word: sub.word,
            mode: 'mystery',
        });
        // Their word is played now: a fresh slate for the next Mystery game.
        await withdrawSubmission(me.userId);
    }
}

export const mysteryHub = new MysteryHub();
matchRegistry.onPlayerMatched.push((userId) => mysteryHub.queue.leave(userId));
