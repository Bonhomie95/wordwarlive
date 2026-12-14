import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepLease, LEASE_MS } from '../src/socket/lease.js';

describe('match ownership lease', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    const start = (renew: () => Promise<unknown>) => {
        const onLost = vi.fn();
        const stop = keepLease(renew, Date.now() + LEASE_MS, onLost, () => {});
        return { onLost, stop };
    };

    it('rides out a DB outage shorter than the lease (an Atlas election)', async () => {
        let down = true;
        const { onLost, stop } = start(() => (down ? Promise.reject(new Error('ReplicaSetNoPrimary')) : Promise.resolve()));
        await vi.advanceTimersByTimeAsync(25_000); // the beats at 10 s and 20 s fail
        down = false;
        await vi.advanceTimersByTimeAsync(300_000);
        expect(onLost).not.toHaveBeenCalled();
        stop();
    });

    it('gives up 5 s before an unrenewed lease lapses', async () => {
        const { onLost } = start(() => Promise.reject(new Error('down')));
        await vi.advanceTimersByTimeAsync(LEASE_MS - 5_001);
        expect(onLost).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(onLost).toHaveBeenCalledTimes(1);
    });

    it('gives up when renewals hang instead of failing', async () => {
        const { onLost } = start(() => new Promise(() => {}));
        await vi.advanceTimersByTimeAsync(LEASE_MS);
        expect(onLost).toHaveBeenCalledTimes(1);
    });

    it('stops renewing and watching once released', async () => {
        const renew = vi.fn(() => Promise.resolve());
        const { onLost, stop } = start(renew);
        await vi.advanceTimersByTimeAsync(10_000);
        stop();
        const beats = renew.mock.calls.length;
        await vi.advanceTimersByTimeAsync(LEASE_MS * 3);
        expect(renew).toHaveBeenCalledTimes(beats);
        expect(onLost).not.toHaveBeenCalled();
    });
});
