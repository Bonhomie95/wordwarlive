// A player waiting in a queue who gets into a match some other way (friend
// challenge, private code, the other queue) must leave both queues, and a
// pairing that loses one player to such a match must put the other one back
// instead of dropping them. Seen in production on 2026-12-11.
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { hasDb, useDb } from './db';

describe.skipIf(!hasDb)('queues and matches started elsewhere', () => {
    useDb();
    const a = randomUUID();
    const b = randomUUID();

    const load = async () => {
        const { env } = await import('../../src/config/env.js');
        const { redis } = await import('../../src/db/redis.js');
        const { matchRegistry } = await import('../../src/socket/matchHandler.js');
        const { matchmakingHub } = await import('../../src/socket/matchmaking.js');
        const { mysteryHub } = await import('../../src/socket/mysteryMatchmaking.js');
        const reg = matchRegistry as any;
        reg.createMatch = async () => {}; // the match itself is not under test
        const queue = `mm:queue:${env.nodeId}`;
        const meta = (id: string) => `mm:meta:${env.nodeId}:${id}`;
        const enqueue = async (id: string, rank: number) => {
            await redis.zadd(queue, rank, id);
            await redis.set(meta(id), JSON.stringify({ userId: id, socketId: `s-${id}`, rankPoints: rank, enqueuedAt: Date.now(), botAfterMs: 8000 }), 'EX', 60);
        };
        return { redis, reg, matchRegistry, matchmakingHub, mysteryHub, queue, meta, enqueue };
    };

    afterEach(async () => {
        const { redis, reg, queue, meta } = await load();
        reg.byUserId.delete(a);
        await redis.zrem(queue, a, b);
        await redis.del(meta(a), meta(b));
    });

    it('takes a player out of both queues when a match starts for them elsewhere', async () => {
        const { redis, matchRegistry, mysteryHub, queue, meta, enqueue } = await load();
        await enqueue(a, 1000);
        mysteryHub.enqueue({ id: `s-${a}`, data: { session: { userId: a } } } as any);

        // e.g. a friend challenge with b is accepted while a is still searching
        await matchRegistry.startMatch(null as any, { p1SocketId: `s-${a}`, p2SocketId: `s-${b}`, p1UserId: a, p2UserId: b, p1IsBot: false, p2IsBot: false });

        expect(await redis.zscore(queue, a)).toBeNull();
        expect(await redis.get(meta(a))).toBeNull();
        expect((mysteryHub as any).queue.has(a)).toBe(false);
    });

    it('puts the other player back when a pairing loses one side to another match', async () => {
        const { redis, reg, matchmakingHub, queue, meta, enqueue } = await load();
        await enqueue(a, 1000);
        await enqueue(b, 1010);
        reg.byUserId.set(a, 'match-started-elsewhere'); // a got into a match just as b's search paired them

        await (matchmakingHub as any).tryMatchNow(null, b, 1010, 50);

        expect(await redis.zscore(queue, b)).toBe('1010');
        expect(JSON.parse((await redis.get(meta(b)))!).userId).toBe(b);
        expect(await redis.zscore(queue, a)).toBeNull();
    });
});
