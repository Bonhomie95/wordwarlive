import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
    FadeIn,
    FadeInDown,
    FadeInUp,
    useAnimatedStyle,
    useSharedValue,
    withDelay,
    withRepeat,
    withSequence,
    withTiming,
    ZoomIn,
} from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import * as AppleAuthentication from 'expo-apple-authentication';
import { Button } from '../../src/components/ui/Button';
import { Screen } from '../../src/components/ui/Screen';
import { Wordmark } from '../../src/components/ui/Wordmark';
import { LegalConsent } from '../../src/components/ui/LegalConsent';
import { MonoLabel } from '../../src/components/ui/primitives';
import { GameplayPreview } from '../../src/components/ui/GameplayPreview';
import { launchFinished } from '../../src/components/ui/LaunchScreen';
import { readLastSignIn, useAuthStore, type LastSignIn } from '../../src/store/authStore';
import type { AuthProvider } from '../../src/types/index';
import { useReducedMotion } from '../../src/hooks/useReducedMotion';
import { useGoogleSignIn } from '../../src/auth/googleSignIn';
import { appleSignIn, useAppleAvailable } from '../../src/auth/appleSignIn';
import { makeThemedStyles, colors } from '../../src/theme/colors';
import { typography, spacing, radius } from '../../src/theme/typography';
import { appAlert } from '../../src/components/ui/AppAlert';

const APP_VERSION = `v${Constants.expoConfig?.version ?? '1.0.0'}`;

/** The action stack rises in step by step once the logo and preview land. */
const rise = (step: number) => FadeInDown.delay(300 + step * 70).duration(450);

export default function Welcome() {
    const router = useRouter();
    const signInAnonymous = useAuthStore((s) => s.signInAnonymous);
    const signInGoogle = useAuthStore((s) => s.signInGoogle);
    const signInApple = useAuthStore((s) => s.signInApple);
    const busy = useAuthStore((s) => s.busy);
    const google = useGoogleSignIn();
    const appleAvailable = useAppleAvailable();
    // Which provider's sign-in is running, so only that button shows busy.
    const [oauthBusy, setOauthBusy] = useState<'google' | 'apple' | null>(null);
    // Apple's sheet can end without a credential (cancel, or Apple's own
    // "Sign Up Not Completed"); point the player at the other ways in.
    const [appleUnfinished, setAppleUnfinished] = useState(false);
    // Who last played here (undefined while reading, null if nobody): a
    // signed-out player is greeted by name and pointed back to the same
    // account instead of starting a fresh one.
    const [last, setLast] = useState<LastSignIn | null | undefined>(undefined);
    // On a cold start the intro covers this screen; hold the entrance until it
    // has faded so the animations are seen rather than played underneath.
    const [introDone, setIntroDone] = useState(false);
    useEffect(() => {
        readLastSignIn().then(setLast);
        launchFinished.then(() => setIntroDone(true));
    }, []);

    // New players are nudged to PLAY NOW; returning ones to the way in they
    // used last time, which also gets a LAST USED tag.
    const target: AuthProvider = last?.provider ?? 'anonymous';
    const way = (provider: AuthProvider, button: ReactNode) => (
        <Nudge on={provider === target}>
            {button}
            {last?.provider === provider ? <LastUsedChip /> : null}
        </Nudge>
    );

    async function onGuest() {
        try {
            await signInAnonymous();
        } catch (err) {
            appAlert('Sign-in failed', err instanceof Error ? err.message : 'Try again.');
        }
    }

    async function onGoogle() {
        if (oauthBusy) return;
        if (!google.available) {
            appAlert('Not configured', 'Google Sign-In env vars are missing.');
            return;
        }
        setOauthBusy('google');
        try {
            const idToken = await google.signIn();
            if (idToken) await signInGoogle(idToken);
        } catch (err) {
            appAlert('Google sign-in failed', err instanceof Error ? err.message : 'Try again.');
        } finally {
            setOauthBusy(null);
        }
    }

    async function onApple() {
        if (oauthBusy) return;
        setOauthBusy('apple');
        try {
            const cred = await appleSignIn();
            if (cred) await signInApple(cred);
            else setAppleUnfinished(true);
        } catch (err) {
            appAlert('Apple sign-in failed', err instanceof Error ? err.message : 'Try again.');
        } finally {
            setOauthBusy(null);
        }
    }

    if (!introDone || last === undefined) return <Screen>{null}</Screen>;

    return (
        <Screen>
            <View style={styles.container}>
                {/* Hero */}
                <Animated.View entering={FadeInUp.duration(500)} style={styles.hero}>
                    <Wordmark size={typography.sizes.display} />
                    <Animated.View entering={FadeIn.delay(250).duration(600)}>
                        <MonoLabel size={13} style={styles.tagline}>
                            {last ? (
                                <>
                                    Welcome back, <Text style={styles.lastName}>{last.username}</Text>
                                </>
                            ) : (
                                '1v1 competitive word game'
                            )}
                        </MonoLabel>
                    </Animated.View>
                </Animated.View>

                {/* A real match on loop, so players see what they're signing up for. */}
                <GameplayPreview />

                {/* Quick play first, then the ways to keep progress: Apple full
                    width (its guidelines), Google and Email side by side so the
                    preview above keeps its room. */}
                <View style={styles.actions}>
                    <Animated.View entering={rise(0)}>
                        {way('anonymous', <Button label="PLAY NOW  ⚡" onPress={onGuest} busy={busy} />)}
                    </Animated.View>
                    <Animated.View entering={rise(1)}>
                        <MonoLabel size={10} style={styles.connecting}>
                            Race a live opponent in seconds
                        </MonoLabel>
                    </Animated.View>

                    <Animated.View entering={rise(2)} style={styles.divider}>
                        <View style={styles.line} />
                        <MonoLabel size={10}>Save progress</MonoLabel>
                        <View style={styles.line} />
                    </Animated.View>

                    {appleAvailable ? (
                        <Animated.View entering={rise(3)}>
                            {way(
                                'apple',
                                <AppleAuthentication.AppleAuthenticationButton
                                    buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
                                    buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE}
                                    cornerRadius={radius.md}
                                    // The native button has no spinner; dim it while Apple sign-in runs.
                                    style={[styles.appleButton, oauthBusy === 'apple' && { opacity: 0.5 }]}
                                    onPress={onApple}
                                />
                            )}
                        </Animated.View>
                    ) : null}
                    {appleUnfinished ? (
                        <Text style={styles.smallLink} allowFontScaling={false}>
                            Apple sign-in didn&apos;t finish. Continue with Google or Email, or play as a guest.
                        </Text>
                    ) : null}
                    <Animated.View entering={rise(4)} style={styles.row}>
                        {google.available ? (
                            <View style={styles.half}>
                                {way(
                                    'google',
                                    <Button
                                        label="Google"
                                        onPress={onGoogle}
                                        variant="secondary"
                                        icon="logo-google"
                                        busy={oauthBusy === 'google' || google.inProgress}
                                    />
                                )}
                            </View>
                        ) : null}
                        <View style={styles.half}>
                            {way(
                                'email',
                                <Button
                                    label="Email"
                                    onPress={() => router.push('/(auth)/login')}
                                    variant="secondary"
                                    icon="mail-outline"
                                />
                            )}
                        </View>
                    </Animated.View>

                    {/* Email covers both: it signs in or sets up a new account. */}
                    <Animated.View entering={rise(5)}>
                        <LegalConsent />
                    </Animated.View>
                </View>

                {/* Footer */}
                <Animated.View entering={FadeIn.delay(800).duration(500)} style={styles.footer}>
                    <View style={styles.versionPill}>
                        <Ionicons name="ellipse" size={7} color={colors.primary} />
                        <MonoLabel size={9}>{APP_VERSION}</MonoLabel>
                    </View>
                </Animated.View>
            </View>
        </Screen>
    );
}

