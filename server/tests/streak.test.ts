import { describe, it, expect } from 'vitest';
import { MILESTONES, nextMilestone, nextStreak, streakVideoBonus } from '../src/services/streakService.js';

describe('nextStreak (Streak Shield semantics)', () => {
    const today = '2026-09-24';
    it('first ever play starts at 1', () => {
        expect(nextStreak({ lastPlayDate: null, today, streak: 0, shields: 2 })).toEqual({ streak: 1, shieldsUsed: 0 });
    });
    it('played yesterday → +1, no shield used', () => {
        expect(nextStreak({ lastPlayDate: '2026-09-23', today, streak: 4, shields: 1 })).toEqual({ streak: 5, shieldsUsed: 0 });
    });
    it('missed one day with a shield → streak survives, one shield burned', () => {
        expect(nextStreak({ lastPlayDate: '2026-09-22', today, streak: 4, shields: 1 })).toEqual({ streak: 5, shieldsUsed: 1 });
    });
    it('missed two days with two shields → both burned', () => {
        expect(nextStreak({ lastPlayDate: '2026-09-21', today, streak: 9, shields: 2 })).toEqual({ streak: 10, shieldsUsed: 2 });
    });
    it('missed more days than shields → streak resets, shields kept', () => {
        expect(nextStreak({ lastPlayDate: '2026-09-20', today, streak: 9, shields: 2 })).toEqual({ streak: 1, shieldsUsed: 0 });
        expect(nextStreak({ lastPlayDate: '2026-09-22', today, streak: 4, shields: 0 })).toEqual({ streak: 1, shieldsUsed: 0 });
    });
});

describe('streak rewards', () => {
    it('keeps every reward live apps promise (5/10/25/50/100) and adds 15, 20, 30, 75', () => {
        const byDay = Object.fromEntries(MILESTONES.map((m) => [m.day, [m.coins, m.hintCredits]]));
        expect(byDay).toEqual({
            5: [50, 1], 10: [100, 2], 15: [150, 3], 20: [200, 4], 25: [250, 5],
            30: [300, 6], 50: [500, 10], 75: [750, 15], 100: [1000, 20],
        });
    });
    it('next reward day', () => {
        expect([0, 4, 5, 29, 30, 99].map((d) => nextMilestone(d)?.day)).toEqual([5, 5, 10, 30, 50, 100]);
        expect(nextMilestone(100)).toBeNull();
    });
    it('Daily Bonus video adds +2 coins per streak day, capped at +60', () => {
        expect([-1, 0, 1, 12, 30, 45].map(streakVideoBonus)).toEqual([0, 0, 2, 24, 60, 60]);
    });
});
