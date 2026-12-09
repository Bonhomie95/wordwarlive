// Small notice at the top of every screen when the player's own connection
// is down or slow, so a bad network isn't mistaken for the game being down.
// It covers the top bar (in a match, the clock), so it shows for a few seconds
// and again every minute while the problem lasts. Taps go through it.

import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNetworkStatus } from '../../hooks/useNetworkStatus';
import { colors } from '../../theme/colors';
import { radius, spacing, typography } from '../../theme/typography';

const SHOW_MS = 6_000;
const REMIND_EVERY_MS = 60_000;

export function NetworkBanner() {
    const status = useNetworkStatus();
    // Keyed so each new problem (or a change between slow and offline) shows at once.
    return status === 'ok' ? null : <Notice key={status} offline={status === 'offline'} />;
}

function Notice({ offline }: { offline: boolean }) {
    const insets = useSafeAreaInsets();
    const [visible, setVisible] = useState(true);

    useEffect(() => {
        let hide = setTimeout(() => setVisible(false), SHOW_MS);
        const remind = setInterval(() => {
            setVisible(true);
            clearTimeout(hide);
            hide = setTimeout(() => setVisible(false), SHOW_MS);
        }, REMIND_EVERY_MS);
        return () => {
            clearInterval(remind);
            clearTimeout(hide);
        };
    }, []);

    if (!visible) return null;
    const fg = offline ? '#FFFFFF' : '#0F1115';
    return (
        <Animated.View
            entering={FadeIn.duration(200)}
            exiting={FadeOut.duration(300)}
            style={[styles.wrap, { top: insets.top + 6 }]}
            pointerEvents="none"
        >
            <View
                style={[styles.pill, { backgroundColor: offline ? colors.danger : colors.warning }]}
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
            >
                <Ionicons name={offline ? 'cloud-offline-outline' : 'cellular-outline'} size={14} color={fg} />
                <Text style={[styles.text, { color: fg }]} allowFontScaling={false} numberOfLines={2}>
                    {offline ? "You're offline. Check your Wi-Fi or mobile data." : 'Your connection is slow. Moves may lag.'}
                </Text>
            </View>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    wrap: {
        position: 'absolute',
        left: spacing.md,
        right: spacing.md,
        alignItems: 'center',
        zIndex: 100,
    },
    pill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
        paddingHorizontal: spacing.md,
        paddingVertical: 6,
        borderRadius: radius.pill,
        maxWidth: '100%',
    },
    text: {
        fontFamily: typography.familyMonoBold,
        fontSize: 11,
        flexShrink: 1,
    },
});
