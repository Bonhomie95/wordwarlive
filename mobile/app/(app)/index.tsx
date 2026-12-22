// Home / "Play" tab. The big glowing Play button is the primary action;
// everything else gives the player a sense of momentum (rank, streak, what
// they're playing for). Purely a visual revamp — all logic is unchanged.

import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
// AsyncStorage (not SecureStore): iOS keeps Keychain items after the app is
// deleted, so a reinstall would never show the practice word again.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { RankBadge } from '../../src/components/ui/RankBadge';
import { RankLadderSheet } from '../../src/components/ui/RankLadderSheet';
import { StatsSheet, type StatsFocus } from '../../src/components/ui/StatsSheet';
import { nextThreshold } from '../../src/lib/ranks';
import { OnboardingModal } from '../../src/components/ui/OnboardingModal';
import { Screen } from '../../src/components/ui/Screen';
import { TopBar } from '../../src/components/ui/TopBar';
import { Card, MonoLabel, StatTile } from '../../src/components/ui/primitives';
import { MotionPressable } from '../../src/components/ui/MotionPressable';
import { ProgressBar } from '../../src/components/ui/ProgressBar';
import { Button } from '../../src/components/ui/Button';
import { useAuthStore } from '../../src/store/authStore';
import { useGameStore } from '../../src/store/gameStore';
import { adsAvailable, preloadInterstitial, preloadRewarded, showRewarded } from '../../src/ads';
import { adsApi, rewardsApi } from '../../src/api/resources';
import { AdLoadingOverlay } from '../../src/components/ui/AdLoadingOverlay';
import { makeThemedStyles, colors, type RankTier } from '../../src/theme/colors';
import { typography, spacing, radius } from '../../src/theme/typography';
import { glow } from '../../src/theme/effects';
import { appAlert } from '../../src/components/ui/AppAlert';
import { rewardToast } from '../../src/components/ui/RewardToast';
import { waitForCredit } from '../../src/lib/rewardCredit';
import { NotifyCard } from '../../src/components/ui/NotifyCard';
import { rescheduleReminders } from '../../src/lib/reminders';
import { RewardCelebration } from '../../src/components/ui/RewardCelebration';
import { SeasonNotice, seasonDaysLeft } from '../../src/components/ui/SeasonNotice';
import { launchFinished } from '../../src/components/ui/LaunchScreen';
import type { LeaderboardReward, MeResponse } from '../../src/types/index';


