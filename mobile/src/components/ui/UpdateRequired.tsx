// Blocking screen over the whole app when the server says this version is
// too old to play (useUpdateRequired). The only way on is the store.

import { Platform, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { Button } from './Button';
import { MonoLabel } from './primitives';
import { openStore } from '../../lib/links';
import { makeThemedStyles, colors } from '../../theme/colors';
import { spacing, radius, typography } from '../../theme/typography';

const STORE = Platform.OS === 'ios' ? 'the App Store' : 'Google Play';

export function UpdateRequired() {
    return (
        <View style={styles.overlay}>
            <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
                <View style={styles.body}>
                    <View style={styles.badge}>
                        <Ionicons name="arrow-up" size={40} color={colors.primary} />
                    </View>
                    <MonoLabel size={11} style={styles.kicker}>
                        UPDATE REQUIRED
                    </MonoLabel>
                    <MonoLabel size={15} style={styles.message}>
                        This version of WordWar is too old to play.
                    </MonoLabel>
                    <MonoLabel size={12} style={styles.detail}>
                        Get the latest version from {STORE} to keep playing. Your account and
                        progress stay as they are.
                    </MonoLabel>
                </View>
                <View style={styles.actions}>
                    <Button label="Update now" onPress={openStore} icon="download-outline" />
                    <MonoLabel size={10} style={styles.version}>
                        {`v${Constants.expoConfig?.version ?? ''}`}
                    </MonoLabel>
                </View>
            </SafeAreaView>
        </View>
    );
}

const styles = makeThemedStyles(() =>
    StyleSheet.create({
        overlay: {
            ...StyleSheet.absoluteFill,
            backgroundColor: colors.bg,
        },
        container: {
            flex: 1,
            paddingHorizontal: spacing.xl,
        },
        body: {
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            gap: spacing.md,
        },
        badge: {
            width: 84,
            height: 84,
            borderRadius: radius.pill,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.primary,
            marginBottom: spacing.sm,
        },
        kicker: {
            color: colors.primary,
            letterSpacing: 2,
        },
        message: {
            color: colors.text,
            textAlign: 'center',
            fontFamily: typography.familyMono,
        },
        detail: {
            color: colors.textDim,
            textAlign: 'center',
            lineHeight: 20,
            marginTop: spacing.xs,
        },
        actions: {
            gap: spacing.md,
            alignItems: 'stretch',
            paddingBottom: spacing.xl,
        },
        version: {
            color: colors.textDim,
            textAlign: 'center',
        },
    })
);
