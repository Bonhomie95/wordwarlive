// Solving the daily challenge pays nothing on the spot (prizes come by rank
// when the day closes) and a day can be solved once. Self-skips without
// MONGODB_URL. Uses today's real challenge word (read straight from the
// collection) so nothing about the shared challenge is modified.
// /me says when today's is solved, which is what stops the app's reminders.

import type { AddressInfo } from 'node:net';
import express from 'express';
import { describe, it, expect, afterAll, onTestFinished } from 'vitest';
import { hasDb, mongo, useDb } from './db.js';

describe.skipIf(!hasDb)('daily solve (integration)', () => {
    useDb();
    let userId: string | null = null;

    afterAll(async () => {
        if (!userId) return;
        const { col } = await mongo();
        await col('daily_challenge_attempts').deleteMany({ user_id: userId });
        await col('users').deleteOne({ id: userId });
    });

    it('grants no coins on solve, refuses a second solve', async () => {
        const { col } = await mongo();
        const { createUser } = await import('../../src/services/userService.js');
        const { getCoinBalance } = await import('../../src/services/coinsService.js');
        const { ensureAttemptStarted, getOrCreateTodaysChallenge, submitGuess, getMyAttempt } =
            await import('../../src/services/dailyChallengeService.js');
        const { loadWordBank } = await import('../../src/game/words.js');
        await loadWordBank();

        const u = await createUser({
            username: `dly_${Date.now().toString(36).slice(-7)}`,
            provider: 'anonymous',
            subject: `daily-test-${Date.now()}-${Math.random()}`,
        });
        userId = u.id;

        const { usersRouter } = await import('../../src/routes/users.js');
        const { signSession } = await import('../../src/auth/jwt.js');
        const server = express().use(usersRouter).listen(0);
        onTestFinished(() => { server.close(); });
        const headers = { authorization: `Bearer ${signSession({ userId: u.id, username: u.username, provider: 'anonymous', tokenVersion: 0 })}` };
        const solvedOn = async () => {
            const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/me`, { headers });
            return ((await res.json()) as { dailySolvedOn: string | null }).dailySolvedOn;
        };

        const { challengeDate } = await getOrCreateTodaysChallenge();
        const row = await col<{ word: string }>('daily_challenges').findOne({ challenge_date: challengeDate });
        const word = row!.word;

        const before = await getCoinBalance(u.id);
        await ensureAttemptStarted(u.id);
        expect(await solvedOn()).toBeNull(); // opened, not solved
        const r = await submitGuess(u.id, word);
        expect(await solvedOn()).toBe(challengeDate);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.solved).toBe(true);
        expect(r.coinsAwarded).toBe(0); // apps up to 1.0.12 show coins only when above 0
        expect(r.durationMs).toBe((await getMyAttempt(u.id))?.durationMs);
        expect(await getCoinBalance(u.id)).toBe(before);
        expect((await getMyAttempt(u.id))?.coinsAwarded).toBe(0);

        const again = await submitGuess(u.id, word);
        expect(again.ok).toBe(false);
        if (!again.ok) expect(again.errorCode).toBe('ALREADY_SOLVED');
        expect(await getCoinBalance(u.id)).toBe(before);
    });
});
