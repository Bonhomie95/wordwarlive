import { useState } from 'react';
import {
    Keyboard,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import { Pressable } from '../../src/components/ui/Pressable';
import { useRouter } from 'expo-router';
import { Button } from '../../src/components/ui/Button';
import { Screen } from '../../src/components/ui/Screen';
import { useAuthStore } from '../../src/store/authStore';
import { checkEmail } from '../../src/api/auth';
import { ApiError } from '../../src/api/client';
import { contactSupport } from '../../src/lib/links';
import { makeThemedStyles, colors } from '../../src/theme/colors';
import { typography, spacing, radius } from '../../src/theme/typography';
import { appAlert } from '../../src/components/ui/AppAlert';

// The one email entry point: ask for the address first, then show a password
// field if it has an account, or send it to sign-up if it doesn't.
export default function Login() {
    const router = useRouter();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    // Set once the address is known to have an email account.
    const [knownEmail, setKnownEmail] = useState<string | null>(null);
    const [checking, setChecking] = useState(false);
    const signInEmail = useAuthStore((s) => s.signInEmail);
    const busy = useAuthStore((s) => s.busy);

    async function onContinue() {
        const address = email.trim();
        if (!/^\S+@\S+\.\S+$/.test(address)) {
            appAlert('Check your email', 'Enter the email address you play with.');
            return;
        }
        // Android: close the keyboard first. A screen that opens while it is up
        // never hears it open, so its KeyboardAvoidingView leaves the form under it.
        const toRegister = () => {
            if (Platform.OS === 'android') Keyboard.dismiss();
            router.push({ pathname: '/(auth)/register', params: { email: address } });
        };
        setChecking(true);
        try {
            const { exists, provider } = await checkEmail(address);
            if (!exists) {
                toRegister();
            } else if (provider === 'google' || provider === 'apple') {
                const via = provider === 'apple' ? 'Apple' : 'Google';
                // Android has no Apple button.
                const how =
                    provider === 'apple' && Platform.OS !== 'ios'
                        ? 'Sign in with Apple works on iPhone and iPad.'
                        : `Go back and tap the ${via} button.`;
                appAlert(`Sign in with ${via}`, `This email's account uses ${via}. ${how}`, [
                    { text: 'Go back', onPress: () => router.back() },
                ]);
            } else {
                setKnownEmail(address);
            }
        } catch (err) {
            if (err instanceof ApiError && err.status === 400) {
                appAlert('Check your email', err.message);
                return;
            }
            // Server busy, rate-limited or offline: let the player say, so the
            // check can never lock anyone out of signing in or signing up.
            appAlert('Have you played before?', "We couldn't check that address just now.", [
                { text: 'Sign in', onPress: () => setKnownEmail(address) },
                {
                    text: "I'm new",
                    onPress: toRegister,
                },
            ]);
        } finally {
            setChecking(false);
        }
    }

    async function onSignIn() {
        if (!knownEmail || !password) {
            appAlert('Missing password', 'Enter your password.');
            return;
        }
        try {
            await signInEmail(knownEmail, password);
        } catch (err) {
            appAlert('Sign-in failed', err instanceof Error ? err.message : 'Try again.');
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
                        <Text style={styles.title} allowFontScaling={false}>
                            {knownEmail ? 'Welcome back' : 'Your email'}
                        </Text>
                        <Text style={styles.subtitle} allowFontScaling={false}>
                            {knownEmail
                                ? 'Enter your password to pick up where you left off.'
                                : "We'll sign you in, or set up your account if you're new."}
                        </Text>

                        <View style={styles.form}>
                            <Field
                                label="Email"
                                value={email}
                                onChangeText={setEmail}
                                autoCapitalize="none"
                                autoComplete="email"
                                keyboardType="email-address"
                                editable={!knownEmail}
                                autoFocus
                                onSubmitEditing={onContinue}
                            />
                            {knownEmail ? (
                                <>
                                    <Field
                                        label="Password"
                                        value={password}
                                        onChangeText={setPassword}
                                        secureTextEntry
                                        autoComplete="password"
                                        autoFocus
                                        onSubmitEditing={onSignIn}
                                    />
                                    <Pressable
                                        onPress={() =>
                                            appAlert(
                                                'Forgot your password?',
                                                'Email support from the address you signed up with and we will reset it for you.',
                                                [
                                                    { text: 'Cancel', style: 'cancel' },
                                                    {
                                                        text: 'Email support',
                                                        onPress: () => contactSupport('WordWar password reset'),
                                                    },
                                                ]
                                            )
                                        }
                                        hitSlop={8}
                                        accessibilityRole="button"
                                        accessibilityLabel="Forgot password"
                                    >
                                        <Text style={styles.forgot} allowFontScaling={false}>
                                            Forgot password?
                                        </Text>
                                    </Pressable>
                                </>
                            ) : null}
                        </View>
                    </View>

                    <View style={styles.actions}>
                        {knownEmail ? (
                            <>
                                <Button label="Sign in" onPress={onSignIn} busy={busy} />
                                <Button
                                    label="Use a different email"
                                    onPress={() => {
                                        setKnownEmail(null);
                                        setPassword('');
                                    }}
                                    variant="ghost"
                                />
                            </>
                        ) : (
                            <>
                                <Button label="Continue" onPress={onContinue} busy={checking} />
                                <Button label="Back" onPress={() => router.back()} variant="ghost" />
                            </>
                        )}
                    </View>
                </ScrollView>
            </KeyboardAvoidingView>
        </Screen>
    );
}

interface FieldProps {
    label: string;
    value: string;
    onChangeText: (s: string) => void;
    secureTextEntry?: boolean;
    autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
    autoComplete?: 'email' | 'password' | 'username' | 'off';
    keyboardType?: 'default' | 'email-address';
    editable?: boolean;
    autoFocus?: boolean;
    onSubmitEditing?: () => void;
}

function Field(p: FieldProps) {
    return (
        <View style={styles.field}>
            <Text style={styles.label} allowFontScaling={false}>{p.label}</Text>
            <TextInput
                value={p.value}
                onChangeText={p.onChangeText}
                autoCorrect={false}
                spellCheck={false}
                style={[styles.input, p.editable === false && styles.locked]}
                autoCapitalize={p.autoCapitalize ?? 'sentences'}
                autoComplete={p.autoComplete}
                secureTextEntry={p.secureTextEntry}
                keyboardType={p.keyboardType}
                editable={p.editable}
                autoFocus={p.autoFocus}
                onSubmitEditing={p.onSubmitEditing}
                returnKeyType={p.onSubmitEditing ? 'go' : undefined}
                placeholderTextColor={colors.textMuted}
            />
        </View>
    );
}

const styles = makeThemedStyles(() => StyleSheet.create({
    kav: { flex: 1, paddingHorizontal: spacing.xl, paddingTop: spacing.lg },
    // Grows to the screen so the actions sit at the bottom, and scrolls when
    // the keyboard leaves too little room (as in register).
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
    locked: { opacity: 0.6 },
    actions: {
        gap: spacing.sm,
        marginBottom: spacing.lg,
    },
    forgot: {
        color: colors.textDim,
        fontFamily: typography.familyMono,
        fontSize: typography.sizes.xs,
        textAlign: 'right',
        textDecorationLine: 'underline',
    },
}));
