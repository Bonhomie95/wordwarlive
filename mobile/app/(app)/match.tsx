// Live match screen. Renders:
//   - the timer at the top
//   - the player's grid (full-size, with letters)
//   - the opponent's mini-grid (tile colors only, no letters)
//   - the keyboard
//
// All state flows through useGameStore; the socket layer pushes updates.
// When match_over fires, we navigate to /post-game.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    StyleSheet,
    Text,
    View,
} from 'react-native';
import { Pressable } from '../../src/components/ui/Pressable';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { impact, notify, ImpactStyle, NotificationType } from '../../src/lib/haptics';
import { playSound } from '../../src/lib/sound';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
    FadeIn,
    useAnimatedStyle,
    useSharedValue,
    withSequence,
    withTiming,
} from 'react-native-reanimated';
import { Grid } from '../../src/components/game/Grid';
import { OpponentGrid } from '../../src/components/game/OpponentGrid';
import { Keyboard, deriveLetterStates } from '../../src/components/game/Keyboard';
import { Timer } from '../../src/components/game/Timer';
import { HintButton } from '../../src/components/game/HintButton';
import { PowerUpBar } from '../../src/components/game/PowerUpBar';
import { OpponentConnection } from '../../src/components/game/OpponentConnection';
import { VsSplash } from '../../src/components/game/VsSplash';
import { PlayerStatsModal } from '../../src/components/game/PlayerStatsModal';
import { RankBadge } from '../../src/components/ui/RankBadge';
import { PlayerName } from '../../src/components/ui/PlayerName';
import { Toast } from '../../src/components/ui/Toast';
import { MAX_GUESSES, useGameStore } from '../../src/store/gameStore';
import { useAuthStore } from '../../src/store/authStore';
import { makeThemedStyles, colors, type RankTier } from '../../src/theme/colors';
import { typography, spacing, radius } from '../../src/theme/typography';
import { contentColumn } from '../../src/theme/layout';
import { appAlert } from '../../src/components/ui/AppAlert';
import { preloadInterstitial } from '../../src/ads';
import { useKeepAwakeWhileFocused } from '../../src/hooks/useKeepAwakeWhileFocused';

const HINT_COIN_COST = 50;

/** A shuffle of 0..n-1 where every position moves (n > 1). */
function derangement(n: number): number[] {
    for (;;) {
        const p = Array.from({ length: n }, (_, i) => i);
        for (let i = n - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [p[i], p[j]] = [p[j]!, p[i]!];
        }
        if (n < 2 || p.every((v, i) => v !== i)) return p;
    }
}

