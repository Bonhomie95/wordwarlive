// Bot opponent for matchmaking fallbacks. Behaves enough like a human that
// matches feel competitive without actually cheating (the bot only sees its
// own tile feedback, never the target word). Uses Groq for guess selection;
// if Groq isn't configured we fall back to a simple heuristic so the game
// still works.
//
// Key design choices:
//  • Bots have a difficulty level driven by the human opponent's rank.
//    Stone/Bronze players face mediocre bots; Diamond+ face sharp ones.
//  • Bots think between guesses (random delay) so the cadence feels
//    human-ish. Tunable via BOT_THINK_MIN/MAX_MS.
//  • Product decision: bots present as REGULAR PLAYERS on the wire —
//    realistic generated usernames, plausible stats, no is_bot flag sent
//    to clients. Early-stage matchmaking leans on bots, and labeling them
//    would make the game feel empty. Bot identity lives server-side only
//    (auth_subject 'bot-…', p1_is_bot/p2_is_bot on matches) and bots are
//    excluded from all leaderboards.

import { groqJSON, isGroqEnabled } from './groq.js';
import { isValidWord, pickRandomWord } from '../game/words.js';
import type { GuessResult } from '../game/engine.js';
import { logger } from '../utils/logger.js';

export type BotDifficulty = 'easy' | 'medium' | 'hard';

// Bot think time. With matches now lasting 6 minutes (360s), a bot that
// guesses every 4–12 seconds would burn through the 6-guess cap in well
// under a minute. We scale to 25–70s so bots use their cap across most of
// the match window, and so 'easy' bots actually feel slower than 'hard' ones.
const BOT_THINK_MIN_MS = 25_000;
const BOT_THINK_MAX_MS = 70_000;

export function difficultyForRank(rankPoints: number): BotDifficulty {
    if (rankPoints < 1300) return 'easy';
    if (rankPoints < 1900) return 'medium';
    return 'hard';
}

export interface RecentResultsSummary {
    /** Consecutive wins ending at "now" (0 if last match was a loss/tie). */
    consecutiveWins: number;
    /** Consecutive losses ending at "now" (0 if last match was a win/tie). */
    consecutiveLosses: number;
    /** Wins out of last 5 matches. */
    recentWins: number;
    /** Total matches considered (≤ 5). */
    recentTotal: number;
}

/**
 * Adaptive bot difficulty.
 *
 * Principle: the player should feel met, not crushed or coddled. Start from
 * rank-based difficulty and shift one level in either direction based on
 * recent form:
 *
 *   - 3+ consecutive wins   → bump UP   (they're hot, give them a fight)
 *   - 2+ consecutive losses → drop DOWN (avoid frustration spirals)
 *   - 4+ wins of last 5     → bump UP   (sustained good form)
 *   - 4+ losses of last 5   → drop DOWN (player needs a confidence win)
 *
 * Correlated streak and recent-form signals move at most ONE level per match.
 */
export function adaptiveDifficulty(
    rankPoints: number,
    summary: RecentResultsSummary
): BotDifficulty {
    const order: BotDifficulty[] = ['easy', 'medium', 'hard'];
    const baseIdx = order.indexOf(difficultyForRank(rankPoints));

    let shift = 0;
    if (summary.consecutiveWins >= 3) shift += 1;
    if (summary.consecutiveLosses >= 2) shift -= 1;
    if (summary.recentTotal >= 5 && summary.recentWins >= 4) shift += 1;
    if (
        summary.recentTotal >= 5 &&
        summary.recentTotal - summary.recentWins >= 4
    ) {
        shift -= 1;
    }

    const finalIdx = Math.max(0, Math.min(order.length - 1, baseIdx + Math.sign(shift)));
    return order[finalIdx]!;
}

/**
 * How long to wait before submitting the next guess. Hard bots think faster.
 */
export function thinkTimeMs(difficulty: BotDifficulty, options: {
    wordLength?: number; guessCount?: number; random?: () => number;
} = {}): number {
    const random = options.random ?? Math.random;
    const span = BOT_THINK_MAX_MS - BOT_THINK_MIN_MS;
    const factor = difficulty === 'easy' ? 1 : difficulty === 'medium' ? 0.75 : 0.5;
    const lengthFactor = 1 + (Math.max(4, Math.min(10, options.wordLength ?? 5)) - 5) * 0.055;
    const familiarity = 1 - Math.min(5, Math.max(0, options.guessCount ?? 0)) * 0.045;
    const pause = random() < 0.12 ? 1.25 : 1;
    return Math.round(Math.max(12_000, Math.min(90_000,
        (BOT_THINK_MIN_MS + random() * span * factor) * lengthFactor * familiarity * pause)));
}

