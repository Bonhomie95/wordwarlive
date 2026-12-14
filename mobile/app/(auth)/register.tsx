import { useState } from 'react';
import {
    KeyboardAvoidingView,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button } from '../../src/components/ui/Button';
import { Screen } from '../../src/components/ui/Screen';
import { LegalConsent } from '../../src/components/ui/LegalConsent';
import { useAuthStore } from '../../src/store/authStore';
import { useGoogleSignIn } from '../../src/auth/googleSignIn';
import { appleSignIn, useAppleAvailable } from '../../src/auth/appleSignIn';
import { makeThemedStyles, colors } from '../../src/theme/colors';
import { typography, spacing, radius } from '../../src/theme/typography';
import { appAlert } from '../../src/components/ui/AppAlert';

export default function Register() {
    const router = useRouter();
    // Arriving from "Continue with email" with an address that has no account yet.
    const params = useLocalSearchParams<{ email?: string }>();
    const [email, setEmail] = useState(params.email ?? '');
    const [password, setPassword] = useState('');
    const [username, setUsername] = useState('');
    const registerEmail = useAuthStore((s) => s.registerEmail);
    const signInGoogle = useAuthStore((s) => s.signInGoogle);
    const signInApple = useAuthStore((s) => s.signInApple);
    const busy = useAuthStore((s) => s.busy);
    const google = useGoogleSignIn();
    // iOS offers Apple next to Google (App Store 4.8); Android is Google only.
    const appleAvailable = useAppleAvailable();
    const [oauthBusy, setOauthBusy] = useState<'google' | 'apple' | null>(null);

    async function onSubmit() {
        if (!email || !password || !username) {
            appAlert('Missing fields', 'Username, email and password are all required.');
            return;
        }
        if (password.length < 8) {
            appAlert('Weak password', 'Use at least 8 characters.');
            return;
        }
        if (!/^[a-zA-Z0-9_]{3,16}$/.test(username)) {
            appAlert(
                'Invalid username',
                'Letters, numbers, and underscores only — 3 to 16 characters.'
            );
            return;
        }
        try {
            await registerEmail(email, password, username);
        } catch (err) {
            appAlert('Registration failed', err instanceof Error ? err.message : 'Try again.');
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
        } catch (err) {
            appAlert('Apple sign-in failed', err instanceof Error ? err.message : 'Try again.');
        } finally {
            setOauthBusy(null);
        }
    }

    return (
        <Screen>
            {/* Pad on Android too: it runs edge-to-edge, where adjustResize no longer
                shrinks the screen, so the keyboard would cover the form. */}
            <KeyboardAvoidingView
                style={styles.kav}
                behavior="padding"
            >
                <ScrollView
                    contentContainerStyle={styles.scroll}
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                >
                    <View style={styles.flex}>
                        <Text style={styles.title} allowFontScaling={false}>Create account</Text>
                        <Text style={styles.subtitle} allowFontScaling={false}>
                            {params.email
                                ? "You're new here. Pick a name and a password to save your progress."
                                : 'Pick a name. You can change cosmetics anytime.'}
                        </Text>

                        <View style={styles.form}>
                            <Field
                                label="Username"
                                value={username}
                                onChangeText={setUsername}
                                autoCapitalize="none"
                                autoFocus={!!params.email}
                            />
                            <Field
                                label="Email"
                                value={email}
                                onChangeText={setEmail}
                                autoCapitalize="none"
                                autoComplete="email"
                                keyboardType="email-address"
                            />
                            <Field
                                label="Password (8+ chars)"
                                value={password}
                                onChangeText={setPassword}
                                secureTextEntry
                                autoComplete="password-new"
                            />
                        </View>
                    </View>

                    <View style={styles.actions}>
                        <Button label="Create account" onPress={onSubmit} busy={busy} />

                        {google.available || appleAvailable ? (
                            <View style={styles.divider}>
                                <View style={styles.dividerLine} />
                                <Text style={styles.dividerText} allowFontScaling={false}>or</Text>
                                <View style={styles.dividerLine} />
                            </View>
                        ) : null}
                        {appleAvailable ? (
                            <AppleAuthentication.AppleAuthenticationButton
                                buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
                                buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE}
                                cornerRadius={radius.md}
                                // The native button has no spinner; dim it while Apple sign-in runs.
                                style={[styles.appleButton, oauthBusy === 'apple' && { opacity: 0.5 }]}
                                onPress={onApple}
                            />
                        ) : null}
                        {google.available ? (
                            <Button
                                label="Continue with Google"
                                onPress={onGoogle}
                                variant="secondary"
                                icon="logo-google"
                                busy={oauthBusy === 'google' || google.inProgress}
                            />
                        ) : null}

                        <LegalConsent />
                        <Button label="Back" onPress={() => router.back()} variant="ghost" />
                    </View>
                </ScrollView>
            </KeyboardAvoidingView>
        </Screen>
    );
}

function Field(p: {
    label: string;
    value: string;
    onChangeText: (s: string) => void;
    secureTextEntry?: boolean;
    autoCapitalize?: 'none' | 'sentences';
    autoComplete?: 'email' | 'password-new' | 'username';
    keyboardType?: 'default' | 'email-address';
    autoFocus?: boolean;
}) {
    return (
        <View style={styles.field}>
            <Text style={styles.label} allowFontScaling={false}>{p.label}</Text>
            <TextInput
                value={p.value}
                onChangeText={p.onChangeText}
                autoCorrect={false}
                spellCheck={false}
                style={styles.input}
                autoCapitalize={p.autoCapitalize ?? 'sentences'}
                autoComplete={p.autoComplete}
                secureTextEntry={p.secureTextEntry}
                keyboardType={p.keyboardType}
                autoFocus={p.autoFocus}
                placeholderTextColor={colors.textMuted}
            />
        </View>
    );
}

const styles = makeThemedStyles(() => StyleSheet.create({
    kav: { flex: 1, paddingHorizontal: spacing.xl, paddingTop: spacing.lg },
    // Grows to the screen so the actions sit at the bottom, and scrolls when
    // the keyboard or a small phone leaves less room than the form needs.
    scroll: { flexGrow: 1 },
    flex: { flex: 1 },
    title: {
        fontFamily: typography.familyDisplay,
        fontSize: typography.sizes.xxl,
        color: colors.text,
        fontWeight: typography.weights.black,
        letterSpacing: 0.5,
    },
    subtitle: {
        fontFamily: typography.familyMono,
        fontSize: typography.sizes.sm,
        color: colors.textDim,
        marginTop: spacing.xs,
    },
    form: {
        marginTop: spacing.xxl,
        gap: spacing.lg,
    },
    field: { gap: spacing.xs },
    label: {
        color: colors.textDim,
        fontFamily: typography.familyMono,
        fontSize: 11,
        textTransform: 'uppercase',
        letterSpacing: 1,
    },
    input: {
        backgroundColor: colors.surfaceElevated,
        color: colors.text,
        height: 52,
        paddingHorizontal: spacing.md,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.border,
        fontFamily: typography.family,
        fontSize: typography.sizes.md,
    },
    actions: { gap: spacing.sm, marginTop: spacing.xl, marginBottom: spacing.lg },
    appleButton: { height: 54, width: '100%' },
    divider: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        marginVertical: spacing.xs,
    },
    dividerLine: {
        flex: 1,
        height: StyleSheet.hairlineWidth,
        backgroundColor: colors.border,
    },
    dividerText: {
        color: colors.textMuted,
        fontFamily: typography.familyMono,
        fontSize: typography.sizes.xs,
        textTransform: 'uppercase',
        letterSpacing: 1,
    },
}));
