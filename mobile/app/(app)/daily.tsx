// Daily challenge screen. One word per UTC day, same for every player.
// Async — no opponent, no timer beyond your own duration. Guess until
// solved or until you give up.
//
// UI:
//   - First, closed days' prizes to claim (top 100 by rank) and near misses
//   - The current attempt (whatever guesses you've made so far)
//   - A keyboard to type
//   - When solved: see your stats + the leaderboard

import { useCallback, useEffect, useState } from 'react';
import {
    ScrollView,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import { Pressable } from '../../src/components/ui/Pressable';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
    dailyApi,
    rewardsApi,
    type DailyAttempt,
    type DailyChallengeMeta,
    type DailyHintState,
} from '../../src/api/resources';
import { ApiError } from '../../src/api/client';
import { useAuthStore } from '../../src/store/authStore';
import { Grid } from '../../src/components/game/Grid';
import { HintButton } from '../../src/components/game/HintButton';
import { PrizeStrip } from '../../src/components/ui/PrizeStrip';
import { RewardCelebration, rewardLine } from '../../src/components/ui/RewardCelebration';
import { appAlert } from '../../src/components/ui/AppAlert';
import type { LeaderboardPrize, LeaderboardReward } from '../../src/types/index';
import { Keyboard, deriveLetterStates } from '../../src/components/game/Keyboard';
import { buildDailyShareMessage, shareText } from '../../src/share/shareResult';
import { makeThemedStyles, colors, useThemeStore } from '../../src/theme/colors';
import { typography, radius, spacing } from '../../src/theme/typography';
import { contentColumn } from '../../src/theme/layout';
import { Podium } from '../../src/components/ui/Podium';
import { PopIn } from '../../src/components/ui/PopIn';
import { notify, NotificationType } from '../../src/lib/haptics';
import { playSound } from '../../src/lib/sound';
import { WordMeaning } from '../../src/components/ui/WordMeaning';

type Cell = string | null;

const HINT_COIN_COST = 50;

/** Human messages for the /daily/hint error codes. */
const HINT_ERRORS: Record<string, string> = {
    PER_MATCH_LIMIT: "You've used all of today's hints.",
    NOT_AFFORDABLE: `Not enough coins (hints cost ${HINT_COIN_COST}).`,
    ALREADY_SOLVED: "You've already solved today's challenge.",
    NO_POSITIONS_LEFT: 'Every remaining letter is already revealed.',
};

