// Match ownership lease timing. A doc per NODE_ID holds lease_until and a
// heartbeat pushes it forward. A failed beat (an Atlas primary election takes
// ~10 s; on 2026-12-14 one killed the node) just waits for the next beat.
// Only a lease about to lapse unrenewed calls onLost, before another instance
// with the same NODE_ID could take it over and recover matches this one runs.
export const LEASE_MS = 45_000;
const BEAT_MS = 10_000;
const SAFETY_MS = 5_000;

/** Keeps a lease already written up to `heldUntil` (ms). Returns stop(). */
export function keepLease(
    renew: (until: Date) => Promise<unknown>,
    heldUntil: number,
    onLost: () => void,
    onBeatFailed: (err: unknown) => void,
): () => void {
    let stopped = false;
    let watchdog: NodeJS.Timeout | undefined;
    const arm = () => {
        clearTimeout(watchdog);
        watchdog = setTimeout(onLost, heldUntil - SAFETY_MS - Date.now());
        watchdog.unref?.();
    };
    arm();
    const beat = setInterval(() => {
        const until = Date.now() + LEASE_MS;
        renew(new Date(until)).then(() => {
            if (!stopped && until > heldUntil) { heldUntil = until; arm(); }
        }, onBeatFailed);
    }, BEAT_MS);
    beat.unref?.();
    return () => { stopped = true; clearInterval(beat); clearTimeout(watchdog); };
}
