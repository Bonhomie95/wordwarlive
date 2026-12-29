// A nudge to play the Daily Challenge: now and then it slides in from the top
// of a calm screen (never in a match, a search or while typing), until today's
// is solved. Off with Settings → Reminders. The phone's own reminder is
// planned in reminderPlan.ts.

import { useEffect, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { usePathname, useRouter } from 'expo-router';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { launchFinished } from './LaunchScreen';
import { popupOpen } from './Modal';
import { Pressable } from './Pressable';
import { adOnScreen } from '../../ads';
import { DAILY_LINES, utcDay } from '../../lib/reminderPlan';
import { remindersEnabled } from '../../lib/reminders';
import { track } from '../../observability';
import { useAuthStore } from '../../store/authStore';
import { useGameStore } from '../../store/gameStore';
import { glow } from '../../theme/effects';
import { makeThemedStyles, colors } from '../../theme/colors';
import { radius, spacing, typography } from '../../theme/typography';

const SCREENS = ['/', '/profile', '/leaderboard', '/post-game'];
const NEXT_KEY = 'wordwar.dailyBanner.nextAt';
const SHOW_MS = 8_000;
const HOUR = 3_600_000;
const between = (min: number, max: number) => min + Math.random() * (max - min);

export function DailyBanner() {
    const path = usePathname();
    const calm = useGameStore((s) => s.phase === 'idle' || s.phase === 'finished');
    // Someone who has played, and hasn't solved today's (UTC) word.
    const due = useAuthStore(
        ({ user: u }) => !!u && 'streak' in u && u.wins + u.losses > 0 && u.dailySolvedOn !== utcDay(Date.now())
    );
    // Keyed by screen: leaving one hides the banner.
    // A match result may open with the rank-up celebration (about 5 s): wait for it.
    return calm && due && SCREENS.includes(path) ? <Nudge key={path} from={path === '/post-game' ? 6_000 : 3_000} /> : null;
}

function Nudge({ from }: { from: number }) {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const [line, setLine] = useState<(typeof DAILY_LINES)[number] | null>(null);

    useEffect(() => {
        let live = true;
        let timer: ReturnType<typeof setTimeout>;
        function show() {
            // Nobody would see it now (a prize pop-up, a video ad): try again shortly.
            if (AppState.currentState !== 'active' || popupOpen() || adOnScreen()) {
                timer = setTimeout(show, 2_000);
                return;
            }
            AsyncStorage.setItem(NEXT_KEY, String(Date.now() + between(2, 5) * HOUR)).catch(() => {});
            setLine(DAILY_LINES[Math.floor(Math.random() * DAILY_LINES.length)]!);
            timer = setTimeout(() => setLine(null), SHOW_MS);
        }
        Promise.all([remindersEnabled(), AsyncStorage.getItem(NEXT_KEY), launchFinished])
            .then(([on, nextAt]) => {
                if (live && on && Number(nextAt ?? 0) <= Date.now()) timer = setTimeout(show, between(from, 10_000));
            })
            .catch(() => {});
        return () => {
            live = false;
            clearTimeout(timer);
        };
    }, [from]);

    if (!line) return null;

    // Only the button opens it: the challenge is timed from the moment it opens.
    function onPlay() {
        setLine(null);
        track('daily_reminder', { offer: 'banner' });
        router.navigate('/(app)/daily');
    }

    return (
        <Animated.View
            entering={FadeInUp.duration(320)}
            exiting={FadeOutUp.duration(260)}
            pointerEvents="box-none"
            style={[styles.wrap, { top: insets.top + spacing.sm }]}
        >
            <View style={[styles.card, glow(colors.primary, 16, 0.5)]}>
                <Ionicons name="calendar" size={22} color={colors.primary} />
                <View style={styles.words} accessible accessibilityRole="alert" accessibilityLiveRegion="polite">
                    <Text style={styles.title} allowFontScaling={false}>
                        {line.title}
                    </Text>
                    <Text style={styles.body} allowFontScaling={false}>
                        {line.body}
                    </Text>
                </View>
                <Pressable
                    onPress={onPlay}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Play the Daily Challenge"
                    style={({ pressed }) => [styles.play, pressed ? styles.pressed : null]}
                >
                    <Text style={styles.playText} allowFontScaling={false}>
                        PLAY
                    </Text>
                </Pressable>
                <Pressable
                    onPress={() => setLine(null)}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel="Close"
                    style={({ pressed }) => (pressed ? styles.pressed : null)}
                >
                    <Ionicons name="close" size={20} color={colors.textMuted} />
                </Pressable>
            </View>
        </Animated.View>
    );
}

const styles = makeThemedStyles(() =>
    StyleSheet.create({
        wrap: { position: 'absolute', left: spacing.md, right: spacing.md, alignItems: 'center', zIndex: 40, elevation: 40 },
        card: {
            width: '100%',
            maxWidth: 480,
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.md,
            paddingVertical: spacing.md,
            paddingHorizontal: spacing.md,
            borderRadius: radius.lg,
            borderWidth: 1,
            borderColor: colors.primary,
            backgroundColor: colors.surface,
        },
        words: { flex: 1, gap: 2 },
        title: { color: colors.text, fontFamily: typography.familyDisplay, fontSize: typography.sizes.md },
        body: { color: colors.textDim, fontFamily: typography.family, fontSize: typography.sizes.sm },
        play: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.md, backgroundColor: colors.primary },
        playText: { color: colors.bg, fontFamily: typography.familyDisplay, fontSize: typography.sizes.sm, letterSpacing: 1 },
        pressed: { opacity: 0.7 },
    })
);