export default function Match() {
    useKeepAwakeWhileFocused('wordwar-match');
    const router = useRouter();
    const phase = useGameStore((s) => s.phase);
    const matchFound = useGameStore((s) => s.matchFound);
    const myGuesses = useGameStore((s) => s.myGuesses);
    const opponentQuietUntil = useGameStore((s) => s.opponentQuietUntil);
    const oppGuesses = useGameStore((s) => s.oppGuesses);
    const inputCells = useGameStore((s) => s.inputCells);
    const inputCursor = useGameStore((s) => s.inputCursor);
    // NOTE: msRemaining intentionally NOT read here. Timer subscribes
    // itself, so per-second ticks only re-render the Timer node — not the
    // whole match screen. Big win for phone-heat on long matches.
    const lastError = useGameStore((s) => s.lastError);
    const submitting = useGameStore((s) => s.submitting);
    const scrambled = useGameStore((s) => s.scrambled);

    const appendLetter = useGameStore((s) => s.appendLetter);
    const backspace = useGameStore((s) => s.backspace);
    const seekCursor = useGameStore((s) => s.seekCursor);
    const submitGuess = useGameStore((s) => s.submitGuess);
    const quitMatch = useGameStore((s) => s.quitMatch);
    const requestHint = useGameStore((s) => s.requestHint);
    const activatePowerUp = useGameStore((s) => s.activatePowerUp);
    const lockedUntilMs = useGameStore((s) => s.lockedUntilMs);
    const hintsRevealed = useGameStore((s) => s.hintsRevealed);
    const hintRequesting = useGameStore((s) => s.hintRequesting);
    const hintToast = useGameStore((s) => s.hintToast);
    const clearError = useGameStore((s) => s.clearError);
    const clearHintToast = useGameStore((s) => s.clearHintToast);
    const user = useAuthStore((s) => s.user);
    const refreshMe = useAuthStore((s) => s.refreshMe);

    // Track whether THIS screen is focused. The bounces below are gated
    // on it so a blurred-but-still-mounted match screen (expo-router keeps
    // screens mounted) can't hijack navigation - e.g. when post-game's
    // "Play again" resets the phase to 'idle', a non-gated bounce here
    // would yank the user Home instead of letting matchmaking re-queue.
    const focusedRef = useRef(false);
    useFocusEffect(
        useCallback(() => {
            focusedRef.current = true;
            return () => {
                focusedRef.current = false;
            };
        }, [])
    );

    // On match_over (only while focused): a drum roll over the final board,
    // then post-game, which plays the win / loss / draw sting.
    useEffect(() => {
        if (!focusedRef.current || phase !== 'finished') return;
        playSound('drumroll');
        const t = setTimeout(() => {
            if (focusedRef.current) router.navigate('/(app)/post-game');
        }, 1100);
        return () => clearTimeout(t);
    }, [phase, router]);

    // Bounce home if we somehow landed here without a match (only while
    // focused) - prevents the blurred screen from stealing navigation.
    useEffect(() => {
        if (focusedRef.current && phase === 'idle') {
            router.navigate('/(app)');
        }
    }, [phase, router]);

    // Shake animation for invalid input.
    const shakeX = useSharedValue(0);
    const lastErrorRef = useRef<string | null>(null);
    useEffect(() => {
        // Cleared on each submit, so the same error twice still shakes.
        if (!lastError) lastErrorRef.current = null;
        if (lastError && lastError !== lastErrorRef.current) {
            lastErrorRef.current = lastError;
            shakeX.value = withSequence(
                withTiming(-10, { duration: 50 }),
                withTiming(10, { duration: 50 }),
                withTiming(-6, { duration: 50 }),
                withTiming(0, { duration: 50 })
            );
            notify(NotificationType.Error);
            playSound('invalid');
        }
    }, [lastError, shakeX]);

    const shakeStyle = useAnimatedStyle(() => ({
        transform: [{ translateX: shakeX.value }],
    }));

    const letterStates = useMemo(() => deriveLetterStates(myGuesses), [myGuesses]);
    // A rival's Scramble: until it wears off, this board shows its letters in
    // jumbled spots (visual only: guesses still submit as typed).
    const wordLength = matchFound?.wordLength ?? 0;
    const perm = useMemo(() => (scrambled ? derangement(wordLength) : null), [scrambled, wordLength]);
    const [powerToast, setPowerToast] = useState<string | null>(null);

    // Player stats modal (tap a player card to open). Must be declared
    // BEFORE the early-return-on-no-matchFound below, or hooks order
    // changes between renders and React throws "Rendered fewer hooks than
    // expected" — which crashes the whole tab layout.
    //
    // PublicUser is the type used inside MatchFound for both `you` and
    // `opponent`. We type loosely as `unknown` here because we don't have
    // `matchFound` resolved yet — the modal handles null + we narrow at
    // the call sites below.
    type StatsPlayer = { player: NonNullable<typeof matchFound>['you']; title: string } | null;
    const [statsPlayer, setStatsPlayer] = useState<StatsPlayer>(null);

    // Small or zoomed-in phones (with the banner and tab bar showing) can't
    // fit the full-size layout: the screen is measured, the opponent board
    // and the keyboard shrink a step, and the player's grid takes the rest.
    const insets = useSafeAreaInsets();
    const [screenH, setScreenH] = useState(0);
    const [gridH, setGridH] = useState(0);

    // If this game ends on the interstitial threshold, fetch the video now so
    // it is ready the moment the game ends.
    const adsRemoved = user && 'ads' in user ? user.ads.removed : false;
    useEffect(() => {
        if (matchFound && !adsRemoved && useGameStore.getState().interstitialDueAfterThisGame()) {
            preloadInterstitial();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [matchFound?.matchId]);

    // VS splash — shown for a fixed 2.5s when the match screen first
    // mounts with a match. We DON'T gate it on `phase === 'matched'`
    // because the server flips matched→playing within ~half a second,
    // which made the splash invisible. A timer keeps it on long enough
    // to actually read both players' names + stats.
    const [showSplash, setShowSplash] = useState(true);
    // Re-trigger the VS splash for EVERY match. match.tsx stays mounted
    // across games (expo-router keeps screens), so a mount-only effect
    // would skip the splash on the 2nd+ match and on friend challenges.
    // Keying on matchId restarts the splash whenever a new match begins.
    useEffect(() => {
        if (!matchFound) return;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setShowSplash(true);
        const t = setTimeout(() => setShowSplash(false), 2500);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [matchFound?.matchId]);

    if (!matchFound) return null;

    const opponent = matchFound.opponent;
    const oppTier = (opponent.rankTier ?? 'stone') as RankTier;
    const me = matchFound.you;
    const meTier = (me.rankTier ?? 'stone') as RankTier;

    // Resolve the equipped board theme's render_data into the typed shape
    // Tile expects. user is typed as PublicUser | MeResponse so we narrow
    // by checking the field exists (MeResponse has it, PublicUser doesn't).
    const meUser =
        user && 'equippedRenderData' in user ? user : null;
    const equippedBoardId = meUser?.equipped?.boardTheme ?? null;
    const boardOverride = (() => {
        if (!equippedBoardId || !meUser) return null;
        const rd = meUser.equippedRenderData?.[equippedBoardId];
        if (!rd) return null;
        return {
            bg: typeof rd.bg === 'string' ? rd.bg : undefined,
            correct: typeof rd.correct === 'string' ? rd.correct : undefined,
            misplaced: typeof rd.misplaced === 'string' ? rd.misplaced : undefined,
            wrong: typeof rd.wrong === 'string' ? rd.wrong : undefined,
        };
    })();

    async function onEnter() {
        const ack = await submitGuess();
        if (!ack) return;
        if (!ack.ok) {
            // Show a brief alert for bad cases like "not in word list".
            // Rate-limit hits will refresh state instead.
            if (ack.errorCode !== 'RATE_LIMITED') {
                // The shake + lastError already handles UX; just log here if needed.
            }
        } else {
            impact(ImpactStyle.Light);
        }
    }

    async function onHintRequest() {
        const ack = await requestHint();
        if (!ack) return;
        if (ack.ok) {
            playSound('powerUp');
            // Spending coins/credits affects /me; refresh so the button text
            // updates if the user clicks again.
            refreshMe().catch(() => {});
        }
    }

    async function onUsePowerUp(kind: 'reveal' | 'scramble' | 'lock') {
        const ack = await activatePowerUp(kind);
        // Inventory changed server-side — refresh so counts update.
        if (ack.ok) refreshMe().catch(() => {});
        // Durations match the server (SCRAMBLE_MS, LOCK_DURATION_MS).
        if (ack.ok && kind === 'scramble') setPowerToast("Scrambled! Your rival's board is jumbled for 5 seconds.");
        if (ack.ok && kind === 'lock') setPowerToast("Locked! Your rival can't use power-ups for 8 seconds.");
        return ack;
    }

    /** Quit / forfeit. Confirms first so accidental taps don't cost a match. */
    function onQuitMatch() {
        appAlert(
            'Quit Match?',
            'Your opponent will win immediately. This counts as a loss in your stats.',
            [
                { text: 'Keep Playing', style: 'cancel' },
                {
                    text: 'Quit',
                    style: 'destructive',
                    onPress: () => quitMatch(),
                },
            ]
        );
    }

    const coinBalance = user && 'coins' in user ? user.coins : 0;
    const powerupCounts =
        user && 'powerups' in user
            ? user.powerups
            : { reveal: 0, scramble: 0, lock: 0 };
    // eslint-disable-next-line react-hooks/purity
    const powerLocked = !!lockedUntilMs && Date.now() < lockedUntilMs;
    const hintCredits = user && 'hintCredits' in user ? user.hintCredits : 0;
    const lifetimeHintsUsed =
        user && 'lifetimeHintsUsed' in user ? user.lifetimeHintsUsed : 0;
    // Mirrors the server's hintCap (game/engine.ts): 2 hints for 6+ letters, else 1.
    const hintsCap = matchFound.wordLength >= 6 ? 2 : 1;
    const hintsUsedThisMatch = Object.keys(hintsRevealed).length;
    // Hide once the player has used all their hints for this match.
    const hintsHidden = hintsUsedThisMatch >= hintsCap;

    // ponytail: two size steps from the measured height; scale continuously if a phone still clips.
    const contentH = screenH - insets.top - 4; // 4 = styles.safe paddingTop
    const compact = screenH > 0 && contentH < 720;
    const tiny = screenH > 0 && contentH < 560;
    const oppTile = tiny ? 10 : compact ? 14 : 22;
    const keyHeight = tiny ? 36 : compact ? 40 : 46;

    return (
        <SafeAreaView style={styles.safe} edges={['top']} onLayout={(e) => setScreenH(e.nativeEvent.layout.height)}>
            {/* Stats modal — tap any player card in the header to open. */}
            <PlayerStatsModal
                player={statsPlayer?.player ?? null}
                title={statsPlayer?.title ?? ''}
                reportable={statsPlayer?.title === 'Opponent'}
                // Blocking your opponent also leaves the match (same as Quit).
                onBlocked={quitMatch}
                onClose={() => setStatsPlayer(null)}
            />
            {/* VS splash before the game starts. Auto-dismisses when phase
                flips to 'playing' (server sends match_start ~1s after
                match_found). */}
            {showSplash ? (
                <VsSplash me={matchFound.you} opponent={matchFound.opponent} />
            ) : null}
            {/* Header: opponent and timer. Back arrow floats top-left and
                doubles as the forfeit button — quitting an active match is
                the same action functionally. Confirm dialog protects taps. */}
            <View style={styles.header}>
                <Pressable
                    onPress={onQuitMatch}
                    accessibilityRole="button"
                    accessibilityLabel="Quit match (forfeit)"
                    style={({ pressed }) => [
                        styles.backBtn,
                        pressed ? { opacity: 0.7, transform: [{ scale: 0.96 }] } : null,
                    ]}
                    hitSlop={10}
                >
                    <Ionicons name="chevron-back" size={16} color={colors.danger} />
                    <Text style={styles.backLabel} allowFontScaling={false}>
                        QUIT
                    </Text>
                </Pressable>
                <Pressable
                    style={[styles.playerCard, { alignItems: 'flex-start' }]}
                    onPress={() => setStatsPlayer({ player: me, title: 'Your Stats' })}
                    accessibilityRole="button"
                    accessibilityLabel="View your stats"
                    hitSlop={6}
                >
                    <Text style={[styles.playerLabel, { color: colors.primary }]} allowFontScaling={false}>
                        YOU
                    </Text>
                    <PlayerName
                        username={me.username}
                        nameplateId={me.equipped?.nameplate}
                        style={styles.playerName}
                        numberOfLines={1}
                    />
                    <RankBadge tier={meTier} size="sm" />
                </Pressable>
                <Timer />
                <Pressable
                    style={[styles.playerCard, { alignItems: 'flex-end' }]}
                    onPress={() => setStatsPlayer({ player: opponent, title: 'Opponent' })}
                    accessibilityRole="button"
                    accessibilityLabel={`View opponent ${opponent.username} stats`}
                    hitSlop={6}
                >
                    <Text style={[styles.playerLabel, { color: colors.danger }]} allowFontScaling={false}>
                        OPPONENT
                    </Text>
                    <PlayerName
                        username={opponent.username}
                        nameplateId={opponent.equipped?.nameplate}
                        style={styles.playerName}
                        numberOfLines={1}
                    />
                    <RankBadge tier={oppTier} size="sm" />
                </Pressable>
            </View>

            {/* Opponent's mini-grid — hint button floats on the right */}
            <View style={styles.oppWrap}>
                <Text style={styles.oppLabel} allowFontScaling={false}>
                    Nemesis&apos;s board
                </Text>
                <OpponentGrid
                    wordLength={matchFound.wordLength}
                    guesses={oppGuesses.map((g) => ({ tiles: g.tiles }))}
                    tileSize={oppTile}
                />
                <View style={styles.hintCorner}>
                    <HintButton
                        freeAvailable={lifetimeHintsUsed === 0}
                        hintCredits={hintCredits}
                        coins={coinBalance}
                        hintCost={HINT_COIN_COST}
                        hintsUsed={hintsUsedThisMatch}
                        hintsCap={hintsCap}
                        onPress={onHintRequest}
                        busy={hintRequesting}
                        hidden={hintsHidden}
                    />
                </View>
                {opponentQuietUntil && phase === 'playing' ? <OpponentConnection until={opponentQuietUntil} /> : null}
            </View>

            {/* Earned power-ups (hidden when the player owns none). */}
            <PowerUpBar
                counts={powerupCounts}
                locked={powerLocked}
                onUse={onUsePowerUp}
            />

            {/* Player's grid */}
            <Animated.View
                style={[styles.gridWrap, shakeStyle]}
                onLayout={(e) => setGridH(e.nativeEvent.layout.height)}
            >
                <Grid
                    wordLength={matchFound.wordLength}
                    guesses={myGuesses.map((g) => ({
                        // Letters move, tile colors stay put.
                        guess: perm ? perm.map((i) => g.guess[i] ?? '').join('') : g.guess,
                        tiles: g.tiles,
                    }))}
                    inputCells={perm ? perm.map((i) => inputCells[i] ?? null) : inputCells}
                    inputCursor={perm ? perm.indexOf(inputCursor) : inputCursor}
                    onTilePress={perm ? (d) => seekCursor(perm[d] ?? d) : seekCursor}
                    hintsRevealed={
                        perm
                            ? Object.fromEntries(Object.entries(hintsRevealed).map(([pos, l]) => [perm.indexOf(Number(pos)), l]))
                            : hintsRevealed
                    }
                    boardOverride={boardOverride}
                    maxHeight={gridH}
                />
                {scrambled ? (
                    <View style={styles.scrambledBadge} pointerEvents="none">
                        <Text style={styles.scrambledText} allowFontScaling={false}>
                            SCRAMBLED
                        </Text>
                    </View>
                ) : null}
            </Animated.View>

            {lastError ? (
                <Toast
                    visible={true}
                    message={lastError}
                    variant="error"
                    onDismiss={clearError}
                />
            ) : null}

            {powerToast ? (
                <Toast visible={true} message={powerToast} variant="info" onDismiss={() => setPowerToast(null)} />
            ) : null}

            {hintToast ? (
                <Toast
                    visible={true}
                    message={
                        hintToast.paidWith === 'free'
                            ? `Hint: position ${hintToast.position + 1} is "${hintToast.letter}" (free)`
                            : hintToast.paidWith === 'credit'
                            ? `Hint: position ${hintToast.position + 1} is "${hintToast.letter}" (1 credit used)`
                            : `Hint: position ${hintToast.position + 1} is "${hintToast.letter}" (-${hintToast.coinsSpent} coins)`
                    }
                    variant="info"
                    onDismiss={clearHintToast}
                />
            ) : null}

            <View style={styles.kbWrap}>
                {myGuesses.length >= MAX_GUESSES && phase === 'playing' && !myGuesses.at(-1)?.tiles.every((t) => t === 'correct') ? (
                    // Wait for the last row to flip (Grid: 80 ms stagger + 350 ms flip) so the
                    // player sees the guess was wrong before being told they're out.
                    <Animated.Text
                        entering={FadeIn.delay((matchFound.wordLength - 1) * 80 + 500).duration(250)}
                        style={styles.outOfGuesses}
                        allowFontScaling={false}
                    >
                        Out of guesses. Wait for your opponent, or quit.
                    </Animated.Text>
                ) : null}
                <Keyboard
                    onLetter={(l) => appendLetter(l)}
                    onEnter={onEnter}
                    onBackspace={backspace}
                    letterStates={letterStates}
                    disabled={submitting || phase !== 'playing' || myGuesses.length >= MAX_GUESSES}
                    keyHeight={keyHeight}
                />
            </View>
        </SafeAreaView>
    );
}

const styles = makeThemedStyles(() => StyleSheet.create({
    safe: { ...contentColumn, backgroundColor: colors.bg, paddingTop: 4 },
    backBtn: {
        position: 'absolute',
        top: -2,
        left: spacing.md,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 2,
        paddingLeft: 4,
        paddingRight: 8,
        paddingVertical: 3,
        borderRadius: 999,
        backgroundColor: colors.bg,
        borderWidth: 1,
        borderColor: colors.danger,
        zIndex: 10,
    },
    backLabel: {
        color: colors.danger,
        fontFamily: typography.familyMono,
        fontSize: 10,
        fontWeight: '700',
        letterSpacing: 0.8,
    },
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: spacing.md,
        marginBottom: spacing.xs,
    },
    playerCard: {
        gap: 2,
        minWidth: 100,
    },
    playerLabel: {
        color: colors.textMuted,
        fontFamily: typography.familyMono,
        fontSize: 10,
        textTransform: 'uppercase',
        letterSpacing: 1.5,
    },
    playerName: {
        color: colors.text,
        fontFamily: typography.familyDisplay,
        fontSize: typography.sizes.sm,
        fontWeight: typography.weights.bold,
        maxWidth: 96,
    },
    botBanner: {
        backgroundColor: colors.surfaceElevated,
        borderColor: colors.warning,
        borderWidth: 1,
        marginHorizontal: spacing.lg,
        padding: 4,
        borderRadius: radius.sm,
        marginBottom: 4,
    },
    botBannerText: {
        color: colors.warning,
        fontSize: 10,
        textAlign: 'center',
    },
    oppWrap: {
        alignItems: 'center',
        gap: 2,
        marginBottom: spacing.xs,
        // Anchor for the absolutely-positioned hint button.
        position: 'relative',
        width: '100%',
    },
    hintCorner: {
        position: 'absolute',
        right: spacing.md,
        top: 0,
        bottom: 0,
        justifyContent: 'center',
    },
    oppLabel: {
        color: colors.textDim,
        fontFamily: typography.familyMono,
        fontSize: 10,
        textTransform: 'uppercase',
        letterSpacing: 1.5,
    },
    gridWrap: {
        // Takes the space between the opponent board and the keyboard, so
        // the keyboard always stays on screen.
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: spacing.xs,
    },
    scrambledBadge: {
        position: 'absolute',
        top: -4,
        alignSelf: 'center',
        paddingHorizontal: spacing.md,
        paddingVertical: 2,
        borderRadius: radius.pill,
        borderWidth: 1,
        borderColor: colors.warning,
        backgroundColor: 'rgba(15,17,21,0.9)',
    },
    scrambledText: {
        color: colors.warning,
        fontSize: typography.sizes.sm,
        fontWeight: typography.weights.black,
        letterSpacing: 3,
    },
    errorText: {
        textAlign: 'center',
        color: colors.danger,
        fontSize: typography.sizes.sm,
        marginBottom: spacing.xs,
    },
    kbWrap: {
        // Breathing room between the last keyboard row and the tab bar.
        paddingBottom: spacing.lg,
    },
    outOfGuesses: {
        fontFamily: typography.familyMono,
        color: colors.textDim,
        fontSize: typography.sizes.xs,
        textAlign: 'center',
        marginBottom: spacing.sm,
    },
}));
