// Which word a match gets: short words keep coming up at every rank, and a
// word a player had lately stays out as long as another one is left.
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/db/mongo.js', () => ({
    registerIndexes: () => {},
    col: () => ({
        find: () => ({ toArray: async () => ['ABLE', 'BIRD', 'CAKE'].map((word) => ({ word, length: 4, is_answer: true })) }),
    }),
}));

const { loadWordBank, pickRandomWord, rankAwareLength } = await import('../src/game/words.js');

/** Every length a rank can get, by trying the whole range of the dice. */
const lengths = (rank: number, dice: number[], shortDue = false) =>
    [...new Set(dice.flatMap((first) => [0, 0.34, 0.5, 0.67, 0.99].map((second) => {
        const rolls = [first, second];
        return rankAwareLength(rank, shortDue, () => rolls.shift()!);
    })))].sort((a, b) => a - b);

describe('picking a word', () => {
    it('gives every rank a short word in one game out of four', () => {
        for (const rank of [900, 1250, 1600, 2000, 2500]) expect(lengths(rank, [0, 0.24])).toEqual([4, 5]);
    });

    it('gives every rank a short word when one is due, whatever the dice say', () => {
        for (const rank of [900, 1250, 1600, 2000, 2500]) expect(lengths(rank, [0.25, 0.99], true)).toEqual([4, 5]);
    });

    it('otherwise follows the rank', () => {
        expect(lengths(1000, [0.25, 0.99])).toEqual([4, 5]);
        expect(lengths(1200, [0.25, 0.99])).toEqual([5, 6]);
        expect(lengths(1600, [0.25, 0.99])).toEqual([6, 7, 8]);
        expect(lengths(2500, [0.25, 0.99])).toEqual([9, 10]);
    });

    it('leaves out recent words until none is left', async () => {
        await loadWordBank();
        const pick = (used: string[]) => new Set(Array.from({ length: 60 }, () => pickRandomWord(4, new Set(used))));
        expect(pick(['ABLE', 'BIRD'])).toEqual(new Set(['CAKE']));
        expect(pick(['ABLE', 'BIRD', 'CAKE'])).toEqual(new Set(['ABLE', 'BIRD', 'CAKE']));
    });
});