interface BotChoiceArgs {
    /** Length of the target word. */
    wordLength: number;
    /** All guesses the bot has made so far, with tile feedback. */
    history: GuessResult[];
    difficulty: BotDifficulty;
    /** Pool of legal candidate words (already filtered to the right length). */
    candidates: string[];
}

interface GroqGuessResponse {
    guess: string;
    rationale?: string;
}

/**
 * Pick the bot's next guess. Feedback-based fallback if Groq is off.
 */
export async function chooseBotGuess(args: BotChoiceArgs): Promise<string> {
    // First guess: just pick a strong opener.
    if (args.history.length === 0) {
        return pickOpener(args.wordLength, args.candidates);
    }

    if (isGroqEnabled()) {
        try {
            const choice = await groqPickGuess(args);
            if (choice && isValidWord(choice) && choice.length === args.wordLength &&
                !args.history.some((h) => h.guess === choice.toUpperCase()) &&
                filterCandidates([choice], args.history).length > 0) {
                return choice.toUpperCase();
            }
        } catch (err) {
            logger.warn({ err }, 'Bot Groq pick failed; falling back');
        }
    }
    return heuristicPick(args);
}

const OPENERS_BY_LEN: Record<number, string[]> = {
    5: ['CRANE', 'SLATE', 'TRACE', 'AUDIO', 'ROATE'],
    6: ['CRANES', 'CASINO', 'PUBLIC', 'GROUND', 'MARKET'],
    7: ['CRAYONS', 'CABINET', 'OUTSIDE', 'AIRPORT', 'HISTORY'],
    8: ['ABDUCTOR', 'OUTRIDES', 'NOTARIZE', 'EDUCATOR', 'AIRPLANE'],
};

function pickOpener(wordLength: number, candidates: string[]): string {
    const preferred = OPENERS_BY_LEN[wordLength] ?? [];
    const valid = preferred.filter((word) => isValidWord(word) && candidates.includes(word));
    if (valid.length) return valid[Math.floor(Math.random() * valid.length)]!;
    if (candidates.length > 0) {
        return candidates[Math.floor(Math.random() * candidates.length)]!.toUpperCase();
    }
    return pickRandomWord(wordLength).toUpperCase();
}

/**
 * Heuristic fallback. Filters the candidate list against the tile feedback —
 * keeps only words consistent with every prior guess — then returns a random
 * one.
 */
function heuristicPick(args: BotChoiceArgs): string {
    const tried = new Set(args.history.map((h) => h.guess.toUpperCase()));
    const available = args.candidates.filter((word) => !tried.has(word.toUpperCase()));
    const filtered = filterCandidates(available, args.history);
    const pool = filtered.length > 0 ? filtered : available;
    if (pool.length === 0) return pickRandomWord(args.wordLength).toUpperCase();
    if (args.difficulty === 'easy') return pool[Math.floor(Math.random() * pool.length)]!.toUpperCase();
    // Prefer useful letters, using ONLY the remaining candidates and prior feedback.
    // Medium retains more exploratory guesses; hard concentrates on useful candidates.
    const frequency = new Map<string, number>();
    for (const word of pool) for (const letter of new Set(word)) frequency.set(letter, (frequency.get(letter) ?? 0) + 1);
    const scored = pool.map((word) => ({ word, score: [...new Set(word)].reduce((total, letter) => total + frequency.get(letter)!, 0) }))
        .sort((a, b) => b.score - a.score || a.word.localeCompare(b.word));
    const count = Math.max(1, Math.ceil(scored.length * (args.difficulty === 'hard' ? 0.15 : 0.5)));
    return scored[Math.floor(Math.random() * count)]!.word.toUpperCase();
}

/**
 * Returns words in `candidates` that are consistent with the tile feedback
 * we've seen so far. Strict implementation of standard Wordle constraint
 * propagation: each guess constrains target letter positions and per-letter
 * counts.
 */
function filterCandidates(candidates: string[], history: GuessResult[]): string[] {
    return candidates.filter((c) => {
        const word = c.toUpperCase();
        for (const h of history) {
            if (!isConsistent(word, h)) return false;
        }
        return true;
    });
}

