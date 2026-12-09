import { hostname } from 'node:os';
// Validated, typed environment loading. Importing this file is the only way
// the rest of the codebase reads env — that gives us a single failure point
// if something's misconfigured.

import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { isVersion } from '../utils/appVersion.js';

const appVersionFloor = z
    .string()
    .refine((v) => v === '' || isVersion(v), 'expected a version like 1.0.11, or empty')
    .default('');

const schema = z.object({
    NODE_ENV: z
        .enum(['development', 'production', 'test'])
        .default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    LOG_LEVEL: z
        .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace'])
        .default('info'),
    CORS_ORIGINS: z.string().default('*'),
    // How many proxy hops to trust for the client IP (rate limiting). 0 =
    // direct exposure (use the socket address). Set to 1 behind a single
    // load balancer / reverse proxy. Trusting more hops than you actually
    // have lets clients spoof X-Forwarded-For and bypass rate limits.
    // Render is 3 (measured 2026-11-20: X-Forwarded-For arrives as client,
    // edge, internal LB; with 1 every player shared the LB's 10.x address).
    TRUST_PROXY: z.coerce.number().int().nonnegative().default(0),

    // Stable identity for THIS server instance. Used to namespace the
    // per-node matchmaking queue (so a node only ever pairs players whose
    // sockets it actually holds — see socket/matchmaking.ts) and to label
    // logs/metrics in a multi-node deployment. Defaults to the hostname, or
    // a random id if unset — but set it explicitly (e.g. the pod/task name)
    // in production so a restarted instance reuses its queue namespace.
    NODE_ID: z.string().optional().default(''),

    MONGODB_URL: z.string().min(1, 'MONGODB_URL is required'),
    REDIS_URL: z.string().min(1, 'REDIS_URL is required'),
    // MongoDB connection pool size.
    DB_POOL_MAX: z.coerce.number().int().min(2).default(50),

    JWT_SECRET: z
        .string()
        .min(
            32,
            'JWT_SECRET must be at least 32 chars. Generate one with: openssl rand -hex 64'
        ),
    JWT_EXPIRES_IN: z.string().default('30d'),

    GOOGLE_CLIENT_IDS: z.string().optional().default(''),
    APPLE_BUNDLE_ID: z.string().optional().default(''),
    // Sign in with Apple server credentials (Apple Developer → Keys → "Sign in
    // with Apple" key). Used to exchange the sign-in authorization code for a
    // refresh token and to REVOKE it on account deletion, which Apple requires
    // (guideline 5.1.1(v)). All three must be set together; otherwise revocation
    // is skipped with a warning.
    APPLE_TEAM_ID: z.string().optional().default(''),
    APPLE_KEY_ID: z.string().optional().default(''),
    // The .p8 contents. Newlines may be escaped as \n in the env value.
    APPLE_PRIVATE_KEY: z.string().optional().default(''),

    // Shown on the hosted legal pages and the account-deletion page.
    SUPPORT_EMAIL: z.string().optional().default('support@bonhomieinc.dev'),

    // Oldest app version allowed to play, per platform (e.g. 1.0.11). Apps
    // below it show a blocking "update" screen (apps from 1.0.10 on carry the
    // check). Empty = no floor. Raise it only once that version is live in
    // the store, or players are told to install an update they can't get.
    MIN_IOS_VERSION: appVersionFloor,
    MIN_ANDROID_VERSION: appVersionFloor,

    GROQ_API_KEY: z.string().optional().default(''),
    GROQ_MODEL: z.string().default('llama-3.3-70b-versatile'),

    // Error reporting. When set (and @sentry/node installed), exceptions are
    // forwarded to Sentry; otherwise they're logged. Leave empty in dev.
    SENTRY_DSN: z.string().optional().default(''),

    // Optional bearer token guarding GET /metrics. Leave empty to expose it
    // openly (fine when only reachable on an internal network).
    METRICS_TOKEN: z.string().optional().default(''),

    // ─── In-app purchase verification ───────────────────────────────────────
    // When false (dev default), purchase endpoints grant items without
    // contacting the stores so the shop stays interactive locally. Turn ON
    // in production so receipts are verified before anything is granted.
    // Defaults ON in production so a missing env can never ship unverified
    // purchases; set IAP_ENFORCE=false explicitly to opt out (dev/staging).
    IAP_ENFORCE: z
        .enum(['true', 'false'])
        .default(process.env.NODE_ENV === 'production' ? 'true' : 'false')
        .transform((v) => v === 'true'),
    // App Store shared secret (App Store Connect → App → App-Specific Shared
    // Secret). Required for iOS receipt verification when IAP_ENFORCE=true.
    APPLE_IAP_SHARED_SECRET: z.string().optional().default(''),
    // Play Store package name + a service-account JSON (stringified) with the
    // androidpublisher scope. Required for Android verification when enforced.
    GOOGLE_PLAY_PACKAGE_NAME: z.string().optional().default(''),
    GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: z.string().optional().default(''),

    MATCH_DURATION_SECONDS: z.coerce.number().int().positive().default(360),
    MATCHMAKING_RANGE_START: z.coerce.number().int().positive().default(200),
    MATCHMAKING_RANGE_EXPANDED: z.coerce.number().int().positive().default(500),
    GUESS_RATE_LIMIT_MS: z.coerce.number().int().nonnegative().default(2000),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
    console.error('❌ Invalid environment configuration:');
    for (const issue of parsed.error.issues) {
        console.error(`  • ${issue.path.join('.')}: ${issue.message}`);
    }
    process.exit(1);
}

if (parsed.data.NODE_ENV === 'production' && !parsed.data.IAP_ENFORCE) {
    throw new Error('IAP_ENFORCE must be true in production');
}

if (parsed.data.NODE_ENV === 'production' &&
    (!parsed.data.APPLE_BUNDLE_ID || !parsed.data.APPLE_TEAM_ID || !parsed.data.APPLE_KEY_ID || !parsed.data.APPLE_PRIVATE_KEY)) {
    throw new Error('Apple sign-in requires token revocation credentials in production');
}

// Fail fast on the remaining production misconfigurations: each of these
// would otherwise surface as a broken purchase/login or an open endpoint.
if (parsed.data.NODE_ENV === 'production') {
    const problems: string[] = [];
    if (!parsed.data.GOOGLE_PLAY_PACKAGE_NAME || !parsed.data.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON)
        problems.push('GOOGLE_PLAY_PACKAGE_NAME and GOOGLE_PLAY_SERVICE_ACCOUNT_JSON are required to verify Android purchases');
    if (!parsed.data.GOOGLE_CLIENT_IDS.trim())
        problems.push('GOOGLE_CLIENT_IDS is empty, so Google sign-in would reject every token');
    if (parsed.data.CORS_ORIGINS.trim() === '*')
        problems.push('CORS_ORIGINS must list the admin dashboard origin(s), not "*"');
    if (!parsed.data.METRICS_TOKEN)
        problems.push('METRICS_TOKEN is required so GET /metrics is not public');
    if (problems.length) {
        throw new Error('Production configuration errors:\n  • ' + problems.join('\n  • '));
    }
}

export const env = {
    ...parsed.data,
    // Resolve a stable node id: explicit NODE_ID → OS hostname → random.
    nodeId:
        parsed.data.NODE_ID ||
        process.env.HOSTNAME || hostname() ||
        `node-${randomUUID().slice(0, 8)}`,
    googleClientIds: parsed.data.GOOGLE_CLIENT_IDS.split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    corsOrigins:
        parsed.data.CORS_ORIGINS === '*'
            ? '*'
            : parsed.data.CORS_ORIGINS.split(',').map((s) => s.trim()),
    applePrivateKey: parsed.data.APPLE_PRIVATE_KEY.replace(/\\n/g, '\n'),
    appleRevokeConfigured: !!(
        parsed.data.APPLE_BUNDLE_ID &&
        parsed.data.APPLE_TEAM_ID &&
        parsed.data.APPLE_KEY_ID &&
        parsed.data.APPLE_PRIVATE_KEY
    ),
} as const;

export type Env = typeof env;