export default function DailyChallengeScreen() {
    const router = useRouter();
    const user = useAuthStore((s) => s.user);
    const refreshMe = useAuthStore((s) => s.refreshMe);
    const [meta, setMeta] = useState<DailyChallengeMeta | null>(null);
    const [attempt, setAttempt] = useState<DailyAttempt | null>(null);
    const [hintState, setHintState] = useState<DailyHintState | null>(null);
    const [hintBusy, setHintBusy] = useState(false);
    const [hintNotice, setHintNotice] = useState<string | null>(null);
    const [board, setBoard] = useState<Cell[]>([]);
    const [cursor, setCursor] = useState(0);
    const [submitting, setSubmitting] = useState(false);
    const [lastError, setLastError] = useState<string | null>(null);
    const [myRank, setMyRank] = useState<{ rank: number; guessCount: number; durationMs: number } | null>(null);
    const [solverTotal, setSolverTotal] = useState(0);
    const [showMine, setShowMine] = useState(false);
    const [boardTick, setBoardTick] = useState(0);
    const [leaderboard, setLeaderboard] = useState<
        { userId: string; username: string; guessCount: number; durationMs: number }[]
    >([]);
    const [prizes, setPrizes] = useState<{ list: LeaderboardPrize[]; endsAt?: string }>({ list: [] });
    // Closed days' results: prizes (coins > 0) to claim, and misses shown once.
    const [results, setResults] = useState<LeaderboardReward[]>([]);

    const loadToday = useCallback(async () => {
        try {
            const r = await dailyApi.today();
            setMeta(r.challenge);
            setAttempt(r.attempt);
            // Hints survive app restarts — the server replays revealed
            // positions (may be absent on older servers).
            setHintState(r.hints ?? null);
            // Initialize empty input row of the right length.
            setBoard(new Array(r.challenge.wordLength).fill(null));
            setCursor(0);
        } catch (err) {
             
            console.warn('daily today failed', err);
        }
    }, []);

    // Prizes come first and are claimed before play. today() starts today's
    // clock, so it waits until they're claimed; claiming never costs solve time.
    const load = useCallback(async () => {
        const { rewards } = await dailyApi.results().catch(() => ({ rewards: [] as LeaderboardReward[] }));
        setResults(rewards);
        const misses = rewards.filter((x) => !x.coins);
        if (misses.length) rewardsApi.markSeen(misses.map((x) => x.id)).catch(() => {});
        if (misses.length === rewards.length) await loadToday(); // nothing to claim
    }, [loadToday]);

    function closePrizes() {
        setResults((rs) => rs.filter((x) => !x.coins));
        loadToday();
    }

    async function claimPrizes(): Promise<boolean> {
        try {
            const { rewards } = await dailyApi.claim();
            refreshMe().catch(() => {}); // coin balance
            if (rewards.length) {
                // Count up what the server paid (another device may have claimed some).
                setResults((rs) => [...rewards, ...rs.filter((x) => !x.coins)]);
                return true;
            }
        } catch {
            appAlert('Could not claim', 'Your prize is kept for you. Try again later.');
        }
        closePrizes(); // nothing left to claim, or the claim failed: play on
        return false;
    }

    useFocusEffect(
        useCallback(() => {
            load();
            setBoardTick((t) => t + 1); // re-fetch the board on every visit
        }, [load])
    );

    useEffect(() => {
        // Fetch the board on every visit and on solve (the prizes show
        // before solving too).
        dailyApi
            .leaderboard()
            .then((r) => {
                setLeaderboard(r.entries);
                setMyRank(r.me);
                setSolverTotal(r.total);
                setPrizes({ list: r.prizes ?? [], endsAt: r.endsAt });
            })
            .catch(() => {});
    }, [attempt?.solved, boardTick]);

    function appendLetter(letter: string) {
        if (!meta || attempt?.solved) return;
        if (cursor >= meta.wordLength) return;
        const next = [...board];
        next[cursor] = letter;
        setBoard(next);
        // Advance to next null cell.
        let nextCursor = cursor + 1;
        while (nextCursor < meta.wordLength && next[nextCursor] !== null) {
            nextCursor += 1;
        }
        setCursor(nextCursor);
    }

    function backspace() {
        if (!meta) return;
        let pos = cursor;
        if (pos >= meta.wordLength) pos = meta.wordLength - 1;
        const next = [...board];
        if (next[pos] !== null) {
            next[pos] = null;
            setBoard(next);
            setCursor(pos);
        } else if (pos > 0) {
            next[pos - 1] = null;
            setBoard(next);
            setCursor(pos - 1);
        }
    }

    async function submitGuess() {
        if (!meta || attempt?.solved) return;
        if (board.some((c) => c === null)) {
            setLastError(`Need ${meta.wordLength} letters`);
            return;
        }
        const guess = board.join('');
        setSubmitting(true);
        setLastError(null);
        try {
            const r = await dailyApi.guess(guess);
            if (!r.ok) {
                setLastError(r.error ?? 'Rejected');
                return;
            }
            // Append the guess locally so the grid shows it immediately.
            setAttempt((prev) => ({
                guesses: [
                    ...(prev?.guesses ?? []),
                    { guess, tiles: r.tiles },
                ],
                solved: r.solved,
                guessCount: r.guessCount,
                durationMs: r.durationMs ?? prev?.durationMs ?? 0, // the server's clock; older servers send none
                startedAt: prev?.startedAt ?? Date.now(),
            }));
            if (r.solved) {
                notify(NotificationType.Success);
                playSound('win');
                refreshMe().catch(() => {}); // solved: today's reminders stop
            }
            // Reset input row.
            setBoard(new Array(meta.wordLength).fill(null));
            setCursor(0);
        } catch (err) {
            setLastError(err instanceof Error ? err.message : 'Network error');
        } finally {
            setSubmitting(false);
        }
    }

    async function requestHint() {
        if (hintBusy || attempt?.solved) return;
        setHintBusy(true);
        setLastError(null);
        try {
            const r = await dailyApi.hint(board.map((c) => c ?? ' ').join(''));
            setHintState((prev) => ({
                hintsUsed: (prev?.hintsUsed ?? 0) + 1,
                hintCap: prev?.hintCap ?? 1,
                hints: [
                    ...(prev?.hints ?? []),
                    { position: r.position, letter: r.letter },
                ],
            }));
            setHintNotice(
                r.paidWith === 'free'
                    ? `Position ${r.position + 1} is "${r.letter}" (free)`
                    : r.paidWith === 'credit'
                    ? `Position ${r.position + 1} is "${r.letter}" (1 credit used)`
                    : `Position ${r.position + 1} is "${r.letter}" (-${r.coinsSpent} coins)`
            );
            // Coins / credits changed — sync the profile.
            refreshMe().catch(() => {});
        } catch (err) {
            const code =
                err instanceof ApiError ? String(err.message) : '';
            setLastError(
                HINT_ERRORS[code] ??
                    (err instanceof Error ? err.message : 'Hint failed')
            );
        } finally {
            setHintBusy(false);
        }
    }

    const toClaim = results.filter((x) => x.coins > 0);
    const claimModal = toClaim.length ? (
        <RewardCelebration rewards={toClaim} onClaim={claimPrizes} onDone={closePrizes} />
    ) : null;

    if (!meta) {
        return (
            <SafeAreaView style={styles.safe} edges={['top']}>
                {claimModal ?? (
                    <Text style={styles.loading} allowFontScaling={false}>
                        Loading today&apos;s puzzle…
                    </Text>
                )}
            </SafeAreaView>
        );
    }

    const guesses = attempt?.guesses ?? [];
    const letterStates = deriveLetterStates(
        guesses.map((g) => ({ guess: g.guess, tiles: g.tiles }))
    );

    // Revealed hint letters, keyed by position, for the grid's input row.
    const hintsRevealed: Record<number, string> = {};
    for (const h of hintState?.hints ?? []) {
        hintsRevealed[h.position] = h.letter;
    }

    const coinBalance = user && 'coins' in user ? user.coins : 0;
    const hintCredits = user && 'hintCredits' in user ? user.hintCredits : 0;
    const lifetimeHintsUsed =
        user && 'lifetimeHintsUsed' in user ? user.lifetimeHintsUsed : 0;
    const hintsUsed = hintState?.hintsUsed ?? 0;
    // 1 hint for 4-5 letter words, 2 for 6+ — server-enforced.
    const hintsCap = hintState?.hintCap ?? (meta.wordLength >= 6 ? 2 : 1);

    return (
        <SafeAreaView style={styles.safe} edges={['top']}>
            {claimModal}
            <ScrollView contentContainerStyle={styles.scroll}>
                <View style={styles.header}>
                    <Pressable
                        onPress={() => router.back()}
                        hitSlop={12}
                        style={styles.backBtn}
                        accessibilityRole="button"
                        accessibilityLabel="Go back"
                    >
                        <Ionicons name="chevron-back" size={24} color={colors.text} />
                    </Pressable>
                    <View>
                        <Text style={styles.title} allowFontScaling={false}>
                            Daily Challenge
                        </Text>
                        <Text style={styles.subtitle} allowFontScaling={false}>
                            {meta.wordLength}-letter word · resets midnight UTC
                        </Text>
                    </View>
                </View>

                {results.filter((x) => !x.coins).map((x) => (
                    <Text key={x.id} style={styles.result} allowFontScaling={false}>
                        {rewardLine(x)}
                    </Text>
                ))}

                {!attempt?.solved ? (
                    <PrizeStrip prizes={prizes.list} endsAt={prizes.endsAt} compact who="solvers" />
                ) : null}

                <Grid
                    wordLength={meta.wordLength}
                    guesses={guesses.map((g) => ({
                        guess: g.guess,
                        tiles: g.tiles,
                    }))}
                    inputCells={board}
                    inputCursor={cursor}
                    onTilePress={(pos) => setCursor(pos)}
                    hintsRevealed={hintsRevealed}
                    maxRows={attempt?.solved ? guesses.length : Math.max(6, guesses.length + 1)}
                />

                {!attempt?.solved ? (
                    <View style={styles.hintRow}>
                        <HintButton
                            freeAvailable={lifetimeHintsUsed === 0}
                            hintCredits={hintCredits}
                            coins={coinBalance}
                            hintCost={HINT_COIN_COST}
                            hintsUsed={hintsUsed}
                            hintsCap={hintsCap}
                            onPress={requestHint}
                            busy={hintBusy}
                            hidden={hintsUsed >= hintsCap}
                        />
                    </View>
                ) : null}

                {hintNotice ? (
                    <Text style={styles.hintNotice} allowFontScaling={false}>
                        {hintNotice}
                    </Text>
                ) : null}

                {lastError ? (
                    <Text style={styles.error} allowFontScaling={false}>
                        {lastError}
                    </Text>
                ) : null}

                {attempt?.solved ? (
                    <View style={styles.solvedCard}>
                        <PopIn delayMs={450} style={styles.solvedHero}>
                        <Ionicons
                            name="checkmark-circle"
                            size={28}
                            color={colors.primary}
                        />
                        <Text style={styles.solvedTitle} allowFontScaling={false}>
                            Solved!
                        </Text>
                        <Text style={styles.solvedStats} allowFontScaling={false}>
                            {attempt.guessCount} guess
                            {attempt.guessCount === 1 ? '' : 'es'} ·{' '}
                            {Math.round((attempt.durationMs ?? 0) / 1000)}s
                        </Text>
                        <WordMeaning word={guesses[guesses.length - 1]?.guess ?? ''} />
                        <Text style={styles.solvedStats} allowFontScaling={false}>
                            The top 100 win coins at 00:00 UTC. Claim yours here.
                        </Text>
                        </PopIn>

                        <Pressable
                            style={styles.shareBtn}
                            accessibilityRole="button"
                            accessibilityLabel="Share result"
                            onPress={() => {
                                if (!meta) return;
                                shareText(
                                    buildDailyShareMessage({
                                        date: meta.challengeDate,
                                        guesses: attempt.guesses,
                                        solved: attempt.solved,
                                        durationMs: attempt.durationMs,
                                        highContrast:
                                            useThemeStore.getState().colorBlind,
                                    }),
                                    'daily_challenge'
                                );
                            }}
                        >
                            <Ionicons
                                name="share-social"
                                size={16}
                                color={colors.primary}
                            />
                            <Text
                                style={styles.shareBtnText}
                                allowFontScaling={false}
                            >
                                Share
                            </Text>
                        </Pressable>

                        {leaderboard.length > 0 ? (
                            <View style={styles.lbWrap}>
                                <Text
                                    style={styles.lbHeader}
                                    allowFontScaling={false}
                                >
                                    Today&apos;s top solvers · {solverTotal}
                                </Text>
                                <PrizeStrip prizes={prizes.list} endsAt={prizes.endsAt} yourRank={myRank?.rank} />
                                <Podium
                                    top3={leaderboard.slice(0, 3).map((e) => ({
                                        userId: e.userId,
                                        username: e.username,
                                        score: `${e.guessCount}G · ${Math.round(e.durationMs / 1000)}S`,
                                    }))}
                                    meId={user?.id ?? null}
                                />
                                {leaderboard.slice(3, 10).map((e, i) => ({ e, idx: i + 3 })).map(({ e, idx }) => (
                                    <View
                                        key={e.userId}
                                        style={[styles.lbRow, e.userId === user?.id ? styles.lbRowMe : null]}
                                    >
                                        <Text
                                            style={styles.lbRank}
                                            allowFontScaling={false}
                                        >
                                            {idx + 1}
                                        </Text>
                                        <Text
                                            style={styles.lbName}
                                            allowFontScaling={false}
                                            numberOfLines={1}
                                        >
                                            {e.username}
                                        </Text>
                                        <Text
                                            style={styles.lbScore}
                                            allowFontScaling={false}
                                        >
                                            {e.guessCount}g · {Math.round(e.durationMs / 1000)}s
                                        </Text>
                                    </View>
                                ))}
                                {myRank && myRank.rank > 10 ? (
                                    showMine ? (
                                        <View style={[styles.lbRow, styles.lbRowMe]}>
                                            <Text style={styles.lbRank} allowFontScaling={false}>
                                                {myRank.rank}
                                            </Text>
                                            <Text style={styles.lbName} allowFontScaling={false} numberOfLines={1}>
                                                You
                                            </Text>
                                            <Text style={styles.lbScore} allowFontScaling={false}>
                                                {myRank.guessCount}g · {Math.round(myRank.durationMs / 1000)}s
                                            </Text>
                                        </View>
                                    ) : (
                                        <Pressable
                                            onPress={() => setShowMine(true)}
                                            accessibilityRole="button"
                                            accessibilityLabel="Show my position"
                                            style={styles.myPosBtn}
                                        >
                                            <Text style={styles.myPosText} allowFontScaling={false}>
                                                Show my position
                                            </Text>
                                        </Pressable>
                                    )
                                ) : null}
                            </View>
                        ) : null}
                    </View>
                ) : null}
            </ScrollView>

            {!attempt?.solved ? (
                <View style={styles.keyboardWrap}>
                    <Keyboard
                        onLetter={appendLetter}
                        onBackspace={backspace}
                        onEnter={submitGuess}
                        letterStates={letterStates}
                        disabled={submitting}
                    />
                </View>
            ) : null}
        </SafeAreaView>
    );
}

