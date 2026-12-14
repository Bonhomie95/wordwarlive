import { describe, expect, it } from 'vitest';
import { pickHintPosition } from '../src/services/hintService.js';

describe('pickHintPosition', () => {
    const picks = (...args: Parameters<typeof pickHintPosition>) =>
        new Set(Array.from({ length: 200 }, () => pickHintPosition(...args)?.position));

    it('skips greens, revealed cells and letters typed in the right place', () => {
        const history = [{ guess: 'CRANE', tiles: ['correct', 'absent', 'absent', 'absent', 'absent'], solved: false }] as Parameters<typeof pickHintPosition>[1];
        // BRAVE: B green, A revealed, typed R right and V wrong (the cell holds X).
        expect(picks('BRAVE', history, [2], ' R X ')).toEqual(new Set([3, 4]));
    });

    it('can reveal a letter typed in the wrong place', () => {
        // E typed in cell 0; it belongs in cell 4, which is still open.
        expect(picks('BRAVE', [], [], 'EBRAV')).toEqual(new Set([0, 1, 2, 3, 4]));
    });

    it('has nothing to give once every cell is typed right', () => {
        expect(pickHintPosition('BRAVE', [], [], 'brave')).toBeNull();
    });
});
