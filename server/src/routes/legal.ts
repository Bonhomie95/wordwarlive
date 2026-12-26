// Hosted legal pages — both stores need a reachable Privacy Policy URL, Apple
// wants it linked in-app, and Google Play requires a WEB page where users can
// request account deletion (in addition to the in-app flow). Rendered from
// the Markdown in server/legal at boot; no build step, no extra dependency.
//
//   GET /legal/privacy         Privacy Policy
//   GET /legal/terms           Terms of Service
//   GET /legal/delete-account  How to delete your account (Play "delete
//                              account URL")
//   GET /legal/support         Support page (App Store "Support URL")

import { Router } from 'express';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const LEGAL_DIR = join(__dirname, '../../legal');

function escapeHtml(s: string): string {
    return s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

/** Inline markdown: **bold**, _em_, `code`, [text](url). Input is escaped first. */
function inline(s: string): string {
    return escapeHtml(s)
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|\s)_(.+?)_(?=\s|$|[.,;:])/g, '$1<em>$2</em>')
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>')
        .replace(/(^|\s)(https?:\/\/[^\s<]+?)([.,;:)]?)(?=\s|$)/g, '$1<a href="$2">$2</a>$3');
}

/**
 * Minimal Markdown → HTML: headings, paragraphs, bullet lists, blank lines.
 * Enough for policy text; anything fancier belongs in a real renderer.
 */
