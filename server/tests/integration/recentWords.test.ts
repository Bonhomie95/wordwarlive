// A word a player had in the last 15 days stays out of their next match, and
// comes back after that; nobody plays three matches in a row without a 4- or
// 5-letter word (owner's rules, 2026-12-27 and 2026-12-29).
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { hasDb, mongo, useDb } from './db';

describe.skipIf(!hasDb)('words a player had lately', () => {
    useDb();

    it('covers 15 days, both seats and both Mystery words, and nobody else', async () => {
        const { col } = await mongo();
        const { recentWords } = await import('../../src/services/matchService.js');
        const [me, rival, other] = [randomUUID(), randomUUID(), randomUUID()];
        const match = (player1_id: string, player2_id: string, word: string, daysAgo: number, p2_word: string | null = null) =>
            ({ id: randomUUID(), player1_id, player2_id, word, p2_word, ended_at: new Date(Date.now() - daysAgo * 86_400_000) });
        await col('matches').insertMany([
            match(me, other, 'FRESH', 1),
            match(other, me, 'STILL', 14.9),
            match(me, other, 'AGAIN', 15.1),
            match(me, other, 'MINE', 2, 'YOURS'),
            match(rival, other, 'RIVAL', 3),
            match(other, randomUUID(), 'ELSE', 1),
        ]);

        expect([...await recentWords([me])].sort()).toEqual(['FRESH', 'MINE', 'STILL', 'YOURS']);
        expect([...await recentWords([me, rival])].sort()).toEqual(['FRESH', 'MINE', 'RIVAL', 'STILL', 'YOURS']);
    });

    it('a short word is due after two matches without one', async () => {
        const { col } = await mongo();
        const { shortWordDue } = await import('../../src/services/matchService.js');
        const [other, none, long, short, earlier] = Array.from({ length: 5 }, () => randomUUID()) as [string, string, string, string, string];
        // Newest last; half of them in the second seat.
        const played = (id: string, ...words: string[]) => words.map((word, i) => ({
            id: randomUUID(), word, p2_word: null,
            player1_id: i % 2 ? id : other, player2_id: i % 2 ? other : id,
            ended_at: new Date(Date.now() - (words.length - i) * 60_000),
        }));
        await col('matches').insertMany([
            ...played(long, 'GARDENS', 'BLANKETS'),
            ...played(short, 'GARDENS', 'TRAIN'),
            ...played(earlier, 'BIRD', 'GARDENS', 'BLANKETS'),
        ]);

        expect(await shortWordDue([none])).toBe(true);
        expect(await shortWordDue([long])).toBe(true);
        expect(await shortWordDue([short])).toBe(false);
        expect(await shortWordDue([earlier])).toBe(true);
        expect(await shortWordDue([short, long])).toBe(true); // either player is enough
    });
});