export default function Home() {
    const router = useRouter();
    const user = useAuthStore((s) => s.user);
    const refreshMe = useAuthStore((s) => s.refreshMe);
    const token = useAuthStore((s) => s.token);
    const gamePhase = useGameStore((s) => s.phase);
    const hasActiveMatch = gamePhase === 'playing' || gamePhase === 'matched';
    const [adBusy, setAdBusy] = useState(false);
    const [dailyLocallyClaimed, setDailyLocallyClaimed] = useState(false);
    const [showOnboarding, setShowOnboarding] = useState(false);

    useEffect(() => {
        refreshMe().catch(() => {});
    }, [refreshMe]);

    useEffect(() => {
        AsyncStorage.getItem('wordwar.onboarded.practice.v2')
            .then((v) => {
                if (v !== '1') setShowOnboarding(true);
            })
            .catch(() => {});
    }, []);

    function dismissOnboarding() {
        setShowOnboarding(false);
        AsyncStorage.setItem('wordwar.onboarded.practice.v2', '1').catch(() => {});
    }

    // Start fetching the rewarded ad as soon as the daily bonus is claimable so
    // CLAIM shows it instantly instead of making the user wait on the load.
    const userId = user?.id;
    const lastDailyAdAt = user && 'ads' in user ? user.ads.lastDailyAdAt : null;
    useEffect(() => {
        if (!userId || dailyLocallyClaimed || !adsAvailable()) return;
        if (lastDailyAdAt && sameUtcDay(new Date(lastDailyAdAt), new Date())) return;
        preloadRewarded('daily_bonus', userId);
    }, [userId, lastDailyAdAt, dailyLocallyClaimed]);

    // Rebuild the local reminders (streak, weekly close, Daily Bonus, come
    // back) from the latest profile every time home comes into view.
    useFocusEffect(
        useCallback(() => {
            const me = useAuthStore.getState().user;
            if (me && 'streak' in me) void rescheduleReminders(me as MeResponse);
        }, [])
    );

    // Keep one interstitial loaded in the background, so it's ready the moment
    // a game that's due one ends (no waiting, no skipped ad).
    const noAds = !!user && 'ads' in user && user.ads.removed;
    useEffect(() => {
        if (userId && !noAds && adsAvailable()) preloadInterstitial();
    }, [userId, noAds]);

    // Leaderboard results since the last visit (prizes and near misses),
    // celebrated once the launch intro has finished.
    const [results, setResults] = useState<LeaderboardReward[] | null>(null);
    const [ladderOpen, setLadderOpen] = useState(false);
    const [statsFocus, setStatsFocus] = useState<StatsFocus | null>(null);
    const resultsShowing = useRef(false);
    // Set once a prize check finds nothing to celebrate: the season notice
    // waits for it, so it never opens over (or while closing) the prizes.
    const [noPrizes, setNoPrizes] = useState(false);
    useFocusEffect(
        useCallback(() => {
            if (!token || resultsShowing.current) return;
            setNoPrizes(false); // a new check: the season notice waits for it again
            launchFinished
                .then(() => rewardsApi.pending())
                .then(({ rewards }) => {
                    if (!rewards.length) return setNoPrizes(true);
                    if (resultsShowing.current) return;
                    resultsShowing.current = true;
                    setResults(rewards);
                })
                .catch(() => setNoPrizes(true));
        }, [token])
    );

    // A new ranked season: tell players who were here before it started, once.
    const season = user && 'streak' in user ? ((user as MeResponse).season ?? null) : null;
    const seasonKey = `wordwar.season.seen.${userId}`;
    const [seasonUnseen, setSeasonUnseen] = useState(false);
    useEffect(() => {
        if (!userId || !season?.announce) return;
        let live = true;
        AsyncStorage.getItem(seasonKey)
            .then((seen) => {
                if (live && Number(seen ?? 0) < season.id) setSeasonUnseen(true);
            })
            .catch(() => {});
        return () => {
            live = false;
        };
    }, [userId, season?.id, season?.announce, seasonKey]);
    const seasonReady = seasonUnseen && noPrizes && !showOnboarding && !results;
    const [seasonOpen, setSeasonOpen] = useState(false);
    useEffect(() => {
        if (!seasonReady) return;
        // A beat after any other modal: iOS drops one presented while another closes.
        const t = setTimeout(() => setSeasonOpen(true), 600);
        return () => clearTimeout(t);
    }, [seasonReady]);
    function dismissSeason() {
        setSeasonOpen(false);
        setSeasonUnseen(false);
        if (season) AsyncStorage.setItem(seasonKey, String(season.id)).catch(() => {});
    }

    function onResultsSeen() {
        if (results) rewardsApi.markSeen(results.map((r) => r.id)).catch(() => {});
        setResults(null);
        setNoPrizes(true);
        resultsShowing.current = false;
        refreshMe().catch(() => {});
    }

    if (!user || !token) {
        return null; // _layout will redirect to (auth)
    }

    const tier = (user.rankTier ?? 'stone') as RankTier;
    const points = user.rankPoints ?? 0;
    const { nextTier, needed, progress } = nextThreshold(points);

    function onPlay() {
        if (!token) return;
        router.push('/(app)/matchmaking');
    }

    const adsRemoved = 'ads' in user ? user.ads.removed : false;
    const lastDaily =
        'ads' in user && user.ads.lastDailyAdAt
            ? new Date(user.ads.lastDailyAdAt)
            : null;
    const dailyAlreadyClaimed = !!lastDaily && sameUtcDay(lastDaily, new Date());
    // Rewarded ads are opt-in, so the daily bonus stays after Remove Ads.
    void adsRemoved;
    const showDailyBonus = adsAvailable() && !dailyAlreadyClaimed && !dailyLocallyClaimed;
    const streak = 'streak' in user ? (user as MeResponse).streak : null;
    const streakBonus = streak?.videoBonus ?? 0;

    async function onDailyBonus() {
        if (!user) return;
        const beforeClaim = 'ads' in user ? user.ads.lastDailyAdAt : null;
        const coins = 30 + streakBonus;
        setDailyLocallyClaimed(true);
        setAdBusy(true);
        try {
            const r = await showRewarded('daily_bonus', user.id);
            if (r.unavailable) {
                appAlert('No ad right now', 'Ads are not available at the moment. Please try again later.');
                setDailyLocallyClaimed(false);
                return;
            }
            if (r.earned) {
                try {
                    await adsApi.devClaimReward('daily_bonus');
                } catch {
                    // 404 (prod) / 409 (already) — no-op; SSV handles it.
                }
                // Credited by AdMob's server callback: wait for it, then celebrate.
                void waitForCredit((me) => me.ads.lastDailyAdAt !== beforeClaim).then((ok) => {
                    if (ok) rewardToast({ title: 'Daily Bonus', coins, xp: 75, note: '+1 power-up for your next match' });
                    else appAlert('Still on its way', 'The ad network hasn’t confirmed your Daily Bonus yet. It usually arrives within a minute.');
                });
            } else if (r.error) {
                appAlert('No ad right now', 'There is no ad to show at the moment. Please try again in a few minutes.');
                setDailyLocallyClaimed(false);
            } else {
                setDailyLocallyClaimed(false);
            }
        } finally {
            setAdBusy(false);
        }
    }

    const totalGames = user.wins + user.losses;
    const winRate = totalGames === 0 ? 0 : Math.round((user.wins / totalGames) * 100);
    const wlRatio =
        user.losses > 0 ? (user.wins / user.losses).toFixed(2) : String(user.wins);
    const winStreak = 'winStreak' in user ? user.winStreak ?? 0 : 0;
    const nextTierRP = points + needed;

    return (
        <Screen edges={['top']}>
            <OnboardingModal visible={showOnboarding} onDone={dismissOnboarding} />
            {results ? <RewardCelebration rewards={results} onDone={onResultsSeen} /> : null}
            {season ? (
                <SeasonNotice visible={seasonOpen} season={season} onClose={dismissSeason} />
            ) : null}
            <RankLadderSheet visible={ladderOpen} onClose={() => setLadderOpen(false)} points={points} tier={tier} season={season} />
            {'streak' in user ? (
                <StatsSheet visible={statsFocus !== null} focus={statsFocus ?? 'record'} onClose={() => setStatsFocus(null)} me={user as MeResponse} />
            ) : null}
            <AdLoadingOverlay visible={adBusy} label="Loading your reward…" />
            <TopBar />
            <ScrollView
                contentContainerStyle={styles.scroll}
                showsVerticalScrollIndicator={false}
            >
                {/* Rank card: tap for the whole ladder */}
                <MotionPressable onPress={() => setLadderOpen(true)} accessibilityRole="button" accessibilityLabel="Open the rank ladder">
                <Card glowing style={styles.rankCard}>
                    <View style={styles.rankRow}>
                        <RankBadge tier={tier} size="lg" />
                        <View style={styles.rankInfo}>
                            <MonoLabel>Current Rank</MonoLabel>
                            <Text style={styles.rankTier} allowFontScaling={false}>
                                {tier.toUpperCase()}
                            </Text>
                        </View>
                    </View>
                    <ProgressBar progress={progress} label="Progress to next rank" />
                    <View style={styles.rankMeta}>
                        <MonoLabel color={colors.primary}>{points} RP</MonoLabel>
                        <MonoLabel>
                            {nextTier
                                ? `${nextTier.toUpperCase()} · ${nextTierRP} RP`
                                : 'TOP TIER'}
                        </MonoLabel>
                    </View>
                    <MonoLabel size={10}>
                        {season
                            ? `${season.name} ends in ${seasonDaysLeft(season)} ${seasonDaysLeft(season) === 1 ? 'day' : 'days'} · tap for every rank`
                            : 'Tap to see every rank'}
                    </MonoLabel>
                </Card>
                </MotionPressable>

                {/* Daily streak, right above PLAY: what keeping it pays next; tap for every reward */}
                {streak ? <StreakCard streak={streak} onPress={() => setStatsFocus('streak')} /> : null}

                {/* Primary action */}
                {hasActiveMatch ? (
                    <Card accent={colors.warning} style={styles.resumeCard}>
                        <View style={styles.resumeHeader}>
                            <Ionicons name="play-circle" size={20} color={colors.warning} />
                            <Text style={styles.resumeTitle} allowFontScaling={false}>
                                Match in progress
                            </Text>
                        </View>
                        <Text style={styles.resumeBody} allowFontScaling={false}>
                            You stepped away from a live game. Jump back in before the
                            timer runs out.
                        </Text>
                        <Button
                            label="RESUME MATCH"
                            onPress={() => router.push('/(app)/match')}
                            style={{ marginTop: spacing.sm }}
                        />
                    </Card>
                ) : (
                    <MotionPressable
                        onPress={onPlay}
                        accessibilityRole="button"
                        accessibilityLabel="Play a ranked match"
                        style={({ pressed }) => [
                            styles.playBtn,
                            glow(colors.primary, 28, 0.6),
                            pressed ? { transform: [{ scale: 0.98 }], opacity: 0.95 } : null,
                        ]}
                    >
                        <Ionicons name="play" size={44} color={colors.bg} />
                        <Text style={styles.playLabel} allowFontScaling={false}>
                            PLAY
                        </Text>
                        <Text style={styles.playSub} allowFontScaling={false}>
                            RANKED 1V1
                        </Text>
                    </MotionPressable>
                )}

                {/* Modes */}
                <View style={styles.modesRow}>
                    <ModeCard icon="calendar-outline" label="Daily" onPress={() => router.push('/(app)/daily')} />
                    <ModeCard icon="eye-outline" label="Mystery" onPress={() => router.push('/(app)/mystery')} />
                    <ModeCard icon="people-outline" label="Friends" onPress={() => router.push('/(app)/friends')} />
                    <ModeCard icon="film-outline" label="Replays" onPress={() => router.push('/(app)/replays')} />
                </View>

                {/* Stat tiles: tap for the full stats */}
                <MotionPressable onPress={() => setStatsFocus('record')} accessibilityRole="button" accessibilityLabel="Open your stats">
                <View style={styles.statsRow}>
                    <StatTile
                        value={wlRatio}
                        label="W/L Ratio"
                        icon={<Ionicons name="trending-up" size={18} color={colors.primary} />}
                    />
                    <StatTile
                        value={String(winStreak)}
                        label="Win Streak"
                        icon={<Ionicons name="trophy" size={18} color={colors.warning} />}
                    />
                    <StatTile
                        value={`${winRate}%`}
                        label="Win Rate"
                        icon={<Ionicons name="ribbon" size={18} color={colors.info} />}
                    />
                </View>
                </MotionPressable>

                {/* Daily bonus */}
                {'streak' in user ? <NotifyCard me={user as MeResponse} /> : null}

                {showDailyBonus ? (
                    <Card accent={colors.warning} style={styles.dailyCard}>
                        <View style={styles.dailyLeft}>
                            <Ionicons name="gift" size={22} color={colors.warning} />
                            <View style={{ flex: 1 }}>
                                <Text style={styles.dailyTitle} allowFontScaling={false}>
                                    Daily Bonus
                                </Text>
                                <Text style={styles.dailyDesc} allowFontScaling={false}>
                                    Watch an ad → coins, XP & a power-up
                                </Text>
                                {streakBonus > 0 ? (
                                    <Text style={[styles.dailyDesc, { color: colors.warning }]} allowFontScaling={false}>
                                        {`+${streakBonus} extra coins for your ${streak?.playStreak}-day streak`}
                                    </Text>
                                ) : null}
                            </View>
                        </View>
                        <MotionPressable
                            onPress={onDailyBonus}
                            disabled={adBusy}
                            accessibilityRole="button"
                            accessibilityLabel="Claim daily bonus"
                            style={({ pressed }) => [
                                styles.claimBtn,
                                pressed ? { opacity: 0.8 } : null,
                            ]}
                        >
                            <Text style={styles.claimText} allowFontScaling={false}>
                                CLAIM
                            </Text>
                        </MotionPressable>
                    </Card>
                ) : null}
            </ScrollView>
        </Screen>
    );
}

