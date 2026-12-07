import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { useReducedMotion as useStartupReducedMotion } from 'react-native-reanimated';

/** Seeded with the system setting Reanimated reads synchronously at startup,
 *  so mount animations (PopIn, the intro, entrances) see the real value on
 *  their first frame instead of a placeholder; follows changes while open. */
export function useReducedMotion(): boolean {
    const [reduced, setReduced] = useState(useStartupReducedMotion());
    useEffect(() => {
        let active = true;
        const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
        AccessibilityInfo.isReduceMotionEnabled().then((value) => {
            if (active) setReduced(value);
        }).catch(() => {});
        return () => { active = false; sub.remove(); };
    }, []);
    return reduced;
}
