// Shared protocol types. Mirrored verbatim in mobile/src/types/index.ts.
// When you change the wire format, change BOTH files.

export type Tile = 'correct' | 'misplaced' | 'wrong';

export type AuthProvider = 'anonymous' | 'email' | 'google' | 'apple';

export type RankTier =
    | 'stone'
    | 'bronze'
    | 'silver'
    | 'gold'
    | 'platinum'
    | 'diamond'
    | 'master'
    | 'legend';

export type CosmeticCategory =
    | 'board_theme'
    | 'victory_anim'
    | 'avatar'
    | 'nameplate'
    | 'profile_border';

export type PowerUp = 'reveal' | 'scramble' | 'lock';

/** What the client sees about itself or any other user. Never includes
 *  password hashes, oauth subjects, or anything sensitive. */
export interface PublicUser {
    id: string;
    username: string;
    provider: AuthProvider;
    rankPoints: number;
    rankTier: RankTier;
    wins: number;
    losses: number;
    equipped?: {
        boardTheme: string | null;
        victoryAnim: string | null;
        avatar: string | null;
        nameplate: string | null;
        profileBorder: string | null;
    };
}

export interface AuthResponse {
    token: string;
    user: PublicUser;
}

export interface Cosmetic {
    id: string;
    category: CosmeticCategory;
    name: string;
    description: string | null;
    priceCents: number;
    rarity: 'common' | 'rare' | 'epic' | 'legendary';
    renderData: Record<string, unknown>;
    availableInShop: boolean;
    owned: boolean;
}

export interface BattlePassState {
    seasonNumber: number;
    name: string;
    endsAt: string; // ISO
    xp: number;
    xpPerTier: number;
    currentTier: number;
    maxTier: number;
    premium: boolean;
    rewards: BattlePassReward[];
}

export interface BattlePassReward {
    tier: number;
    track: 'free' | 'premium';
    cosmeticId: string | null;
    claimed: boolean;
    /** True if this user has crossed the XP threshold for this tier. */
    unlocked: boolean;
}

// ─── Socket.io protocol ────────────────────────────────────────────────────

export interface ClientToServerEvents {
    /** Answered at once, so the app can time its connection (slow-network notice). */
    net_ping: (ack: () => void) => void;
    /** Enter the matchmaking queue. */
    queue_join: () => void;
    /** Leave the queue (the user backed out before a match was found). */
    queue_leave: () => void;
    /** Submit a guess in the active match. */
    guess_submit: (
        payload: { guess: string },
        ack: (resp: GuessAck) => void
    ) => void;
    /** Spend a power-up. */
    powerup_use: (
        payload: { kind: PowerUp; targetGuessIndex?: number; current?: string },
        ack: (resp: { ok: boolean; error?: string }) => void
    ) => void;
    /** Request a hint. The server picks an unrevealed correct letter and
     *  charges the user (free / credit / coins waterfall). */
    hint_request: (
        /** `current`: the row being typed (space = empty cell); hints skip
         *  cells that already hold the right letter. */
        payload: { current?: string },
        ack: (resp: HintAck) => void
    ) => void;
    /** Reattach to an in-flight match after a brief disconnect. The server
     *  replays match state (players, current grids, timer) on success.
     *  Times out if no match is found or the grace period has expired. */
    match_resume: (
        payload: Record<string, never>,
        ack: (resp: { ok: boolean; reason?: string }) => void
    ) => void;
    /** Forfeit the current match. Opponent wins immediately. The quitter
     *  gets the loss recorded normally (rank delta, stats, etc.). Unlike
     *  a disconnect, no grace period — this is an explicit choice. */
    match_quit: (
        payload: Record<string, never>,
        ack: (resp: { ok: boolean; reason?: string }) => void
    ) => void;
    /** Fire an emoji reaction at the opponent. Rate-limited server-side
     *  (1 per second). */
    emoji_send: (payload: { emoji: string }) => void;
    /** Enter the mystery-mode queue. Requires a pending submission via the
     *  /api/mystery/submit REST endpoint first. Server polls every few
     *  seconds to find a same-length opponent and creates the match. */
    mystery_queue: (
        payload: Record<string, never>,
        ack: (resp: { ok: boolean; error?: string }) => void
    ) => void;
    /** Leave the mystery queue (without withdrawing the submission). */
    mystery_leave: (payload: Record<string, never>) => void;
    /** Join a private match by code. The host must have an open socket and
     *  the code must still be valid (15min TTL). On success both sockets
     *  enter the same match (mode='classic' for now). */
    private_join: (
        payload: { code: string },
        ack: (resp: { ok: boolean; error?: string }) => void
    ) => void;
    /** Live-challenge a friend. Sends them an instant prompt; if they're
     *  offline / busy the ack fails. On accept the server starts a match. */
    friend_challenge: (
        payload: { friendId: string },
        ack: (resp: ChallengeAck) => void
    ) => void;
    /** Respond to an incoming friend challenge (accept starts the match). */
    friend_challenge_respond: (
        payload: { challengeId: string; accept: boolean; word?: string },
        ack: (resp: { ok: boolean; error?: string }) => void
    ) => void;
    /** Challenge anyone (friend or leaderboard), Classic or Mystery. */
    challenge_send: (
        payload: { targetId: string; mode: 'classic' | 'mystery'; word?: string },
        ack: (resp: ChallengeAck) => void
    ) => void;
    /** Cancel your own outstanding outgoing challenge. */
    friend_challenge_cancel: (payload: Record<string, never>) => void;
}

