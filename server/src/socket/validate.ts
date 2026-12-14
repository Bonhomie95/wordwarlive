// Runtime validation for socket events.
//
// HTTP routes validate their bodies with zod; the socket layer historically
// did not — it trusted the TypeScript types, which are erased at runtime.
// That let a malicious client send arbitrary payloads (e.g. an unexpected
// `powerup_use.kind`, which was interpolated into SQL). Every inbound event
// payload now goes through a schema here before any handler logic runs.

import { z } from 'zod';

export const guessSubmitSchema = z.object({
    guess: z.string().min(1).max(16),
});

/** The row the player is typing (not entered yet), one character per cell,
 *  space for an empty cell. Hints skip cells that already hold the right
 *  letter. Optional: apps before 1.0.12 don't send it. */
const typedRow = z.string().max(16).optional();

export const powerUpSchema = z.object({
    // Whitelisted — this value ends up selecting a DB column, so it must be
    // one of exactly these three. Never trust the wire type at runtime.
    kind: z.enum(['reveal', 'scramble', 'lock']),
    targetGuessIndex: z.number().int().nonnegative().optional(),
    current: typedRow,
});

export const hintRequestSchema = z.object({ current: typedRow });

/** Reactions players may send an opponent. A fixed set, so the relay can
 *  never carry free text (it would otherwise be an unmoderated chat channel). */
export const ALLOWED_EMOJI = ['👍', '👏', '😂', '😮', '😅', '😤', '🔥', '🎉'] as const;

export const emojiSchema = z.object({
    emoji: z.enum(ALLOWED_EMOJI),
});

export const privateJoinSchema = z.object({
    code: z.string().min(1).max(16),
});

export const friendChallengeSchema = z.object({
    friendId: z.string().uuid(),
});

export const friendChallengeRespondSchema = z.object({
    challengeId: z.string().min(1).max(64),
    accept: z.boolean(),
    /** Mystery invites: the accepter's word for the challenger to race. */
    word: z.string().max(16).optional(),
});

/** Challenge anyone (friend or leaderboard), Classic or Mystery. Leaderboard
 *  filler ids aren't uuids, so the id is just a bounded string. */
export const challengeSendSchema = z.object({
    targetId: z.string().min(1).max(64),
    mode: z.enum(['classic', 'mystery']),
    word: z.string().max(16).optional(),
});

/** Parse a payload against a schema, returning the typed value or null. */
export function parse<T>(schema: z.ZodType<T>, payload: unknown): T | null {
    const r = schema.safeParse(payload);
    return r.success ? r.data : null;
}