const styles = makeThemedStyles(() => StyleSheet.create({
    safe: { ...contentColumn, backgroundColor: colors.bg },
    scroll: { padding: spacing.md, paddingBottom: spacing.xxl },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        marginBottom: spacing.lg,
    },
    backBtn: {
        width: 32,
        height: 32,
        alignItems: 'center',
        justifyContent: 'center',
    },
    title: {
        fontFamily: typography.familyDisplay,
        color: colors.text,
        fontSize: typography.sizes.xl,
        fontWeight: typography.weights.black,
    },
    subtitle: {
        fontFamily: typography.family,
        color: colors.textDim,
        fontSize: typography.sizes.xs,
    },
    loading: {
        color: colors.textDim,
        textAlign: 'center',
        marginTop: spacing.xl,
    },
    error: {
        color: colors.danger,
        textAlign: 'center',
        marginTop: spacing.sm,
    },
    hintRow: {
        alignItems: 'center',
        marginTop: spacing.sm,
    },
    hintNotice: {
        fontFamily: typography.family,
        color: colors.warning,
        textAlign: 'center',
        marginTop: spacing.sm,
        fontSize: typography.sizes.sm,
    },
    keyboardWrap: {
        padding: spacing.sm,
    },
    solvedCard: {
        backgroundColor: colors.surface,
        borderRadius: radius.md,
        padding: spacing.lg,
        marginTop: spacing.lg,
        alignItems: 'center',
        gap: spacing.xs,
        borderWidth: 1,
        borderColor: colors.primary,
    },
    solvedHero: { alignItems: 'center', gap: spacing.xs },
    solvedTitle: {
        fontFamily: typography.familyDisplay,
        color: colors.primary,
        fontSize: typography.sizes.xl,
        fontWeight: typography.weights.black,
    },
    lbRowMe: {
        backgroundColor: 'rgba(0,224,144,0.12)',
        borderRadius: radius.sm,
    },
    myPosBtn: {
        alignSelf: 'center',
        marginTop: spacing.sm,
        paddingVertical: spacing.sm,
        paddingHorizontal: spacing.lg,
        borderRadius: radius.pill,
        borderWidth: 1,
        borderColor: colors.primary,
    },
    myPosText: {
        color: colors.primary,
        fontFamily: typography.familyMono,
        fontSize: typography.sizes.sm,
        fontWeight: typography.weights.bold,
    },
    result: {
        fontFamily: typography.familyMono,
        color: colors.textDim,
        fontSize: typography.sizes.xs,
        textAlign: 'center',
        marginBottom: spacing.sm,
    },
    solvedStats: {
        fontFamily: typography.family,
        color: colors.textDim,
        fontSize: typography.sizes.sm,
    },
    shareBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
        borderRadius: radius.sm,
        borderWidth: 1,
        borderColor: colors.primary,
        marginTop: spacing.xs,
    },
    shareBtnText: {
        fontFamily: typography.familyDisplay,
        color: colors.primary,
        fontSize: typography.sizes.sm,
        fontWeight: typography.weights.semibold,
    },
    lbWrap: {
        width: '100%',
        marginTop: spacing.md,
        gap: spacing.xs,
    },
    lbHeader: {
        fontFamily: typography.familyDisplay,
        color: colors.textMuted,
        fontSize: typography.sizes.xs,
        fontWeight: typography.weights.bold,
        textTransform: 'uppercase',
        letterSpacing: 1,
        marginBottom: spacing.xs,
    },
    lbRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        paddingVertical: 6,
        borderTopWidth: 1,
        borderTopColor: colors.border,
    },
    lbRank: {
        fontFamily: typography.familyDisplay,
        color: colors.textDim,
        fontSize: typography.sizes.sm,
        fontWeight: typography.weights.bold,
        minWidth: 18,
    },
    lbName: {
        fontFamily: typography.family,
        flex: 1,
        color: colors.text,
        fontSize: typography.sizes.sm,
    },
    lbScore: {
        fontFamily: typography.family,
        color: colors.textDim,
        fontSize: typography.sizes.xs,
    },
}));