/** The daily play streak and the next reward day, with progress toward it. */
function StreakCard({ streak, onPress }: { streak: MeResponse['streak']; onPress: () => void }) {
    const next = streak.nextMilestone;
    const days = streak.playStreak;
    const playedToday = !!streak.lastPlayDate && String(streak.lastPlayDate).slice(0, 10) === new Date().toISOString().slice(0, 10);
    const left = next ? next.day - days : 0;
    const status = days === 0 ? 'Play a match today to start one' : playedToday ? 'Done for today' : 'Play today to keep it';
    return (
        <MotionPressable onPress={onPress} accessibilityRole="button" accessibilityLabel="Open your streak rewards">
            <Card accent={colors.warning} style={styles.streakCard}>
                <View style={styles.dailyLeft}>
                    <Ionicons name="flame" size={22} color={colors.warning} />
                    <View style={{ flex: 1 }}>
                        <Text style={styles.dailyTitle} allowFontScaling={false}>
                            {days > 0 ? `${days}-day streak` : 'Start a streak'}
                        </Text>
                        <Text style={styles.dailyDesc} allowFontScaling={false}>
                            {next && days > 0 ? `${status} · ${left} ${left === 1 ? 'day' : 'days'} to go` : status}
                        </Text>
                    </View>
                    {next ? (
                        <View style={styles.streakNext}>
                            <MonoLabel size={10}>{`DAY ${next.day}`}</MonoLabel>
                            <Text style={styles.streakCoins} allowFontScaling={false}>{`+${next.coins}`}</Text>
                        </View>
                    ) : null}
                    <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
                </View>
                {next ? <ProgressBar progress={days / next.day} label={`Streak progress to day ${next.day}`} /> : null}
            </Card>
        </MotionPressable>
    );
}

