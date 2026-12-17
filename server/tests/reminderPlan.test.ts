import { describe, expect, it } from 'vitest';
import { planReminders } from '../../mobile/src/lib/reminderPlan';

describe('streak reminder', () => {
    // Noon UTC on a day the player has not played yet (streak alive from yesterday).
    const now = Date.parse('2026-12-17T12:00:00Z');
    const state = { playStreak: 9, lastPlayDate: '2026-12-16', lastDailyAdAt: null };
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