export interface ServerToClientEvents {
    session_revoked: (payload: { suspended: boolean }) => void;
    queue_status: (payload: QueueStatus) => void;
    /** Mystery-queue-specific status. Pushed each tick while the player is
     *  waiting. Lets the UI show a countdown to bot-fallback. */
    mystery_queue_status: (payload: MysteryQueueStatus) => void;
    match_found: (payload: MatchFound) => void;
    match_start: (payload: MatchStart) => void;
    /** Pushed to BOTH players whenever either submits a guess. */
    guess_result: (payload: GuessBroadcast) => void;
    /** The opponent scrambled this player's board for durationMs (visual only). */
    opponent_scramble: (payload: { durationMs: number }) => void;
    /** Reveal-powerup result: a single (position, letter) tuple sent only
     *  to the requester. */
    powerup_reveal_letter: (payload: { position: number; letter: string }) => void;
    /** The OPPONENT just locked you — you can't use powerups for durationMs. */
    powerup_locked: (payload: { durationMs: number }) => void;
    /** Opponent fired an emoji reaction. The client renders it briefly
     *  over the opponent's grid. */
    opponent_emoji: (payload: { emoji: string }) => void;
    match_tick: (payload: { msRemaining: number }) => void;
    /** The opponent's connection: 'weak' when they've been quiet a while or
     *  dropped (forfeitInMs: when the match goes to you if they stay away and
     *  you're fine), 'ok' when they're back. Never sent in bot matches. */
    opponent_connection: (payload: { state: 'ok' | 'weak'; forfeitInMs?: number }) => void;
    match_over: (payload: MatchOver) => void;
    error: (payload: { message: string; code?: string }) => void;
    /** The server is draining for a restart/deploy. Clients may show a brief
     *  notice; in-flight matches are given `graceMs` to finish. */
    server_restarting: (payload: { graceMs: number }) => void;
    /** A friend wants to play — pushed to the challenged user. */
    friend_challenge_incoming: (payload: {
        challengeId: string;
        fromUserId: string;
        fromUsername: string;
        mode?: 'classic';
        expiresAt?: number;
        expiresInMs?: number;
    }) => void;
    /** A Mystery invite (its own event so older apps, which can't send a
     *  word back, never see it). */
    mystery_challenge_incoming: (payload: {
        challengeId: string;
        fromUserId: string;
        fromUsername: string;
        wordLength: number;
        expiresAt: number;
        expiresInMs?: number;
    }) => void;
    /** Your outgoing challenge was declined by the friend. */
    friend_challenge_declined: (payload: { byUserId: string }) => void;
    /** A challenge you're part of was withdrawn (cancelled / expired /
     *  the other person went offline / either side became busy). */
    friend_challenge_cancelled: (payload: {
        reason: 'cancelled' | 'expired' | 'offline' | 'busy';
    }) => void;
}

export type ChallengeAck =
    | { ok: true; challengeId: string; online?: boolean; notified?: boolean; expiresAt?: number; expiresInMs?: number }
    | { ok: false; error: string };

export interface QueueStatus {
    state: 'searching' | 'expanded_search' | 'finalizing';
    waitedMs: number;
}

export interface MysteryQueueStatus {
    state: 'searching' | 'finalizing';
    waitedMs: number;
    /** When waitedMs crosses this, a bot is spawned. UI uses it for the
     *  "Searching… 12 / 18s" display. */
    botAfterMs: number;
}

