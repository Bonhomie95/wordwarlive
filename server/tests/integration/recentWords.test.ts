// A word a player had in the last 15 days stays out of their next match, and
// comes back after that (owner's rule, 2026-12-27).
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
});