export function markdownToHtml(md: string): string {
    const out: string[] = [];
    let para: string[] = [];
    let inList = false;
    const flushPara = () => {
        if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`);
        para = [];
    };
    const closeList = () => {
        if (inList) out.push('</ul>');
        inList = false;
    };
    for (const raw of md.split('\n')) {
        const line = raw.trimEnd();
        const h = /^(#{1,6})\s+(.*)$/.exec(line);
        const li = /^\s*[-*]\s+(.*)$/.exec(line);
        if (h) {
            flushPara();
            closeList();
            out.push(`<h${h[1]!.length}>${inline(h[2]!)}</h${h[1]!.length}>`);
        } else if (li) {
            flushPara();
            if (!inList) out.push('<ul>');
            inList = true;
            out.push(`<li>${inline(li[1]!)}</li>`);
        } else if (line.trim() === '') {
            flushPara();
            closeList();
        } else if (inList && /^\s{2,}/.test(raw)) {
            // continuation of the previous bullet
            out[out.length - 1] = out[out.length - 1]!.replace(/<\/li>$/, ` ${inline(line.trim())}</li>`);
        } else {
            para.push(line.trim());
        }
    }
    flushPara();
    closeList();
    return out.join('\n');
}

function page(title: string, body: string, head = ''): string {
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)} · WordWar</title>
<style>
body{margin:0;background:#0F1115;color:#F2F4F7;font:16px/1.6 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif}
main{max-width:760px;margin:0 auto;padding:32px 20px 64px}
h1,h2,h3{line-height:1.25}h1{font-size:28px}h2{font-size:20px;margin-top:32px}
a{color:#3DDC97}code{background:#1F232B;padding:1px 5px;border-radius:4px}
nav{font-size:14px;color:#9AA1AC;margin-bottom:24px}nav a{margin-right:14px}
.box{background:#16191F;border:1px solid #2A2E37;border-radius:12px;padding:16px 20px;margin:16px 0}
</style>${head}</head><body><main>
<nav><a href="/legal/privacy">Privacy Policy</a><a href="/legal/terms">Terms of Service</a><a href="/legal/delete-account">Delete account</a><a href="/legal/support">Support</a></nav>
${body}
</main></body></html>`;
}

function load(name: string): string {
    return readFileSync(join(LEGAL_DIR, name), 'utf8');
}

// Rendered once at boot — the files only change on deploy.
const PRIVACY_HTML = page('Privacy Policy', markdownToHtml(load('PRIVACY.md')));
const TERMS_HTML = page('Terms of Service', markdownToHtml(load('TERMS.md')));
const DELETE_HTML = page(
    'Delete your account',
    `<h1>Delete your WordWar account</h1>
<p>Deleting your account permanently removes your profile, username, rank, coins,
cosmetics, friends, and match history. Purchase verification identifiers are retained
without an account link to prevent receipt reuse. This cannot be undone.</p>
<h2>Option 1 — in the app (instant)</h2>
<div class="box">Open WordWar → <strong>Profile</strong> → <strong>Settings &amp; Theme</strong> →
<strong>Account</strong> → <strong>Delete account</strong>, then confirm.</div>
<h2>Option 2 — by email</h2>
<div class="box">Email <a href="mailto:${escapeHtml(env.SUPPORT_EMAIL)}?subject=${encodeURIComponent('WordWar account deletion request')}">${escapeHtml(env.SUPPORT_EMAIL)}</a>
with the subject <em>“WordWar account deletion request”</em> and your in-game
username (and the email you signed in with, if any). We verify the request and
delete the account within 30 days, then confirm by reply.</div>
<h2>What is deleted</h2>
<ul>
<li>Your account and sign-in identifiers (email / Apple / Google identifier / guest device id).</li>
<li>Rank, coins, cosmetics, battle-pass progress, streaks, friends, blocks, and reports you filed.</li>
<li>Your matches, guesses, and replays. Opponents keep their own aggregate win/loss counts.</li>
<li>Push-notification tokens and the account link on purchase-verification records.</li>
</ul>
<p>Apple / Google keep your store purchase history under their own policies;
we do not receive card or payment details. See the <a href="/legal/privacy">Privacy Policy</a>.</p>`
);

const SUPPORT_HTML = page(
    'Support',
    `<h1>WordWar support</h1>
<p>WordWar is a real-time 1v1 word game by Bonhomie LLC. If something isn't
working or a purchase didn't arrive, we'll sort it out.</p>
<h2>Contact</h2>
<div class="box">Email <a href="mailto:${escapeHtml(env.SUPPORT_EMAIL)}?subject=${encodeURIComponent('WordWar support')}">${escapeHtml(env.SUPPORT_EMAIL)}</a>.
Include your in-game username and, for purchase issues, the store receipt or
order number. We reply within two business days.</div>
<h2>Common questions</h2>
<ul>
<li><strong>A purchase didn't show up.</strong> Open the Shop and pull down to refresh, or use <em>Restore Purchases</em> in Settings. If it still hasn't appeared, email us with the receipt.</li>
<li><strong>I lost my progress.</strong> Guest progress lives on one device. Link an Apple or Google account from Profile → Link account to keep it across devices.</li>
<li><strong>I was matched with a computer player.</strong> When no human opponent is available quickly, WordWar may match you with a computer player; this is disclosed in the <a href="/legal/terms">Terms of Service</a>.</li>
<li><strong>Someone is misbehaving.</strong> Use <em>Report</em> or <em>Block</em> on their profile; reports are reviewed by a human.</li>
<li><strong>Delete my account.</strong> See <a href="/legal/delete-account">Delete account</a>.</li>
</ul>
<p>See also the <a href="/legal/privacy">Privacy Policy</a> and <a href="/legal/terms">Terms of Service</a>.</p>`
);

export const legalRouter = Router();

legalRouter.use((_req, res, next) => {
    // Static text only — lock the CSP down for these HTML responses.
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
    res.setHeader('Cache-Control', 'public, max-age=3600');
    next();
});
legalRouter.get('/legal/privacy', (_req, res) => res.type('html').send(PRIVACY_HTML));
legalRouter.get('/legal/terms', (_req, res) => res.type('html').send(TERMS_HTML));
legalRouter.get('/legal/delete-account', (_req, res) => res.type('html').send(DELETE_HTML));
legalRouter.get('/legal/support', (_req, res) => res.type('html').send(SUPPORT_HTML));

// ─── One install link for shares ────────────────────────────────────────────
// Share messages carry a single link; phones go straight to their store and
// anything else gets a page with both.
const APP_STORE_URL = 'https://apps.apple.com/app/id6832551406';
const PLAY_URL = 'https://play.google.com/store/apps/details?id=dev.bonhomieinc.wordwar';
const GET_HTML = page(
    'Get WordWar',
    `<h1>WordWar: 1v1 Word Game</h1>
<p>Race a live opponent to the hidden word. On iPhone and Android.</p>
<div class="box"><p><a href="${APP_STORE_URL}">Download on the App Store</a></p><p><a href="${PLAY_URL}">Get it on Google Play</a></p></div>`
);

// Developers report that since July 2026 Instagram ignores App Store links on
// many iPhones, tapped or not: https://developer.apple.com/forums/thread/840249
// Its own undocumented hand-off still opens a page in the phone's browser,
// after asking the person, but only from a meta refresh or a tap, never from a
// script. `out=1` marks that second visit in the log, so we can count who gets
// through.
const LEAVE_INSTAGRAM_URL = `instagram://extbrowser/?url=${encodeURIComponent(
    `${process.env.RENDER_EXTERNAL_URL ?? 'http://localhost:4000'}/get?out=1`
)}`;
const instagramIosHtml = (jump: boolean) => page(
    'Get WordWar',
    `<h1>WordWar: 1v1 Word Game</h1>
<p>Race a live opponent to the hidden word.</p>
<p><a class="btn" href="${LEAVE_INSTAGRAM_URL}">Open in the App Store</a></p>
<p>Nothing happens? Tap ••• at the top, then “Open in external browser”, or try the <a href="${APP_STORE_URL}">direct link</a>.</p>`,
    `${jump ? `<meta http-equiv="refresh" content="0;url=${LEAVE_INSTAGRAM_URL}">\n` : ''}<style>nav{display:none}.btn{display:block;margin:28px 0;padding:18px;border-radius:14px;background:#3DDC97;color:#0F1115;font-size:19px;font-weight:700;text-align:center;text-decoration:none}</style>`
);

/** What `/get` answers for a browser: a store to jump to, or a page. `out` = it already left Instagram once. */
export function getLinkReply(ua: string, out = false): {
    store: 'ios' | 'android' | 'none';
    instagram?: string;
    redirect?: string;
    html?: string;
} {
    const instagram = /Instagram (\d+)/.exec(ua)?.[1];
    if (/iPhone|iPad|iPod/i.test(ua)) {
        return instagram
            // Marked but still in Instagram: jumping again would loop.
            ? { store: 'ios', instagram, html: instagramIosHtml(!out) }
            : { store: 'ios', redirect: APP_STORE_URL };
    }
    if (/Android/i.test(ua)) return { store: 'android', instagram, redirect: PLAY_URL };
    return { store: 'none', instagram, html: GET_HTML };
}

legalRouter.get('/get', (req, res) => {
    // The answer depends on the phone, and a saved copy would hide repeat taps and fixes.
    res.setHeader('Cache-Control', 'no-store');
    const out = req.query.out === '1';
    const { store, instagram, redirect, html } = getLinkReply(String(req.headers['user-agent'] ?? ''), out);
    // Compare with each store's own visit count to see where taps get lost.
    logger.info({ store, instagram, out }, 'get link');
    if (redirect) return res.redirect(302, redirect);
    res.type('html').send(html);
});
