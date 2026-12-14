// Daily Challenge prizes over HTTP: stored unclaimed when the day closes,
// paid once on claim and only to the caller, paid on open for apps that
// can't claim (no ?dailyClaim=1), and kept out of the popup for apps that
// can. Self-skips without MONGODB_URL.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import { hasDb, mongo, useDb } from './db.js';

describe.skipIf(!hasDb)('daily challenge prizes (integration)', () => {
    useDb();
    // Far-future closed days nothing else touches (syntheticHistory.test owns 2099-12-28).
    const days = ['2098-03-10', '2098-03-11'];
    const endsAt = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000);
    const cleanDays = () => Promise.all([
        col('leaderboard_payouts').deleteMany({ id: { $in: days.map((d) => `daily_challenge:${d}`) } }),
        col('synthetic_days').deleteMany({ day: { $in: days } }),
    ]);
    let server: Server;
    let origin: string;
    let col: Awaited<ReturnType<typeof mongo>>['col'];
    const users: { id: string; token: string }[] = [];

    beforeAll(async () => {
        ({ col } = await mongo());
        await cleanDays(); // a crashed earlier run would leave these days marked paid
        const { createUser } = await import('../../src/services/userService.js');
        const { signSession } = await import('../../src/auth/jwt.js');
        for (let i = 0; i < 2; i++) {
            const u = await createUser({ username: `dp_${randomUUID().slice(0, 8)}`, provider: 'anonymous', subject: randomUUID() });
            users.push({ id: u.id, token: signSession({ userId: u.id, username: u.username, provider: 'anonymous', tokenVersion: u.token_version }) });
        }
        const app = express();
        app.use(express.json());
        app.use('/api', (await import('../../src/routes/leaderboard.js')).leaderboardRouter);
        app.use('/api', (await import('../../src/routes/daily.js')).dailyRouter);
        server = app.listen(0, '127.0.0.1');
        await new Promise<void>((resolve) => server.on('listening', resolve));
        origin = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
    });
    afterAll(async () => {
        if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
        if (col) {
            const ids = users.map((u) => u.id);
            await col('leaderboard_rewards').deleteMany({ user_id: { $in: ids } });
            await cleanDays();
            const { deleteAccount } = await import('../../src/services/userService.js');
            for (const id of ids) await deleteAccount(id);
        }
    });

    type Reward = { id: string; board: string; rank: number; coins: number };
    async function req(index: number, path: string, method = 'GET'): Promise<{ rewards: Reward[] }> {
        const res = await fetch(origin + path, {
            method,
            headers: { authorization: `Bearer ${users[index]!.token}`, 'content-type': 'application/json' },
            body: method === 'POST' ? '{}' : undefined,
        });
        expect(res.status).toBe(200);
        return res.json();
    }
    const coinsOf = async (id: string) => (await col<{ coins: number }>('users').findOne({ id }))!.coins;
    const rewardDoc = (id: string) => col('leaderboard_rewards').findOne({ id }, { projection: { _id: 0 } });

    /** Player 0 solves `day` in one guess, then the day closes. Returns their prize. */
    async function closeDay(day: string) {
        const { payBucket, prizeFor, prizeMultiplier } = await import('../../src/services/leaderboardRewardsService.js');
        const { dailyStandings } = await import('../../src/services/dailyChallengeService.js');
        await col('daily_challenge_attempts').insertOne({
            challenge_date: day, user_id: users[0]!.id, guesses: [], solved: true, guess_count: 1, duration_ms: 1, created_at: new Date(),
        });
        await payBucket('daily_challenge', day, endsAt(day));
        const standings = await dailyStandings(day, endsAt(day).getTime() - 1);
        const rank = standings.findIndex((e) => e.userId === users[0]!.id) + 1;
        const doc = await col('leaderboard_rewards').findOne({ board: 'daily_challenge', bucket: day, user_id: users[0]!.id });
        expect(doc).toMatchObject({ rank, coins: prizeFor('daily_challenge', rank) * prizeMultiplier(endsAt(day)), claimed: false, seen: false });
        expect(doc!.coins).toBeGreaterThan(0);
        return doc as unknown as { id: string; coins: number };
    }

    it('stores the prize unclaimed when the day closes, once', async () => {
        const { payBucket } = await import('../../src/services/leaderboardRewardsService.js');
        const before = await coinsOf(users[0]!.id);
        await closeDay(days[0]!);
        expect(await coinsOf(users[0]!.id)).toBe(before);
        expect(await payBucket('daily_challenge', days[0]!, endsAt(days[0]!))).toEqual([]);
        expect(await col('leaderboard_rewards').countDocuments({ user_id: users[0]!.id, bucket: days[0]! })).toBe(1);
    });

    it('claims pay once, only to the caller, and never a prize paid at close', async () => {
        const a = users[0]!.id;
        const b = users[1]!.id;
        const prize = (await col('leaderboard_rewards').findOne({ user_id: a, bucket: days[0]! }))!;
        // Paid at close before claiming existed: no `claimed` field.
        await col('leaderboard_rewards').insertOne({
            id: randomUUID(), board: 'daily_challenge', bucket: '2098-03-01', user_id: a, rank: 1, coins: 75, label: 'the Daily Challenge for Mar 1', seen: false, created_at: new Date(),
        });

        expect((await req(0, '/daily/results')).rewards.map((r) => r.id)).toEqual([prize.id]);
        expect((await req(1, '/daily/results')).rewards).toEqual([]);

        const balanceA = await coinsOf(a);
        const balanceB = await coinsOf(b);
        expect((await req(1, '/daily/claim', 'POST')).rewards).toEqual([]);
        expect(await coinsOf(b)).toBe(balanceB);
        expect(await rewardDoc(prize.id)).toMatchObject({ claimed: false });

        const claims = await Promise.all([0, 1, 2].map(() => req(0, '/daily/claim', 'POST')));
        expect(claims.flatMap((c) => c.rewards.map((r) => r.id))).toEqual([prize.id]);
        expect(await coinsOf(a)).toBe(balanceA + prize.coins);
        expect(await rewardDoc(prize.id)).toMatchObject({ claimed: true, seen: true });
        expect((await req(0, '/daily/claim', 'POST')).rewards).toEqual([]);
        expect((await req(0, '/daily/results')).rewards).toEqual([]);
        expect(await coinsOf(a)).toBe(balanceA + prize.coins);
    });

    it('pays and lists prizes for apps that cannot claim; leaves them out for apps that can', async () => {
        const a = users[0]!.id;
        const prize = await closeDay(days[1]!);
        const weekly = randomUUID();
        await col('leaderboard_rewards').insertOne({
            id: weekly, board: 'weekly', bucket: '2098-W10', user_id: a, rank: 5, coins: 120, label: 'the weekly leaderboard', seen: false, created_at: new Date(),
        });
        const before = await coinsOf(a);

        const newApp = (await req(0, '/rewards/pending?dailyClaim=1')).rewards;
        expect(newApp.map((r) => r.id)).toEqual([weekly]);
        expect(await coinsOf(a)).toBe(before);
        expect(await rewardDoc(prize.id)).toMatchObject({ claimed: false });

        const oldApp = (await req(0, '/rewards/pending')).rewards;
        expect(oldApp.map((r) => r.id)).toContain(prize.id);
        expect(oldApp.map((r) => r.id)).toContain(weekly);
        expect(await coinsOf(a)).toBe(before + prize.coins);
        expect(await rewardDoc(prize.id)).toMatchObject({ claimed: true, seen: false });

        // The app retries GETs: a repeat still lists the prize and pays nothing more.
        expect((await req(0, '/rewards/pending')).rewards.map((r) => r.id)).toContain(prize.id);
        expect(await coinsOf(a)).toBe(before + prize.coins);
    });
});
