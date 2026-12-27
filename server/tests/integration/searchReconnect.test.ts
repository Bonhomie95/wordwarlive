// A search belongs to the player, not to one connection. Phones reconnect all
// the time (another network, waking up), and installed apps (up to 1.0.14) say
// nothing when that happens on the search screen, so the server has to hand
// the search, or the match it found, to the new connection. Seen in production
// 2026-12-27: the old connection timed out 3 s into a new search and took it
// along, and the app searched forever. Real sockets, as the phones use; the
// cases mostly wait, so they run side by side.
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { io as connect } from '../../../mobile/node_modules/socket.io-client/build/esm/index.js';
import { hasDb, useDb } from './db';

type Phone = ReturnType<typeof connect>;
type Player = { id: string; token: string };

describe.skipIf(!hasDb)('searching through a reconnect', () => {
    useDb();
    let http: Server;
    let io: any;
    const phones: Phone[] = [];
    const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

    beforeAll(async () => {
        vi.stubGlobal('fetch', async () => { throw new Error('no network in tests'); }); // word meanings
        await (await import('../../src/game/words.js')).loadWordBank();
        const { createSocketServer } = await import('../../src/socket/server.js');
        http = createServer();
        io = createSocketServer(http);
        await new Promise<void>((r) => http.listen(0, r));
    });
    afterAll(async () => {
        await Promise.all(phones.map(async (p) => {
            if (p.connected) await p.timeout(5_000).emitWithAck('match_quit', {}).catch(() => {});
            p.disconnect();
        }));
        await io.close();
        await pause(200); // the connections still write that they closed
        vi.unstubAllGlobals();
    });

    /** Ranks far apart, so only players meant to meet can be paired. */
    let rank = 100_000;
    async function player(rankPoints = (rank += 10_000)): Promise<Player> {
        const { createUser } = await import('../../src/services/userService.js');
        const { signSession } = await import('../../src/auth/jwt.js');
        const { col } = await import('../../src/db/mongo.js');
        const u = await createUser({ username: `sr_${randomUUID().slice(0, 8)}`, provider: 'anonymous', subject: randomUUID() });
        await col('users').updateOne({ id: u.id }, { $set: { rank_points: rankPoints } });
        return { id: u.id, token: signSession({ userId: u.id, username: u.username, provider: 'anonymous', tokenVersion: u.token_version }) };
    }
    async function phone(p: Player): Promise<Phone> {
        const s = connect(`http://127.0.0.1:${(http.address() as AddressInfo).port}`, {
            auth: { token: p.token }, transports: ['websocket'], reconnection: false, forceNew: true,
        });
        phones.push(s);
        await next(s, 'connect');
        return s;
    }
    function next(s: Phone, event: string, ms = 5_000): Promise<any> {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => { s.off(event, done); reject(new Error(`no ${event} in ${ms} ms`)); }, ms);
            const done = (v: unknown) => { clearTimeout(timer); resolve(v); };
            s.once(event, done);
        });
    }
    async function search(p: Player): Promise<Phone> {
        const s = await phone(p);
        s.emit('queue_join');
        await next(s, 'queue_status');
        return s;
    }
    /** A live match for `p` on `s`, against someone who isn't connected. */
    async function inMatch(p: Player, s: Phone): Promise<string> {
        const { matchRegistry } = await import('../../src/socket/matchHandler.js');
        const rival = await player();
        const found = next(s, 'match_found');
        await matchRegistry.startMatch(io, { p1SocketId: s.id!, p2SocketId: null, p1UserId: p.id, p2UserId: rival.id, p1IsBot: false, p2IsBot: true, botDifficulty: 'easy', explicitWord: 'CRANE' });
        return (await found).matchId;
    }

    it.concurrent('keeps the new search when the old connection times out', async () => {
        const p = await player();
        const old = await phone(p);
        const now = await search(p);
        old.disconnect();
        await pause(300);
        await next(now, 'queue_status', 2_500);
    });

    it.concurrent('goes on searching when the phone drops and comes back', async () => {
        const p = await player();
        (await search(p)).disconnect();
        await next(await phone(p), 'queue_status', 7_000);
    });

    it.concurrent('never pairs a player whose phone is gone, and does once it is back', async () => {
        const a = await player(50_000);
        const b = await player(50_010);
        (await search(a)).disconnect();
        await pause(100);
        const there = await search(b);
        const early = await next(there, 'match_found', 1_500).catch(() => null);
        expect(early).toBeNull();
        const back = await phone(a);
        const [ma, mb] = await Promise.all([next(back, 'match_found', 9_000), next(there, 'match_found', 9_000)]);
        expect(ma.matchId).toBe(mb.matchId);
    });

    it.concurrent('shows the match that is still on when Play is pressed during it', async () => {
        const p = await player();
        const old = await phone(p);
        const matchId = await inMatch(p, old);
        old.disconnect();
        const back = await phone(p);
        back.emit('queue_join');
        expect((await next(back, 'match_found')).matchId).toBe(matchId);
    });

    it.concurrent('hands over a match that started while the phone was offline', async () => {
        const p = await player();
        const old = await phone(p);
        const matchId = await inMatch(p, old);
        old.disconnect();
        expect((await next(await phone(p), 'match_found', 7_000)).matchId).toBe(matchId);
    });

    it.concurrent('sends the search screen home when there is nothing to go on with, and only then', async () => {
        const lost = await phone(await player());
        const home = await phone(await player());
        home.emit('match_resume', {}, () => {}); // what an app that isn't searching says first
        const wrong = next(home, 'server_restarting', 6_000).then(() => true, () => false);
        await next(lost, 'server_restarting', 6_000);
        expect(await wrong).toBe(false);
    });

    it.concurrent('moves the search when Play is pressed on another phone; the first goes home', async () => {
        const p = await player();
        const first = await search(p);
        const home = next(first, 'server_restarting');
        const second = await search(p);
        await home;
        await next(second, 'queue_status', 2_500);
    });

    it.concurrent('ends the Classic search when a Mystery one starts, even if the Cancel was lost', async () => {
        const p = await player();
        const { submitWord } = await import('../../src/services/mysteryService.js');
        expect((await submitWord(p.id, 'CRANE')).ok).toBe(true);
        const s = await search(p);
        expect(await s.emitWithAck('mystery_queue', {})).toEqual({ ok: true });
        await next(s, 'mystery_queue_status');
        const both = await next(s, 'queue_status', 2_500).then(() => true, () => false);
        expect(both).toBe(false);
    });

    it.concurrent('handles a Cancel and a new Play that arrive together in that order', async () => {
        const p = await player();
        const s = await search(p);
        for (let i = 0; i < 10; i++) { s.emit('queue_leave'); s.emit('queue_join'); }
        await pause(500);
        await next(s, 'queue_status', 2_500);
    });
});
