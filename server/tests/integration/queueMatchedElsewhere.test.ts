// A player still searching who gets into a match some other way (friend
// challenge, private code, the other queue) must leave both queues; a start
// that is refused must leave them queued; and a pairing that fails must cost
// neither player their search or their Mystery word. Seen in production 2026-12-11.
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasDb, useDb } from './db';

/** socket.io stand-in: these socket ids are connected to this node and heard from just now; emits go nowhere. */
const fakeIo = (...socketIds: string[]) => ({
    sockets: { sockets: new Map(socketIds.map((id) => [id, { data: { heardAt: Date.now() } }])) },
    to: () => ({ emit: () => {} }),
}) as any;

describe.skipIf(!hasDb)('queues and matches started elsewhere', () => {
    useDb();
    const used: string[] = [];
    const newId = () => { const id = randomUUID(); used.push(id); return id; };

    const load = async () => {
        const { col } = await import('../../src/db/mongo.js');
        const { createUser } = await import('../../src/services/userService.js');
        const { matchRegistry } = await import('../../src/socket/matchHandler.js');
        const { matchmakingHub } = await import('../../src/socket/matchmaking.js');
        const { mysteryHub } = await import('../../src/socket/mysteryMatchmaking.js');
        const classic = (matchmakingHub as any).queue;
        const mystery = (mysteryHub as any).queue;
        /** `id` is searching on the socket `s-<id>`. */
        const search = (queue: any, id: string, rank = NaN) => {
            const s = queue.join(fakeIo(), { id: `s-${id}`, data: { session: { userId: id } } });
            s.rankPoints = rank;
            return s;
        };
        const user = async () => {
            const u = await createUser({ username: `qe_${randomUUID().slice(0, 8)}`, provider: 'anonymous', subject: randomUUID() });
            used.push(u.id);
            return u.id;
        };
        return { col, reg: matchRegistry as any, matchRegistry, hub: matchmakingHub as any, classic, mystery, search, user };
    };

    afterEach(async () => {
        const { col, reg, classic, mystery } = await load();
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
            classic.leave(id);
            mystery.leave(id);
        }
        reg.stopTickerIfIdle();
        used.length = 0;
    });

    it('takes the players out of both queues when a match starts for them elsewhere', async () => {
        const { col, matchRegistry, classic, mystery, search, user } = await load();
        const p1 = await user();
        const p2 = await user();
        search(classic, p1, 1000);
        search(classic, p2, 1000);
        search(mystery, p1);
        // A word whose meaning is cached, so starting the match makes no dictionary call.
        await col('word_meanings').updateOne({ word: 'CRANE' }, { $setOnInsert: { word: 'CRANE', part_of_speech: null, definition: null, fetched_at: new Date() } }, { upsert: true });

        // e.g. a friend challenge between them is accepted while they are searching
        await matchRegistry.startMatch(fakeIo(`s-${p1}`, `s-${p2}`), { p1SocketId: `s-${p1}`, p2SocketId: `s-${p2}`, p1UserId: p1, p2UserId: p2, p1IsBot: false, p2IsBot: false, explicitWord: 'CRANE' });

        expect(matchRegistry.isInMatch(p1)).toBe(true);
        expect(classic.size).toBe(0);
        expect(mystery.size).toBe(0);
    });

    it('leaves a player queued when a match for them is refused before it exists', async () => {
        const { matchRegistry, classic, mystery, search } = await load();
        const a = newId();
        const b = newId();
        search(classic, a, 1000);
        search(mystery, a);

        // Their socket isn't connected to this node (e.g. it just reconnected), so the start is refused.
        await expect(matchRegistry.startMatch(fakeIo(), { p1SocketId: `s-${a}`, p2SocketId: `s-${b}`, p1UserId: a, p2UserId: b, p1IsBot: false, p2IsBot: false }))
            .rejects.toThrow('not co-located');

        expect(classic.size).toBe(1);
        expect(mystery.size).toBe(1);
    });

    it('pairs nobody with a player who is getting into another match', async () => {
        const { reg, matchRegistry, hub, classic, search } = await load();
        const a = newId();
        const b = newId();
        const sa = search(classic, a, 51_000);
        const sb = search(classic, b, 51_010);
        reg.byUserId.set(a, 'm-elsewhere');
        const io = fakeIo(sa.socketId, sb.socketId);
        const start = vi.spyOn(matchRegistry, 'startMatch');

        await hub.tryMatchNow(io, sb, 50);

        expect(start).not.toHaveBeenCalled();
        expect(classic.isReady(io, sb)).toBe(true);
        start.mockRestore();
    });

    it('keeps both players searching when their match cannot start', async () => {
        const { matchRegistry, hub, classic, search } = await load();
        const sa = search(classic, newId(), 51_000);
        const sb = search(classic, newId(), 51_010);
        const io = fakeIo(sa.socketId, sb.socketId);
        const start = vi.spyOn(matchRegistry, 'startMatch').mockRejectedValueOnce(new Error('no database'));

        await hub.tryMatchNow(io, sb, 50);

        expect(start).toHaveBeenCalledOnce();
        expect(classic.isReady(io, sa) && classic.isReady(io, sb)).toBe(true);
        start.mockRestore();
    });

    it('gives the Mystery words back when the match they were claimed for cannot start', async () => {
        const { col, matchRegistry, mystery, search, user } = await load();
        const { mysteryHub } = await import('../../src/socket/mysteryMatchmaking.js');
        const { submitWord } = await import('../../src/services/mysteryService.js');
        await (await import('../../src/game/words.js')).loadWordBank();
        const [a, b] = [await user(), await user()];
        for (const id of [a, b]) expect((await submitWord(id, 'CRANE')).ok).toBe(true);
        const sa = search(mystery, a);
        const sb = search(mystery, b);
        const io = fakeIo(sa.socketId, sb.socketId);
        const start = vi.spyOn(matchRegistry, 'startMatch').mockRejectedValueOnce(new Error('no database'));

        await (mysteryHub as any).tryPair(io, sa);

        expect(start).toHaveBeenCalledOnce();
        expect(mystery.isReady(io, sa) && mystery.isReady(io, sb)).toBe(true);
        expect(await col('mystery_submissions').countDocuments({ user_id: { $in: [a, b] }, available: true, consumed_at: null })).toBe(2);
        start.mockRestore();
    });
});
