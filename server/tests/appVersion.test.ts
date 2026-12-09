import { describe, expect, it } from 'vitest';
import { compareVersions, updateRequired } from '../src/utils/appVersion.js';

describe('app version floor', () => {
    it('compares dotted versions numerically', () => {
        expect(compareVersions('1.0.9', '1.0.10')).toBe(-1);
        expect(compareVersions('1.0.10', '1.0.10')).toBe(0);
        expect(compareVersions('1.1', '1.0.10')).toBe(1);
        expect(compareVersions('1.0', '1.0.0')).toBe(0);
    });

    it('blocks only real versions below the floor for their platform', () => {
        const floors = { ios: '1.0.11', android: '' };
        expect(updateRequired('ios', '1.0.10', floors)).toBe(true);
        expect(updateRequired('ios', '1.0.11', floors)).toBe(false);
        expect(updateRequired('ios', '1.2.0', floors)).toBe(false);
        expect(updateRequired('android', '1.0.0', floors)).toBe(false); // no floor set
        expect(updateRequired('web', '1.0.0', floors)).toBe(false);
        expect(updateRequired('ios', '', floors)).toBe(false); // unknown version never blocks
        expect(updateRequired('ios', '1.0.x', floors)).toBe(false);
    });
});