function isConsistent(target: string, guess: GuessResult): boolean {
    const len = target.length;
    if (guess.guess.length !== len) return false;

    // For each letter in the guess, its tile tells us something about target.
    // Use position-based + count-based checks the same way scoreGuess does.
    const targetCounts: Record<string, number> = {};
    for (const ch of target) targetCounts[ch] = (targetCounts[ch] ?? 0) + 1;

    // Pass 1: greens must match exactly.
    for (let i = 0; i < len; i++) {
        if (guess.tiles[i] === 'correct' && target[i] !== guess.guess[i]) return false;
    }
    // Account for greens against count budget.
    for (let i = 0; i < len; i++) {
        if (guess.tiles[i] === 'correct') {
            const ch = guess.guess[i]!;
            targetCounts[ch] = (targetCounts[ch] ?? 0) - 1;
            if (targetCounts[ch]! < 0) return false;
        }
    }
    // Pass 2: misplaceds — that letter must NOT be in target[i] but must
    // exist somewhere unconsumed.
    for (let i = 0; i < len; i++) {
        if (guess.tiles[i] === 'misplaced') {
            const ch = guess.guess[i]!;
            if (target[i] === ch) return false;
            if ((targetCounts[ch] ?? 0) <= 0) return false;
            targetCounts[ch]! -= 1;
        }
    }
    // Pass 3: wrongs — the letter must NOT appear in any remaining slot.
    // (Note: with duplicates, "wrong" only means "no more of this letter
    // beyond the greens/yellows already accounted for".)
    for (let i = 0; i < len; i++) {
        if (guess.tiles[i] === 'wrong') {
            const ch = guess.guess[i]!;
            if (target[i] === ch) return false;
            if ((targetCounts[ch] ?? 0) > 0) return false;
        }
    }
    return true;
}

async function groqPickGuess(args: BotChoiceArgs): Promise<string> {
    // Pre-filter so Groq only sees plausible words. This is critical — without
    // it the model often picks something that contradicts the feedback.
    const filtered = filterCandidates(args.candidates, args.history).slice(0, 60);
    if (filtered.length === 0) return heuristicPick(args);

    const personality =
        args.difficulty === 'easy'
            ? 'You are a casual player who sometimes picks suboptimal words.'
            : args.difficulty === 'medium'
            ? 'You play thoughtfully, balancing letter coverage and locking in known letters.'
            : 'You play optimally, treating every guess as a maximum-information move.';

    const system = [
        'You are playing a Wordle-style 1v1 game and need to pick the next guess.',
        personality,
        'Pick exactly one word from the provided candidate list — never invent words.',
        'Respond as JSON: {"guess": "<UPPERCASE>"}.',
    ].join(' ');

    const historyLines = args.history
        .map(
            (h, i) =>
                `${i + 1}. ${h.guess}  -> ${h.tiles
                    .map((t) =>
                        t === 'correct' ? 'GREEN' : t === 'misplaced' ? 'YELLOW' : 'GRAY'
                    )
                    .join(' ')}`
        )
        .join('\n');

    const user = [
        `Word length: ${args.wordLength}`,
        `Your guesses so far:`,
        historyLines || '(none yet)',
        ``,
        `Candidate words:`,
        filtered.join(', '),
    ].join('\n');

    const r = await groqJSON<GroqGuessResponse>({
        system,
        user,
        temperature: args.difficulty === 'easy' ? 0.9 : args.difficulty === 'medium' ? 0.5 : 0.2,
        maxTokens: 60,
    });
    return r.guess?.toUpperCase() ?? '';
}

// ─── Realistic username generation ──────────────────────────────────────────
//
// Bots look like real players from anywhere in the world: first names with
// numbers, first_last, initial + surname, gamer handles (adjective + noun).
// Names follow the real-user rule (letters, digits, _; 3–16 chars) so nothing
// gives a bot away. No single country dominates: keep it that way when adding.

