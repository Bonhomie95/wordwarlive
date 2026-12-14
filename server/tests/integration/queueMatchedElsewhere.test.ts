// A player still searching who gets into a match some other way (friend
// challenge, private code, the other queue) must leave both queues; a start
// that is refused must leave them queued; and a pairing that loses one player
// to another match must put the other one back. Seen in production 2026-12-11.
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { hasDb, useDb } from './db';

/** socket.io stand-in: these socket ids are connected to this node; emits go nowhere. */
const fakeIo = (...socketIds: string[]) => ({
    sockets: { sockets: new Map(socketIds.map((id) => [id, {}])) },
    to: () => ({ emit: () => {} }),
}) as any;

describe.skipIf(!hasDb)('queues and matches started elsewhere', () => {
    useDb();
    const used: string[] = [];
    const newId = () => { const id = randomUUID(); used.push(id); return id; };

    const load = async () => {
        const { env } = await import('../../src/config/env.js');
        const { redis } = await import('../../src/db/redis.js');
        const { col } = await import('../../src/db/mongo.js');
        const { createUser } = await import('../../src/services/userService.js');
        const { matchRegistry } = await import('../../src/socket/matchHandler.js');
        const { matchmakingHub } = await import('../../src/socket/matchmaking.js');
        const { mysteryHub } = await import('../../src/socket/mysteryMatchmaking.js');
        const queue = `mm:queue:${env.nodeId}`;
        const meta = (id: string) => `mm:meta:${env.nodeId}:${id}`;
        const enqueue = async (id: string, rank: number) => {
            await redis.zadd(queue, rank, id);
            await redis.set(meta(id), JSON.stringify({ userId: id, socketId: `s-${id}`, rankPoints: rank, enqueuedAt: Date.now(), botAfterMs: 8000 }), 'EX', 60);
        };
        const mysteryEnqueue = (id: string) => mysteryHub.enqueue({ id: `s-${id}`, data: { session: { userId: id } } } as any);
        const user = async () => {
            const u = await createUser({ username: `qe_${randomUUID().slice(0, 8)}`, provider: 'anonymous', subject: randomUUID() });
            used.push(u.id);
            return u.id;
        };
        return { redis, col, reg: matchRegistry as any, matchRegistry, matchmakingHub, mysteryHub, queue, meta, enqueue, mysteryEnqueue, user };
    };

    afterEach(async () => {
        const { redis, col, reg, mysteryHub, queue, meta } = await load();
        for (const id of used) {
            // Drop any match without settling it, and its checkpoint, which the
            // next boot on this host (the recovery smoke in CI) would restore.
            const matchId = reg.byUserId.get(id);
            const match = matchId && reg.byMatchId.get(matchId);
            if (match) {
                clearTimeout(match.endTimerHandle);
                reg.byMatchId.delete(matchId);
                await col('match_checkpoints').deleteOne({ id: matchId });
            }
            reg.byUserId.delete(id);
            mysteryHub.leave(id);
            await redis.zrem(queue, id);
            await redis.del(meta(id));
        }
        reg.stopTickerIfIdle();
        used.length = 0;
    });

    it('takes the players out of both queues when a match starts for them elsewhere', async () => {
        const { redis, col, matchRegistry, mysteryHub, queue, meta, enqueue, mysteryEnqueue, user } = await load();
        const p1 = await user();
        const p2 = await user();
        await enqueue(p1, 1000);
        await enqueue(p2, 1000);
        mysteryEnqueue(p1);
        // A word whose meaning is cached, so starting the match makes no dictionary call.
        await col('word_meanings').updateOne({ word: 'CRANE' }, { $setOnInsert: { word: 'CRANE', part_of_speech: null, definition: null, fetched_at: new Date() } }, { upsert: true });

        // e.g. a friend challenge between them is accepted while they are searching
        await matchRegistry.startMatch(fakeIo(`s-${p1}`, `s-${p2}`), { p1SocketId: `s-${p1}`, p2SocketId: `s-${p2}`, p1UserId: p1, p2UserId: p2, p1IsBot: false, p2IsBot: false, explicitWord: 'CRANE' });

        expect(matchRegistry.isInMatch(p1)).toBe(true);
        for (const id of [p1, p2]) {
            expect(await redis.zscore(queue, id)).toBeNull();
            expect(await redis.get(meta(id))).toBeNull();
        }
        expect((mysteryHub as any).queue.has(p1)).toBe(false);
    });

    it('leaves a player queued when a match for them is refused before it exists', async () => {
        const { redis, matchRegistry, mysteryHub, queue, meta, enqueue, mysteryEnqueue } = await load();
        const a = newId();
        const b = newId();
        await enqueue(a, 1000);
        mysteryEnqueue(a);

        // Their socket isn't connected to this node (e.g. it just reconnected), so the start is refused.
        await expect(matchRegistry.startMatch(fakeIo(), { p1SocketId: `s-${a}`, p2SocketId: `s-${b}`, p1UserId: a, p2UserId: b, p1IsBot: false, p2IsBot: false }))
            .rejects.toThrow('not co-located');

        expect(await redis.zscore(queue, a)).toBe('1000');
        expect(await redis.get(meta(a))).not.toBeNull();
        expect((mysteryHub as any).queue.has(a)).toBe(true);
    });

    it('puts the other player back when a pairing loses one side to another match', async () => {
        const { redis, reg, matchmakingHub, queue, meta, enqueue } = await load();
        const a = newId();
        const b = newId();
        // Ranks far from anyone else's, so the pairing can only pick these two.
        await enqueue(a, 51_000);
        await enqueue(b, 51_010);
        // a got into a match just as b's search paired them
        reg.byMatchId.set('m-elsewhere', { id: 'm-elsewhere', ended: false });
        reg.byUserId.set(a, 'm-elsewhere');

        await (matchmakingHub as any).tryMatchNow(null, b, 51_010, 50);

        expect(await redis.zscore(queue, b)).toBe('51010');
        expect(JSON.parse((await redis.get(meta(b)))!).userId).toBe(b);
        expect(await redis.zscore(queue, a)).toBeNull();
    });
});