/** A few gentle pulses once the entrance has landed, pointing at one button. */
function Nudge({ on, children }: { on: boolean; children: ReactNode }) {
    const reduced = useReducedMotion();
    const scale = useSharedValue(1);
    useEffect(() => {
        if (!on || reduced) return;
        const beat = withSequence(withTiming(1.04, { duration: 360 }), withTiming(1, { duration: 360 }));
        scale.value = withDelay(1300, withRepeat(beat, 3));
    }, [on, reduced, scale]);
    const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
    return <Animated.View style={style}>{children}</Animated.View>;
}

/** Sits on the top edge of the button the player used last time. */
function LastUsedChip() {
    return (
        <Animated.View
            entering={ZoomIn.delay(1000).springify().damping(12)}
            style={styles.lastUsed}
            pointerEvents="none"
        >
            <Text style={styles.lastUsedText} allowFontScaling={false}>
                LAST USED
            </Text>
        </Animated.View>
    );
}

const styles = makeThemedStyles(() =>
    StyleSheet.create({
        container: {
            flex: 1,
            paddingHorizontal: spacing.xl,
            justifyContent: 'space-between',
        },
        hero: {
            marginTop: spacing.xxl,
            alignItems: 'center',
            gap: spacing.sm,
        },
        tagline: { textAlign: 'center' },
        lastName: { color: colors.text, textTransform: 'none' },
        actions: { gap: spacing.md },
        connecting: { textAlign: 'center', marginTop: -4, marginBottom: spacing.xs },
        divider: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.md,
            marginVertical: spacing.sm,
        },
        line: { flex: 1, height: 1, backgroundColor: colors.border },
        appleButton: { height: 54, width: '100%' },
        row: { flexDirection: 'row', gap: spacing.md },
        half: { flex: 1 },
        lastUsed: {
            position: 'absolute',
            top: -9,
            right: spacing.md,
            backgroundColor: colors.bg,
            borderWidth: 1,
            borderColor: colors.primary,
            borderRadius: radius.pill,
            paddingHorizontal: 8,
            paddingVertical: 2,
        },
        lastUsedText: {
            color: colors.primary,
            fontFamily: typography.familyMono,
            fontSize: 10,
            letterSpacing: 1,
        },
        smallLink: {
            textAlign: 'center',
            color: colors.textDim,
            fontFamily: typography.familyMono,
            fontSize: typography.sizes.sm,
            marginTop: spacing.xs,
        },
        footer: { alignItems: 'center', paddingBottom: spacing.md },
        versionPill: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: radius.pill,
            paddingHorizontal: 12,
            paddingVertical: 5,
        },
    })
);
