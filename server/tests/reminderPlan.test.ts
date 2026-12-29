import { afterEach, describe, expect, it } from 'vitest';
import { planReminders, utcDay } from '../../mobile/src/lib/reminderPlan';

describe('streak reminder', () => {
    // Noon UTC on a day the player has not played yet (streak alive from yesterday).
    const now = Date.parse('2026-12-17T12:00:00Z');
    const state = { userId: 'u', playStreak: 9, lastPlayDate: '2026-12-16', lastDailyAdAt: null };
    const streakBody = (next: { day: number; coins: number } | null) =>
        planReminders(now, { ...state, next }).find((r) => r.id === 'streak')?.body;

    it('names the reward when the next match lands on a reward day', () => {
        expect(streakBody({ day: 10, coins: 100 })).toBe('One match before midnight UTC makes it day 10: +100 streak coins.');
    });
    it('keeps the plain text otherwise', () => {
        expect(streakBody({ day: 15, coins: 150 })).toContain('keeps it going');
        expect(streakBody(null)).toContain('keeps it going');
    });
});

// A phone alert a day, at a random time, until that day's (UTC) word is solved.
describe('Daily Challenge reminder', () => {
    const home = process.env.TZ;
    afterEach(() => {
        if (home === undefined) delete process.env.TZ;
        else process.env.TZ = home;
    });
    const state = { userId: 'someone', playStreak: 9, lastPlayDate: '2026-12-16', lastDailyAdAt: null };
    const now = Date.parse('2026-12-17T12:00:00Z');
    const daily = (s: Partial<typeof state> & { dailySolvedOn?: string | null } = {}, at = now) =>
        planReminders(at, { ...state, ...s }).filter((r) => r.id.startsWith('daily-'));
    const day = (t: number) => new Date(t).toDateString();

    for (const zone of ['America/Los_Angeles', 'America/New_York', 'Europe/London', 'Asia/Tokyo', 'Pacific/Auckland']) {
        it(`comes once a day in waking hours, clear of the others (${zone})`, () => {
            process.env.TZ = zone;
            const times = new Set<string>();
            for (let i = 0; i < 200; i++) {
                const plan = planReminders(now, { ...state, userId: `player-${i}` });
                const mine = plan.filter((r) => r.id.startsWith('daily-'));
                expect(mine.length).toBeGreaterThanOrEqual(6); // today's may be past
                expect(new Set(mine.map((r) => day(r.at))).size).toBe(mine.length);
                for (const r of mine) {
                    const d = new Date(r.at);
                    expect(d.getHours()).toBeGreaterThanOrEqual(12);
                    expect(d.getHours()).toBeLessThan(22);
                    for (const o of plan) if (o !== r) expect(Math.abs(o.at - r.at)).toBeGreaterThanOrEqual(2 * 3_600_000);
                    times.add(d.toTimeString().slice(0, 5));
                }
            }
            expect(times.size).toBeGreaterThan(300); // random, not one fixed hour
        });
    }

    it('keeps its times when the plan is rebuilt', () => {
        const later = daily({}, now + 5 * 60_000);
        expect(later.length).toBeGreaterThan(0);
        for (const r of later) expect(daily()).toContainEqual(r);
    });

    it('skips the day that is solved, and only that one', () => {
        const all = daily();
        const solved = utcDay(all[1]!.at);
        const left = daily({ dailySolvedOn: solved });
        expect(left.map((r) => r.at)).toEqual(all.filter((r) => utcDay(r.at) !== solved).map((r) => r.at));
        expect(left.length).toBeLessThan(all.length);
        expect(daily({ dailySolvedOn: '2026-12-01' })).toEqual(all);
    });
});
