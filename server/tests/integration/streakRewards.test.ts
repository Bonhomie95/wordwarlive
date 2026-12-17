// DB-backed checks for streak rewards: the Daily Bonus video's streak extra
// and a new reward day (15). Self-skips without MONGODB_URL.

import { describe, it, expect, afterAll } from 'vitest';
import { hasDb, useDb } from './db.js';

describe.skipIf(!hasDb)('streak rewards (integration)', () => {
    useDb();
    const created: string[] = [];

    afterAll(async () => {
        const { deleteAccount } = await import('../../src/services/userService.js');
        for (const id of created) await deleteAccount(id);
    });

    async function player(streak: number, daysSincePlay: number, shields = 0) {
        const { createUser } = await import('../../src/services/userService.js');
        const { col } = await import('../../src/db/mongo.js');
        const u = await createUser({
            username: `stk_${Math.random().toString(36).slice(2, 9)}`,
            provider: 'anonymous',
            subject: `streak-test-${Date.now()}-${Math.random()}`,
        });
        created.push(u.id);
        const last = new Date(Date.now() - daysSincePlay * 86_400_000).toISOString().slice(0, 10);
        await col('users').updateOne({ id: u.id }, { $set: { play_streak: streak, play_streak_best: streak, last_play_date: last, streak_shields: shields } });
        return u.id;
    }
    const balance = async (id: string) =>
        (await (await import('../../src/db/mongo.js')).col<{ coins: number; hint_credits: number }>('users').findOne({ id }))!;

    it('Daily Bonus video pays +2 coins per live streak day, nothing extra once the streak lapsed', async () => {
        const { processSsvReward } = await import('../../src/services/adsService.js');
        const claim = (id: string) => processSsvReward({
            transaction_id: `test-${id}-${Math.random()}`, custom_data: `${id}|daily_bonus`, reward_amount: '1', reward_item: 'x',
        });

        const live = await player(12, 1);
        const before = (await balance(live)).coins;
        expect((await claim(live)).granted).toBe(true);
        expect((await balance(live)).coins - before).toBe(30 + 24);

        const lapsed = await player(9, 5);
        const lapsedBefore = (await balance(lapsed)).coins;
        expect((await claim(lapsed)).granted).toBe(true);
        expect((await balance(lapsed)).coins - lapsedBefore).toBe(30);
    });

    it('day 15 pays its reward and points at day 20', async () => {
        const { advanceStreakOnMatchComplete } = await import('../../src/services/streakService.js');
        const id = await player(14, 1);
        const before = await balance(id);
        const r = await advanceStreakOnMatchComplete(id);
        expect(r).toMatchObject({ playStreak: 15, advanced: true, milestone: { day: 15, coins: 150, hintCredits: 3 }, nextMilestone: { day: 20 } });
        const after = await balance(id);
        expect(after.coins - before.coins).toBe(10 + 150);
        expect(after.hint_credits - before.hint_credits).toBe(3);
    });
});