const FIRST_NAMES = [
    'alex','sam','jordan','taylor','morgan','jamie','riley','casey','quinn','avery',
    'james','ben','tom','will','jack','dan','ryan','luke','adam','matt','chris','nick',
    'kate','sara','anna','hannah','grace','lily','rose','jade','ella','mae','zoe','ivy',
    'emma','olivia','mia','noah','liam','ethan','owen','leo','max','finn','ruby','chloe',
    'amy','josh','kyle','tyler','megan','holly','ellie','harry','oscar','george','evie','isla',
    'louis','hugo','lucas','jules','theo','camille','manon','lea','margot','felix','jonas',
    'lukas','paul','emil','lars','sven','nils','erik','astrid','ingrid','sanne','daan',
    'elin','anja','timo','jan','mila','marco','luca','giulia','matteo','chiara','paolo',
    'sofia','enzo','nico','mateo','diego','luna','rafa','elena','pablo','ines','clara',
    'carlos','javi','lucia','camila','santi','pedro','joao','tiago','bruno','gabi','caio',
    'ana','valeria','andres','milan','lena','dmitri','ivan','olya','katya','niko','sasha',
    'dasha','pavel','marek','tomas','kasia','zofia','petra','vera','nina','oleg','igor',
    'yana','nikos','eleni','yannis','emre','deniz','elif','mert','zeynep','burak',
    'omar','layla','farah','rami','nour','ali','zara','karim','samir','reza','leila',
    'nadia','tariq','priya','arjun','rohan','neha','kiran','dev','asha','vikram','riya',
    'aman','ravi','anil','meera','sanjay','aditi','ishaan','kabir','tara','zain',
    'mei','jun','ren','akira','yuki','hana','kenji','sora','hiro','aiko','haruto','sakura',
    'takumi','rin','kaito','minjun','jiwoo','hyun','wei','ming','lin','hao','minh','linh',
    'anh','bao','mai','arif','putri','budi','sari','miguel','jose','carlo','bea','kai',
];

const LAST_FRAGMENTS = [
    'wright','smith','jones','green','gray','reed','stone','park','lake','hill','ford',
    'wood','field','clark','baker','cook','price','hart','cole','knox','brown','miller',
    'wilson','moore','hall','young','king','scott','adams','carter','parker','murphy',
    'kelly','walsh','evans','hughes','vega','cruz','rios','diaz','silva','rey','mont',
    'sol','costa','santos','rocha','lima','alves','reyes','ortiz','ramos','torres',
    'flores','castro','romero','muller','weber','becker','fischer','novak','ivanov',
    'petrov','popov','horvat','rossi','russo','conti','ricci','moreau','laurent','dubois',
    'blanc','martin','jansen','visser','berg','lund','holm','dahl','larsen','nielsen',
    'yilmaz','kaya','demir','sahin','haddad','nasser','saleh','karimi','rahman','khan',
    'patel','singh','sharma','gupta','mehta','iyer','kapoor','chen','tanaka','sato',
    'suzuki','mori','kato','yamada','kim','lee','choi','kang','wang','zhang','liu','zhao',
    'wong','tan','lim','nguyen','tran','pham','garcia','lopez','bautista',
];

const ADJECTIVES = [
    'quiet','quick','calm','brave','fast','sharp','wild','lucky','silver','golden',
    'silent','swift','lone','cosmic','iron','glass','jade','onyx','ruby','steel',
    'late','early','rough','smooth','clever','bright','frosty','spry','keen','amber',
    'azure','bold','crimson','electric','fierce','gentle','hidden','icy','lunar','mellow',
    'misty','neon','noble','polar','rapid','rogue','royal','rusty','sleepy','solar',
    'sonic','stormy','sunny','turbo','velvet','violet','wise','zen','arctic','atomic',
    'cobalt','coral','hyper','indigo','jolly','mighty','nimble','prime','retro','scarlet',
    'snowy','stellar','tidal','vivid','witty','epic','chill','cyber','mystic','lucid',
];

const NOUNS = [
    'fox','wolf','hawk','crow','owl','tiger','bear','lynx','seal','otter',
    'sky','sun','moon','star','river','flame','frost','tide','dusk','dawn',
    'leaf','reed','pine','oak','peak','crest','ember','spark','wave','shore',
    'falcon','raven','panda','koala','gecko','viper','cobra','shark','orca','whale',
    'puma','bison','moose','heron','wren','finch','comet','nova','orbit','pixel',
    'rocket','quasar','nebula','atlas','echo','ghost','storm','thunder','blaze','cedar',
    'maple','willow','canyon','glacier','meadow','harbor','summit','delta','cipher','rune',
    'knight','rook','ace','ninja','pilot','ranger','scout','sage','wizard','bard',
    'quill','glyph','verse','rhyme','riddle','vowel','lotus','aurora','phoenix','dragon',
];

function randInt(lo: number, hi: number): number {
    return Math.floor(lo + Math.random() * (hi - lo + 1));
}

/**
 * Generates a single random realistic-looking username. Caller is responsible
 * for handling collisions (see createBotUser below).
 */
