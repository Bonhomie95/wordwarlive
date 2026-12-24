import { describe, expect, it } from 'vitest';
import { agreedToPersonalizedAds } from '../../mobile/src/ads/gdpr';

// Apple rejected 1.0.14 (5.1.1(iv)) for showing its tracking prompt after a "no" here.
describe('GDPR form answer', () => {
    it.each(['11111111111', '1011'])('%s is a yes to personalized ads', (purposes) => {
        expect(agreedToPersonalizedAds(purposes)).toBe(true);
    });
    it.each(['00000000000', '10000000000', '01111111111', '11011111111', '11101111111', '', null, undefined])(
        '%s is a no',
        (purposes) => {
            expect(agreedToPersonalizedAds(purposes)).toBe(false);
        }
    );
});
