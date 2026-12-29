// MIRROR OF server/src/types/index.ts. When the wire protocol changes,
// update both files.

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

export interface MeResponse {
    id: string;
    username: string;
    provider: AuthProvider;
    rankPoints: number;
    rankTier: RankTier;
    wins: number;
    losses: number;
    winStreak: number;
    bestStreak: number;
    equipped: {
        boardTheme: string | null;
        victoryAnim: string | null;
        avatar: string | null;
        nameplate: string | null;
        profileBorder: string | null;
    };
    /** Per-cosmetic render_data for everything currently equipped. Keyed
     *  by cosmetic id. Lets the client apply tile colors / animation type
     *  without a separate fetch. Map is empty if nothing equipped. */
    equippedRenderData: Record<string, Record<string, unknown>>;
    battlePass: {
        xp: number;
        premium: boolean;
        season: number;
    };
    ads: {
        removed: boolean;
        /** ISO timestamp of the last daily-bonus claim, or null. */
        lastDailyAdAt: string | null;
        /** XP-boost ads watched today (resets at UTC midnight). */
        xpBoostAdsToday: number;
        xpBoostDailyLimit: number;
        /** "Watch an ad for coins" uses today (resets at UTC midnight). */
        coinAdsToday: number;
        coinAdsDailyLimit: number;
    };
    boosts: {
        streakShields: number;
        streakShieldMax: number;
        /** ISO time until which match XP is doubled, or null. */
        xpBoostUntil: string | null;
    };
    bundles: { starterOwned: boolean };
    /** Coins the next rename costs (0 = free). */
    usernameChangeCost: number;
    powerups: {
        reveal: number;
        scramble: number;
        lock: number;
    };
    coins: number;
    hintCredits: number;
    /** How many hints the user has ever taken across all matches.
     *  When 0, the next hint is free. */
    lifetimeHintsUsed: number;
    streak: {
        playStreak: number;
        playStreakBest: number;
        /** YYYY-MM-DD UTC, or null if no completed match yet. */
        lastPlayDate: string | null;
        /** Every streak reward day (the server's table). */
        milestones?: StreakMilestone[];
        /** The next reward day, null past the last one. */
        nextMilestone?: StreakMilestone | null;
        /** Extra coins the Daily Bonus video pays for this streak right now. */
        videoBonus?: number;
    };
    /** Today (YYYY-MM-DD UTC) once today's Daily Challenge is solved, else null. */
    dailySolvedOn?: string | null;
    /** The ranked season, null between seasons (absent before 2026-12-22 servers). */
    season?: RankSeasonInfo | null;
}

export interface RankSeasonInfo {
    id: number;
    /** "Season 2". */
    name: string;
    startsAt: string;
    endsAt: string;
    /** Show the one-time notice: the season started after the player joined. */
    announce: boolean;
    /** What this season's start took off the player, null when nothing. */
    drop: { from: number; to: number } | null;
    /** The next season's start: ranks above `floor` RP lose up to `points` RP. */
    nextDrop: { points: number; floor: number };
}

export interface StreakMilestone {
    day: number;
    coins: number;
    hintCredits: number;
}

export interface CoinPack {
    id: string;
    name: string;
    description: string;
    coins: number;
    priceUsd: number;
    productId: string;
    featured?: boolean;
    bonusPct?: number;
}

export interface StarterBundle {
    id: string;
    name: string;
    description: string;
    coins: number;
    cosmeticIds: readonly string[];
    priceUsd: number;
    productId: string;
}

export interface CoinPacksResponse {
    packs: CoinPack[];
    hintCost: number;
    starterBundle: StarterBundle;
}

export type LeaderboardPeriod = 'daily' | 'weekly' | 'monthly' | 'all_time';

export type ChallengeMode = 'classic' | 'mystery';

export type ChallengeAck =
    | { ok: true; challengeId: string; online?: boolean; notified?: boolean; expiresAt?: number; expiresInMs?: number }
    | { ok: false; error: string };

/** A player's place on one board (null in PlayerRecords = not on it). */
export interface PeriodRecord {
    rank: number;
    wins: number;
    losses: number;
}

export interface PlayerRecords {
    mode: 'classic' | 'mystery' | 'overall';
    records: Record<LeaderboardPeriod, PeriodRecord | null>;
}

