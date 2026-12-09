// Minimum app version gate. The app reports its version at launch and on
// every return to the foreground (GET /api/app/status); below the floor for
// its platform it shows a blocking "update" screen.

const VERSION_RE = /^\d{1,6}(\.\d{1,6}){0,3}$/;

export const isVersion = (v: string): boolean => VERSION_RE.test(v);

/** Compares dotted numeric versions: '1.0.9' < '1.0.10'. Missing parts count as 0. */
export function compareVersions(a: string, b: string): number {
    const pa = a.split('.').map(Number);
    const pb = b.split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const d = (pa[i] ?? 0) - (pb[i] ?? 0);
        if (d !== 0) return Math.sign(d);
    }
    return 0;
}

/** True when `version` is a real version below the floor set for `platform`. Unknown input never blocks. */
export function updateRequired(
    platform: string,
    version: string,
    floors: { ios: string; android: string }
): boolean {
    const floor = platform === 'ios' ? floors.ios : platform === 'android' ? floors.android : '';
    return floor !== '' && isVersion(version) && compareVersions(version, floor) < 0;
}
