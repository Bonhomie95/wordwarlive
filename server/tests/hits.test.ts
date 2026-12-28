import { afterEach, expect, it, vi } from 'vitest';
import { hit } from '../src/utils/hits.js';

afterEach(() => vi.useRealTimers());

it('counts per key, in a window that starts with the first hit', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: 1_000_000 });
    expect([hit('a', 2000), hit('a', 2000), hit('b', 2000)]).toEqual([1, 2, 1]);
    vi.setSystemTime(1_001_999); // later hits don't push the end back
    expect(hit('a', 2000)).toBe(3);
    vi.setSystemTime(1_002_000);
    expect(hit('a', 2000)).toBe(1);
});

it('never limits with a window of 0', () => {
    expect([hit('zero', 0), hit('zero', 0)]).toEqual([1, 1]);
});