export interface LeaderboardEntry {
    userId: string;
    username: string;
    rankTier: RankTier;
    wins: number;
    losses: number;
    rankPoints: number;
    rankInLeaderboard: number;
    avatarId: string | null;
    profileBorderId: string | null;
}

export interface LeaderboardResponse {
    period: LeaderboardPeriod;
    bucket: string;
    entries: LeaderboardEntry[];
    you: LeaderboardEntry | null;
    /** Coins the top 100 win when the board closes (empty for all-time). */
    prizes?: LeaderboardPrize[];
    endsAt?: string | null;
}

export interface LeaderboardPrize {
    from: number;
    to: number;
    coins: number;
}

/** A leaderboard prize the player hasn't seen yet. */
export interface LeaderboardReward {
    id: string;
    board: 'daily' | 'weekly' | 'monthly' | 'daily_challenge';
    rank: number;
    coins: number;
    /** e.g. "the daily leaderboard for Nov 18". */
    label: string;
    createdAt: string;
}

export interface StreakResponse {
    playStreak: number;
    playStreakBest: number;
    lastPlayDate: string | null;
    milestones: { day: number; coins: number; hintCredits: number }[];
    nextMilestone: { day: number; coins: number; hintCredits: number } | null;
}

export interface Cosmetic {
    id: string;
    category: CosmeticCategory;
    name: string;
    description: string | null;
    priceCents: number;
    /** Coin price, or 0 when cash-only. */
    priceCoins: number;
    rarity: 'common' | 'rare' | 'epic' | 'legendary';
    renderData: Record<string, unknown>;
    availableInShop: boolean;
    owned: boolean;
}

export interface BattlePassRewardView {
    tier: number;
    track: 'free' | 'premium';
    cosmeticId: string | null;
    cosmeticName: string | null;
    cosmeticCategory: string | null;
    unlocked: boolean;
    claimed: boolean;
}

export interface BattlePassResponse {
    active: boolean;
    season?: {
        seasonNumber: number;
        name: string;
        startsAt: string;
        endsAt: string;
        xpPerTier: number;
        maxTier: number;
    };
    you?: {
        xp: number;
        currentTier: number;
        premium: boolean;
    };
    rewards?: BattlePassRewardView[];
}

export interface RecentMatch {
    id: string;
    word: string;
    outcome: string;
    isWin: boolean;
    rankDelta: number;
    opponentUsername: string;
    durationSeconds: number;
    endedAt: string;
}

// ─── Socket protocol ────────────────────────────────────────────────────────

export interface ClientToServerEvents {
    /** Answered at once; times the connection for the slow-network notice. */
    net_ping: (ack: () => void) => void;
    queue_join: () => void;
    queue_leave: () => void;
    guess_submit: (
        payload: { guess: string },
        ack: (resp: GuessAck) => void
    ) => void;
    powerup_use: (
        payload: { kind: PowerUp; targetGuessIndex?: number; current?: string },
        ack: (resp: { ok: boolean; error?: string }) => void
    ) => void;
    hint_request: (
        /** `current`: the row being typed (space = empty cell); hints skip
         *  cells that already hold the right letter. */
        payload: { current?: string },
        ack: (resp: HintAck) => void
    ) => void;
    match_resume: (
        payload: Record<string, never>,
        ack: (resp: { ok: boolean; reason?: string }) => void
    ) => void;
    match_quit: (
        payload: Record<string, never>,
        ack: (resp: { ok: boolean; reason?: string }) => void
    ) => void;
    emoji_send: (payload: { emoji: string }) => void;
    mystery_queue: (
        payload: Record<string, never>,
        ack: (resp: { ok: boolean; error?: string }) => void
    ) => void;
    mystery_leave: (payload: Record<string, never>) => void;
    private_join: (
        payload: { code: string },
        ack: (resp: { ok: boolean; error?: string }) => void
    ) => void;
    friend_challenge: (
        payload: { friendId: string },
        ack: (resp: ChallengeAck) => void
    ) => void;
    friend_challenge_respond: (
        payload: { challengeId: string; accept: boolean; word?: string },
        ack: (resp: { ok: boolean; error?: string }) => void
    ) => void;
    /** Challenge anyone (friend or leaderboard), Classic or Mystery. */
    challenge_send: (
        payload: { targetId: string; mode: ChallengeMode; word?: string },
        ack: (resp: ChallengeAck) => void
    ) => void;
    friend_challenge_cancel: (payload: Record<string, never>) => void;
}

