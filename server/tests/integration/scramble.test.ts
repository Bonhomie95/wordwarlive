// Scramble against a bot holds the bot back as long as it would jumble a
// human's board. Needs the env (the match handler loads it), like the DB suites.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasDb } from './db';

describe.skipIf(!hasDb)('scramble against a bot', () => {
    afterEach(() => vi.useRealTimers());

    it('pushes the pending bot guess back, or charges the next one while the bot is thinking', async () => {
        vi.useFakeTimers();
        const { MatchRegistry, SCRAMBLE_MS } = await import('../../src/socket/matchHandler.js');
        const reg = new MatchRegistry() as any; // private methods under test
        const step = vi.fn();
        reg.botStep = step;
        const match: any = { botDueAt: Date.now() + 1000, botTimerHandle: setTimeout(step, 1000) };

        reg.delayBot(null, match, SCRAMBLE_MS);
        vi.advanceTimersByTime(1000 + SCRAMBLE_MS - 1);
        expect(step).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(step).toHaveBeenCalledTimes(1);

        // Mid-guess (no timer pending): the next think time pays instead.
        match.botTimerHandle = null;
        reg.delayBot(null, match, SCRAMBLE_MS);
        expect(match.botPenaltyMs).toBe(SCRAMBLE_MS);
        Object.assign(match, { ended: false, p1IsBot: true, p2IsBot: false, p1Word: 'CRANE', p2Word: 'CRANE', p1Guesses: [], p2Guesses: [] });
        const before = Date.now();
        reg.scheduleBotGuess(null, match);
        expect(match.botPenaltyMs).toBe(0);
        expect(match.botDueAt - before).toBeGreaterThanOrEqual(SCRAMBLE_MS);
        clearTimeout(match.botTimerHandle);
    });
});