function ModeCard({
    icon,
    label,
    onPress,
}: {
    icon: React.ComponentProps<typeof Ionicons>['name'];
    label: string;
    onPress: () => void;
}) {
    return (
        <MotionPressable
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={label}
            style={({ pressed }) => [
                styles.modeCard,
                pressed ? { opacity: 0.8, transform: [{ scale: 0.96 }] } : null,
            ]}
        >
            <Ionicons name={icon} size={22} color={colors.primary} />
            <Text style={styles.modeLabel} allowFontScaling={false}>
                {label}
            </Text>
        </MotionPressable>
    );
}

/** The server grants the daily bonus once per UTC day, so the button follows
 *  the same day boundary (a local-day check showed CLAIM the server refused). */
function sameUtcDay(a: Date, b: Date): boolean {
    return a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10);
}

const styles = makeThemedStyles(() =>
    StyleSheet.create({
        scroll: {
            paddingHorizontal: spacing.lg,
            paddingTop: spacing.sm,
            paddingBottom: spacing.xxl * 2,
            gap: spacing.lg,
        },
        rankCard: { gap: spacing.md },
        rankRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
        rankInfo: { flex: 1, gap: 2 },
        rankTier: {
            color: colors.text,
            fontFamily: typography.familyDisplay,
            fontSize: typography.sizes.xl,
            fontWeight: typography.weights.black,
            letterSpacing: 1,
        },
        progressTrack: {
            height: 8,
            borderRadius: 4,
            backgroundColor: colors.surfaceElevated,
            overflow: 'hidden',
        },
        progressFill: {
            height: '100%',
            backgroundColor: colors.primary,
            borderRadius: 4,
        },
        rankMeta: { flexDirection: 'row', justifyContent: 'space-between' },
        statsRow: { flexDirection: 'row', gap: spacing.sm },
        playBtn: {
            backgroundColor: colors.primary,
            borderRadius: radius.xl,
            paddingVertical: spacing.xl,
            alignItems: 'center',
            justifyContent: 'center',
            gap: 2,
            marginVertical: spacing.xs,
        },
        playLabel: {
            color: colors.bg,
            fontFamily: typography.familyDisplay,
            fontSize: 34,
            fontWeight: typography.weights.black,
            letterSpacing: 2,
        },
        playSub: {
            color: colors.bg,
            fontFamily: typography.familyMono,
            fontSize: 11,
            letterSpacing: 2,
            opacity: 0.7,
        },
        resumeCard: { gap: spacing.xs },
        resumeHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
        resumeTitle: {
            color: colors.warning,
            fontFamily: typography.familyDisplay,
            fontSize: typography.sizes.md,
            fontWeight: typography.weights.bold,
        },
        resumeBody: { color: colors.textDim, fontSize: typography.sizes.sm, lineHeight: 19 },
        modesRow: { flexDirection: 'row', gap: spacing.sm },
        modeCard: {
            flex: 1,
            backgroundColor: colors.surface,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.border,
            paddingVertical: spacing.md,
            alignItems: 'center',
            gap: 6,
        },
        modeLabel: {
            color: colors.textDim,
            fontFamily: typography.familyMono,
            fontSize: 10,
            letterSpacing: 1,
            textTransform: 'uppercase',
        },
        streakCard: { gap: spacing.sm, paddingVertical: spacing.md },
        streakNext: { alignItems: 'flex-end' },
        streakCoins: {
            color: colors.warning,
            fontFamily: typography.familyDisplay,
            fontSize: typography.sizes.md,
            fontWeight: typography.weights.bold,
        },
        dailyCard: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: spacing.md,
        },
        dailyLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flex: 1 },
        dailyTitle: {
            color: colors.text,
            fontFamily: typography.familyDisplay,
            fontSize: typography.sizes.md,
            fontWeight: typography.weights.bold,
        },
        dailyDesc: { color: colors.textDim, fontSize: typography.sizes.xs, marginTop: 1 },
        claimBtn: {
            borderWidth: 1,
            borderColor: colors.primary,
            borderRadius: radius.pill,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.sm,
        },
        claimText: {
            color: colors.primary,
            fontFamily: typography.familyMonoBold,
            fontSize: typography.sizes.xs,
            fontWeight: typography.weights.bold,
            letterSpacing: 1,
        },
    })
);
