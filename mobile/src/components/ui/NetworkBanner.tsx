// Small notice at the top of every screen when the player's own connection
// is down or slow, so a bad network isn't mistaken for the game being down.
// Taps go through it.

import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNetworkStatus } from '../../hooks/useNetworkStatus';
import { colors } from '../../theme/colors';
import { radius, spacing, typography } from '../../theme/typography';

export function NetworkBanner() {
    const status = useNetworkStatus();
    const insets = useSafeAreaInsets();
    if (status === 'ok') return null;
    const offline = status === 'offline';
    const fg = offline ? '#FFFFFF' : '#0F1115';
    return (
        <View style={[styles.wrap, { top: insets.top + 6 }]} pointerEvents="none">
            <View
                style={[styles.pill, { backgroundColor: offline ? colors.danger : colors.warning }]}
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
            >
                <Ionicons name={offline ? 'cloud-offline-outline' : 'cellular-outline'} size={14} color={fg} />
                <Text style={[styles.text, { color: fg }]} allowFontScaling={false} numberOfLines={1}>
                    {offline
                        ? "You're offline. Check your Wi-Fi or mobile data."
                        : 'Your internet connection is slow. Moves may lag.'}
                </Text>
            </View>
        </View>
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
