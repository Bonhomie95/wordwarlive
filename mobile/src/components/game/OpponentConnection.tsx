// Over the opponent's board while their connection is weak or gone (the
// server's opponent_connection; bot matches never send it). Counts down to
// the win the server hands over if they stay away.

import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../theme/colors';
import { radius, spacing, typography } from '../../theme/typography';

export function OpponentConnection({ until }: { until: number }) {
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 250);
        return () => clearInterval(timer);
    }, []);
    const secs = Math.ceil(Math.max(0, until - now) / 1000);
    return (
        <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(200)} style={styles.wrap} pointerEvents="none">
            <View style={styles.pill} accessibilityRole="alert" accessibilityLiveRegion="polite">
                <Ionicons name="cellular-outline" size={12} color="#0F1115" />
                <Text style={styles.text} allowFontScaling={false} numberOfLines={2}>
                    {secs > 0
                        ? `Opponent's connection is weak. If they're not back in ${secs}s, you win.`
                        : 'Waiting for your opponent to reconnect…'}
                </Text>
            </View>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    wrap: {
        position: 'absolute',
        top: 0,
        left: spacing.md,
        right: spacing.md,
        alignItems: 'center',
        zIndex: 10,
    },
    pill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
        paddingHorizontal: spacing.md,
        paddingVertical: 6,
        borderRadius: radius.pill,
        backgroundColor: colors.warning,
        maxWidth: '100%',
    },
    text: {
        fontFamily: typography.familyMonoBold,
        fontSize: 11,
        color: '#0F1115',
        flexShrink: 1,
    },
});