export interface MatchFound {
    matchId: string;
    /** Same length as `word`. The word itself is NEVER sent. */
    wordLength: number;
    durationSeconds: number;
    you: PublicUser;
    opponent: PublicUser;
    /** Which slot you are in the match (1 or 2). Affects how rank deltas
     *  are reported back. */
    slot: 1 | 2;
    /** 'classic' or 'mystery'. The client uses this to decide post-game
     *  behaviour — mystery has no "play again" (you'd need a new word). */
    mode: 'classic' | 'mystery';
}

export interface MatchStart {
    matchId: string;
    /** Server clock at start, ms since epoch. */
    startedAt: number;
}

export interface GuessAck {
    ok: boolean;
    error?: string;
    errorCode?: 'WRONG_LENGTH' | 'NOT_IN_WORD_BANK' | 'NON_ALPHABETIC' | 'RATE_LIMITED' | 'GAME_NOT_ACTIVE' | 'NO_GUESSES_LEFT';
}

/** Whose grid is being updated. The opponent's tiles are also sent (we
 *  reveal the colors but never the letters — see redactedGuess). */
export interface GuessBroadcast {
    matchId: string;
    /** 'me' or 'opponent' from the recipient's POV. */
    side: 'me' | 'opponent';
    guessIndex: number;
    /** The actual letters — only sent for 'me'. For the opponent it's null. */
    guess: string | null;
    tiles: Tile[];
    solved: boolean;
}

export interface MatchOver {
    matchId: string;
    /** 'win' | 'loss' | 'tie' from the recipient's POV. */
    result: 'win' | 'loss' | 'tie';
    outcome:
        | 'p1_solved'
        | 'p2_solved'
        | 'p1_more_correct'
        | 'p2_more_correct'
        | 'tie'
        | 'forfeit';
    /** Now that the game's over, both players see the answer. */
    word: string;
    /** Rank delta APPLIED to the recipient. Positive = gained points. */
    rankDelta: number;
    /** Rank before this match, so the client can animate the transition
     *  (and detect a tier promotion/demotion). */
    previousRankPoints: number;
    previousRankTier: RankTier;
    newRankPoints: number;
    newRankTier: RankTier;
    /** XP awarded toward the battle pass for this match. */
    battlePassXpAwarded: number;
    /** Both players' full guess histories revealed (so you can analyze the
     *  opponent's strategy on the post-game screen). */
    yourGuesses: Array<{ guess: string; tiles: Tile[] }>;
    opponentGuesses: Array<{ guess: string; tiles: Tile[] }>;
    /** Optional: an on-theme one-liner about the word, generated by Groq
     *  for the daily word, blank otherwise. */
    wordTheme?: string;
    /** Coins awarded for this match (match-win bonus). */
    coinsAwarded?: number;
    /** Total coins after the match. */
    coinsTotal?: number;
    /** Daily play-streak update applied as a result of this match. Only
     *  populated if this match advanced the streak (first match of a new
     *  UTC day). */
    streakUpdate?: {
        playStreak: number;
        dailyCoins: number;
        milestone?: {
            day: number;
            coins: number;
            hintCredits: number;
        };
        /** The next reward day (absent past the last one). */
        next?: {
            day: number;
            coins: number;
            hintCredits: number;
        };
    };
    /** Actual time spent in the match, seconds. Used by the client for
     *  ad-cadence decisions (long matches → safe to interrupt with an
     *  interstitial; short matches → let the player right back in). */
    matchDurationSec: number;
}

export type HintAck =
    | {
          ok: true;
          /** 0-indexed position in the target word. */
          position: number;
          /** Single uppercase letter at that position. */
          letter: string;
          paidWith: 'free' | 'credit' | 'coins';
          coinsSpent: number;
          coinsRemaining: number;
          hintCreditsRemaining: number;
          /** Always false now. Kept for client-side compat. */
          freeRemaining: boolean;
          /** Total hints the user has ever taken across all matches.
           *  When 0 → next-ever hint is free. */
          lifetimeHintsUsed: number;
      }
    | {
          ok: false;
          error: string;
          errorCode:
              | 'NO_POSITIONS_LEFT'
              | 'NOT_AFFORDABLE'
              | 'PER_MATCH_LIMIT'
              | 'GAME_NOT_ACTIVE'
              | 'NOT_FOUND';
      };