export function generateBotUsername(rand: () => number = Math.random): string {
    const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)]!;
    const randInt = (lo: number, hi: number): number => Math.floor(lo + rand() * (hi - lo + 1));
    const letter = (): string => String.fromCharCode(97 + randInt(0, 25));
    const patterns: Array<() => string> = [
        () => `${pick(FIRST_NAMES)}${randInt(2, 999)}`, // mei283
        () => `${pick(FIRST_NAMES)}_${pick(LAST_FRAGMENTS)}`, // lucas_rossi
        () => `${pick(FIRST_NAMES)}_${letter()}`, // emre_k
        () => `${letter()}${pick(LAST_FRAGMENTS)}`, // jkim
        () => `${letter()}${pick(LAST_FRAGMENTS)}${randInt(0, 99)}`, // mchen04
        () => `${pick(ADJECTIVES)}${pick(NOUNS)}`, // silentfox
        () => `${pick(ADJECTIVES)}${pick(NOUNS)}${randInt(2, 99)}`, // neonraven42
        () => `${pick(ADJECTIVES)}_${pick(NOUNS)}`, // swift_falcon
        () => `${pick(NOUNS)}${randInt(2, 999)}`, // glyph77
        () => `${pick(FIRST_NAMES)}${randInt(1990, 2009)}`, // sofia2002
        () => `${pick(FIRST_NAMES)}${pick(LAST_FRAGMENTS)}`, // benlarsen
        () => `x_${pick(FIRST_NAMES)}`, // x_yuki
    ];
    const name = pick(patterns)().slice(0, 16);
    return name;
}

/**
 * Plausible win/loss stats for a player at the given rank. Used so a bot's
 * profile doesn't show `0-0` when a curious human taps their name.
 *  • Higher rank → more total games (you don't reach Diamond on 5 matches).
 *  • Win rate hovers around 50 % with some variance (the matchmaking
 *    equilibrium for any active competitive player).
 */
export function plausibleStatsForRank(rankPoints: number): {
    wins: number;
    losses: number;
    bestStreak: number;
} {
    // Roughly 30 games at Stone, 200 at Diamond, 350+ at Legend.
    const base = Math.max(20, Math.floor((rankPoints - 800) / 5));
    const totalGames = base + randInt(-10, 30);
    const winRate = 0.45 + Math.random() * 0.18; // 45–63 %
    const wins = Math.max(0, Math.floor(totalGames * winRate));
    const losses = Math.max(0, totalGames - wins);
    // Streaks scale modestly with games played.
    const bestStreak = Math.min(30, randInt(2, Math.max(3, Math.floor(totalGames / 18))));
    return { wins, losses, bestStreak };
}

/**
 * Create a bot user with a random realistic username and plausible stats.
 * Retries on rare username collisions; falls back to a higher-entropy name
 * if multiple attempts collide.
 */
export async function createBotUser(rankPoints: number): Promise<{ id: string; username: string }> {
    const { createUser } = await import('../services/userService.js');
    const { col } = await import('../db/mongo.js');
    const { tierFromPoints } = await import('../game/ranks.js');
    const { randomUUID } = await import('node:crypto');

    const subject = `bot-${randomUUID()}`;
    const stats = plausibleStatsForRank(rankPoints);
    // ±50-pt jitter so two bots facing the same human don't land on identical
    // points, which would look suspicious.
    const points = Math.max(0, rankPoints + randInt(-50, 50));
    const tier = tierFromPoints(points);

    let bot: { id: string; username: string } | null = null;
    for (let attempt = 0; attempt < 6; attempt++) {
        const username =
            attempt < 5
                ? generateBotUsername()
                : // After 5 collisions just bolt on a UUID slice — almost
                  // never happens, but keeps the system robust.
                  `${generateBotUsername().slice(0, 10)}_${randomUUID().slice(0, 4)}`;
        try {
            bot = await createUser({
                username,
                provider: 'anonymous',
                subject,
            });
            break;
        } catch (err) {
            const code = (err as { code?: number }).code;
            // 11000 = duplicate key. Anything else is a real error.
            if (code !== 11000) throw err;
        }
    }
    if (!bot) throw new Error('Could not allocate a bot username after retries');

    // Backfill rank + stats so the bot looks like an active player.
    await col('users').updateOne(
        { id: bot.id },
        {
            $set: {
                rank_points: points,
                rank_tier: tier,
                wins: stats.wins,
                losses: stats.losses,
                best_streak: stats.bestStreak,
                updated_at: new Date(),
            },
        }
    );

    return bot;
}
