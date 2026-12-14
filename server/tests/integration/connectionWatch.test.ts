// The match connection watch: a quiet player's rival is told, and after 15 s
// wins; a bot match waits for its player instead. Needs the env (the match
// handler loads it), like the DB suites.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasDb } from './db';

describe.skipIf(!hasDb)('match connection watch', () => {
    afterEach(() => vi.useRealTimers());

    async function setup() {
        vi.useFakeTimers();
        const { MatchRegistry } = await import('../../src/socket/matchHandler.js');
        const reg = new MatchRegistry() as any; // private methods under test
        reg.endMatch = vi.fn(async () => {});
        reg.botStep = vi.fn();
        const sockets = new Map<string, { data: { heardAt: number } }>();
        const emitted: unknown[] = [];
        const io = { sockets: { sockets }, to: (id: string) => ({ emit: (ev: string, p: unknown) => emitted.push([id, ev, p]) }) };
        const hear = (id: string) => sockets.set(id, { data: { heardAt: Date.now() } });
        return { reg, io, emitted, hear };
    }

    function personMatch() {
        const now = Date.now();
        return { id: 'm', p1IsBot: false, p2IsBot: false, p1SocketId: 'a', p2SocketId: 'b', p1HeardAt: now, p2HeardAt: now } as any;
    }

    it('tells the rival, then hands them the win after 15 s of silence', async () => {
        const { reg, io, emitted, hear } = await setup();
        hear('a'); hear('b');
        const match = personMatch();
        const wait = (ms: number) => { vi.advanceTimersByTime(ms); hear('b'); reg.watchConnections(io, match); };
        wait(7_000);
        expect(emitted).toEqual([]);
        wait(1_000);
        expect(emitted).toEqual([['b', 'opponent_connection', { state: 'weak', forfeitInMs: 7_000 }]]);
        wait(6_000);
        expect(reg.endMatch).not.toHaveBeenCalled();
        wait(1_000);
        expect(reg.endMatch).toHaveBeenCalledWith(io, match, { reason: 'disconnect', forfeitedSlot: 1 });
    });

    it('says when the player is back, and never decides a match both went quiet in', async () => {
        const { reg, io, emitted, hear } = await setup();
        hear('a'); hear('b');
        const match = personMatch();
        vi.advanceTimersByTime(9_000);
        hear('a');
        reg.watchConnections(io, match);
        expect(emitted).toEqual([['a', 'opponent_connection', { state: 'weak', forfeitInMs: 6_000 }]]);
        hear('b');
        reg.watchConnections(io, match);
        expect(emitted.at(-1)).toEqual(['a', 'opponent_connection', { state: 'ok' }]);
        vi.advanceTimersByTime(30_000);
        reg.watchConnections(io, match);
        expect(reg.endMatch).not.toHaveBeenCalled();
    });

    it('pauses a bot match, clock and bot, until the player is back', async () => {
        const { reg, io, emitted, hear } = await setup();
        hear('h');
        const start = Date.now();
        const match: any = { id: 'm', p1IsBot: false, p2IsBot: true, p1SocketId: 'h', p2SocketId: null, p1HeardAt: start, p2HeardAt: start,
            startedAtMs: start, durationMs: 360_000, p1Word: 'CRANE', p2Word: 'CRANE', p1Guesses: [], p2Guesses: [], ended: false };
        reg.scheduleBotGuess(io, match);
        const dueIn = match.botDueAt - start;
        match.p1SocketId = null; // the player drops
        reg.watchConnections(io, match);
        expect(match.pausedAt).toBe(start);
        expect(match.botHeld).toBe(true);
        vi.advanceTimersByTime(120_000);
        reg.watchConnections(io, match);
        expect(reg.botStep).not.toHaveBeenCalled();
        expect(reg.endMatch).not.toHaveBeenCalled();

        hear('h2');
        match.p1SocketId = 'h2';
        reg.watchConnections(io, match);
        expect(match.pausedAt).toBeNull();
        expect(match.startedAtMs).toBe(start + 120_000);
        vi.advanceTimersByTime(dueIn - 1);
        expect(reg.botStep).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(reg.botStep).toHaveBeenCalledTimes(1);
        expect(emitted).toEqual([]);
        clearTimeout(match.endTimerHandle);
    });

    it('closes a bot match after 10 minutes without the player', async () => {
        const { reg, io } = await setup();
        const start = Date.now();
        const match: any = { id: 'm', p1IsBot: true, p2IsBot: false, p1SocketId: null, p2SocketId: null, p1HeardAt: start, p2HeardAt: start,
            startedAtMs: start, durationMs: 360_000, ended: false };
        reg.watchConnections(io, match);
        vi.advanceTimersByTime(10 * 60_000 - 1);
        reg.watchConnections(io, match);
        expect(reg.endMatch).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        reg.watchConnections(io, match);
        expect(reg.endMatch).toHaveBeenCalledWith(io, match, { reason: 'disconnect', forfeitedSlot: 2 });
    });
});
