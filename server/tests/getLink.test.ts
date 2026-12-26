import { describe, it, expect } from 'vitest';
import { getLinkReply } from '../src/routes/legal.js';

const APPLE = 'https://apps.apple.com/app/id6832551406';
const PLAY = 'https://play.google.com/store/apps/details?id=dev.bonhomieinc.wordwar';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const ANDROID = 'Mozilla/5.0 (Linux; Android 16; SM-S931B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36';
const INSTAGRAM = 'Instagram 460.0.0.0.0';

describe('/get download link', () => {
    it('gives an iPhone inside Instagram a page that jumps to the App Store and has a button', () => {
        const r = getLinkReply(`${IPHONE} Mobile/15E148 ${INSTAGRAM} (iPhone16,2; iOS 27_2; en_US)`);
        expect(r).toMatchObject({ store: 'ios', instagram: '460' });
        expect(r.redirect).toBeUndefined();
        expect(r.html).toContain(`<meta http-equiv="refresh" content="0;url=${APPLE}">`);
        expect(r.html).toContain(`href="${APPLE}">Open in the App Store</a>`);
        expect(r.html).not.toContain('play.google.com');
    });

    it('still sends every other phone straight to its store', () => {
        expect(getLinkReply(`${IPHONE} Version/27.2 Mobile/15E148 Safari/604.1`)).toEqual({ store: 'ios', redirect: APPLE });
        expect(getLinkReply(ANDROID).redirect).toBe(PLAY);
        expect(getLinkReply(`${ANDROID} ${INSTAGRAM} Android (36/16)`)).toEqual({ store: 'android', instagram: '460', redirect: PLAY });
    });

    it('gives anything else a page with both stores and no jump', () => {
        for (const ua of ['', 'facebookexternalhit/1.1', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15']) {
            const r = getLinkReply(ua);
            expect(r.store).toBe('none');
            expect(r.html).toContain(APPLE);
            expect(r.html).toContain(PLAY);
            expect(r.html).not.toContain('http-equiv="refresh"');
        }
    });
});