export interface ServerToClientEvents {
    session_revoked: (payload: { suspended: boolean }) => void;
    queue_status: (payload: QueueStatus) => void;
    mystery_queue_status: (payload: MysteryQueueStatus) => void;
    match_found: (payload: MatchFound) => void;
    match_start: (payload: MatchStart) => void;
    guess_result: (payload: GuessBroadcast) => void;
    /** The rival scrambled this board. Servers before 1.0.10 sent no payload. */
    opponent_scramble: (payload?: { durationMs?: number }) => void;
    powerup_reveal_letter: (payload: { position: number; letter: string }) => void;
    powerup_locked: (payload: { durationMs: number }) => void;
    opponent_emoji: (payload: { emoji: string }) => void;
    match_tick: (payload: { msRemaining: number }) => void;
    /** The opponent's connection: 'weak' when they've been quiet a while or
     *  dropped (forfeitInMs: when the match goes to you if they stay away and
     *  you're fine), 'ok' when they're back. Never sent in bot matches. */
    opponent_connection: (payload: { state: 'ok' | 'weak'; forfeitInMs?: number }) => void;
    match_over: (payload: MatchOver) => void;
    error: (payload: { message: string; code?: string }) => void;
    /** The server is draining for a restart/deploy. */
    server_restarting: (payload: { graceMs: number }) => void;
    friend_challenge_incoming: (payload: {
        challengeId: string;
        fromUserId: string;
        fromUsername: string;
        mode?: 'classic';
        expiresAt?: number;
        expiresInMs?: number;
    }) => void;
    mystery_challenge_incoming: (payload: {
        challengeId: string;
        fromUserId: string;
        fromUsername: string;
        wordLength: number;
        expiresAt: number;
        expiresInMs?: number;
    }) => void;
    friend_challenge_declined: (payload: { byUserId: string }) => void;
    friend_challenge_cancelled: (payload: {
        reason: 'cancelled' | 'expired' | 'offline' | 'busy';
    }) => void;
}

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
    wordLength: number;
    durationSeconds: number;
    you: PublicUser;
    opponent: PublicUser;
    slot: 1 | 2;
    /** 'classic' or 'mystery'. Mystery has no post-game "play again". */
    mode: 'classic' | 'mystery';
}

export interface MatchStart {
    matchId: string;
    startedAt: number;
}

export interface GuessAck {
    ok: boolean;
    error?: string;
    errorCode?:
        | 'WRONG_LENGTH'
        | 'NOT_IN_WORD_BANK'
        | 'NON_ALPHABETIC'
        | 'RATE_LIMITED'
        | 'GAME_NOT_ACTIVE'
        | 'NO_GUESSES_LEFT';
}

export interface GuessBroadcast {
    matchId: string;
    side: 'me' | 'opponent';
    guessIndex: number;
    guess: string | null;
    tiles: Tile[];
    solved: boolean;
}

export interface MatchOver {
    matchId: string;
    result: 'win' | 'loss' | 'tie';
    outcome:
        | 'p1_solved'
        | 'p2_solved'
        | 'p1_more_correct'
        | 'p2_more_correct'
        | 'tie'
        | 'forfeit';
    word: string;
    rankDelta: number;
    /** Rank before the match (older servers may omit these). */
    previousRankPoints?: number;
    previousRankTier?: RankTier;
    newRankPoints: number;
    newRankTier: RankTier;
    battlePassXpAwarded: number;
    yourGuesses: { guess: string; tiles: Tile[] }[];
    opponentGuesses: { guess: string; tiles: Tile[] }[];
    wordTheme?: string;
    coinsAwarded?: number;
    coinsTotal?: number;
    streakUpdate?: {
        playStreak: number;
        dailyCoins: number;
        milestone?: StreakMilestone;
        /** The next reward day (absent past the last one). */
        next?: StreakMilestone;
    };
    /** Actual time spent in the match, seconds. */
    matchDurationSec?: number;
}

export type HintAck =
    | {
          ok: true;
          position: number;
          letter: string;
          paidWith: 'free' | 'credit' | 'coins';
          coinsSpent: number;
          coinsRemaining: number;
          hintCreditsRemaining: number;
          freeRemaining: boolean;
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
