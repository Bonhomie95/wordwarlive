// Counters for rate limits. They live in this process: one instance serves every
// player (a live match can't leave its process either), so nothing is shared,
// and unlike the Redis they replaced, they can't be down.
const windows = new Map<string, { count: number; until: number }>();

/** Counts this call; returns how many `key` has had in its window, which starts with the first. */
export function hit(key: string, windowMs: number): number {
    const now = Date.now();
    const open = windows.get(key);
    if (open && open.until > now) return ++open.count;
    windows.set(key, { count: 1, until: now + windowMs });
    return 1;
}

setInterval(() => {
    const now = Date.now();
    for (const [key, { until }] of windows) if (until <= now) windows.delete(key);
}, 60_000).unref();
