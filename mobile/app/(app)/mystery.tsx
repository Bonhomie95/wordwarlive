// Mystery mode lobby. Player submits a word here; tapping FIND OPPONENT
// routes to the SAME matchmaking screen classic uses, with a
// ?mode=mystery query param. From there the matchmaking + match flow is
// identical to classic — same UI, same VS splash, same resume logic.

import { useCallback, useState } from 'react';
import {
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import { Pressable } from '../../src/components/ui/Pressable';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { mysteryApi, type MysterySubmission } from '../../src/api/resources';
import { Button } from '../../src/components/ui/Button';
import { makeThemedStyles, colors } from '../../src/theme/colors';
import { typography, radius, spacing } from '../../src/theme/typography';
import { contentColumn } from '../../src/theme/layout';
import { appAlert } from '../../src/components/ui/AppAlert';

export default function MysteryScreen() {
    const router = useRouter();
    const [word, setWord] = useState('');
    const [pending, setPending] = useState<MysterySubmission | null>(null);
    const [submitting, setSubmitting] = useState(false);

    // On entering the Mystery screen we always start fresh: discard any
    // stale pending submission from a previous visit. A pending word is
    // NOT a resumable thing — a resumable match is handled by the normal
    // match-resume flow. So every time the screen is focused, we withdraw
    // whatever was pending and show the empty submit form.
    const refresh = useCallback(async () => {
        try {
            const r = await mysteryApi.pending();
            if (r.submission) {
                // There's a leftover word — withdraw it so the user gets a
                // clean slate and is asked for a new word.
                await mysteryApi.withdraw();
            }
            setPending(null);
            setWord('');
        } catch {
            // soft fail — worst case the old word shows; not fatal.
        }
    }, []);

    useFocusEffect(
        useCallback(() => {
            refresh();
        }, [refresh])
    );

    async function onSubmitWord() {
        const trimmed = word.trim().toUpperCase();
        if (!trimmed) return;
        setSubmitting(true);
        try {
            const r = await mysteryApi.submit(trimmed);
            if (!r.ok) {
                appAlert('Not accepted', r.error ?? 'Try another word.');
                return;
            }
            setPending(r.submission ?? null);
            setWord('');
        } catch (err) {
            appAlert('Error', err instanceof Error ? err.message : 'Try again.');
        } finally {
            setSubmitting(false);
        }
    }

    /** Route to the shared matchmaking screen with mode=mystery. From
     *  there the unified flow (UI, VS splash, match screen) takes over. */
    function onFindOpponent() {
        if (!pending) return;
        router.push({
            pathname: '/(app)/matchmaking',
            params: { mode: 'mystery' },
        });
    }

    async function onWithdraw() {
        try {
            await mysteryApi.withdraw();
            setPending(null);
        } catch (err) {
            appAlert('Error', err instanceof Error ? err.message : 'Try again.');
        }
    }

    return (
        <SafeAreaView style={styles.safe} edges={['top']}>
            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                style={{ flex: 1 }}
            >
                <ScrollView contentContainerStyle={styles.scroll}>
                    <View style={styles.header}>
                        <Pressable
                            onPress={() => router.back()}
                            hitSlop={12}
                            style={styles.backBtn}
                            accessibilityRole="button"
                            accessibilityLabel="Go back"
                        >
                            <Ionicons name="chevron-back" size={24} color={colors.text} />
                        </Pressable>
                        <View>
                            <Text style={styles.title} allowFontScaling={false}>
                                Mystery Duel
                            </Text>
                            <Text style={styles.subtitle} allowFontScaling={false}>
                                Submit a word. Match someone else who submitted
                                the same length. You race to crack their word
                                while they race to crack yours.
                            </Text>
                        </View>
                    </View>

                    {pending ? (
                        <View style={styles.pendingCard}>
                            <Text style={styles.pendingLabel} allowFontScaling={false}>
                                YOUR WORD
                            </Text>
                            <Text style={styles.pendingWord} allowFontScaling={false}>
                                {pending.word}
                            </Text>
                            <Text style={styles.pendingMeta} allowFontScaling={false}>
                                {pending.wordLength} letters · in the pool
                            </Text>
                            <View style={styles.btnRow}>
                                <Button
                                    label="FIND OPPONENT"
                                    onPress={onFindOpponent}
                                    style={{ flex: 1 }}
                                />
                                <Pressable
                                    onPress={onWithdraw}
                                    accessibilityRole="button"
                                    accessibilityLabel="Withdraw word"
                                    style={({ pressed }) => [
                                        styles.withdrawBtn,
                                        pressed ? { opacity: 0.85 } : null,
                                    ]}
                                >
                                    <Text
                                        style={styles.withdrawText}
                                        allowFontScaling={false}
                                    >
                                        Withdraw
                                    </Text>
                                </Pressable>
                            </View>
                        </View>
                    ) : (
                        <View style={styles.submitCard}>
                            <Text style={styles.submitLabel} allowFontScaling={false}>
                                Your mystery word
                            </Text>
                            <TextInput
                                value={word}
                                onChangeText={setWord}
                                placeholder="e.g. PUZZLE"
                                placeholderTextColor={colors.textMuted}
                                style={styles.input}
                                autoCapitalize="characters"
                                autoCorrect={false}
                                maxLength={10}
                            />
                            <Text style={styles.hint} allowFontScaling={false}>
                                4-10 letters. Must be a real word in our list.
                                Stay family-friendly — gross or slur words get
                                rejected.
                            </Text>
                            <Button
                                label="SUBMIT WORD"
                                onPress={onSubmitWord}
                                busy={submitting}
                                disabled={word.trim().length < 4}
                            />
                        </View>
                    )}

                    <View style={styles.howCard}>
                        <Text style={styles.howTitle} allowFontScaling={false}>
                            How it works
                        </Text>
                        <Text style={styles.howBody} allowFontScaling={false}>
                            1. Submit a word{'\n'}
                            2. We match you with someone who submitted a word of
                            the same length{'\n'}
                            3. You guess their word while they guess yours{'\n'}
                            4. Fastest solver wins
                        </Text>
                    </View>
                </ScrollView>
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}

const styles = makeThemedStyles(() => StyleSheet.create({
    safe: { ...contentColumn, backgroundColor: colors.bg },
    scroll: { padding: spacing.md, paddingBottom: spacing.xxl },
    header: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: spacing.sm,
        marginBottom: spacing.lg,
    },
    backBtn: {
        width: 32,
        height: 32,
        alignItems: 'center',
        justifyContent: 'center',
    },
    title: {
        fontFamily: typography.familyDisplay,
        color: colors.text,
        fontSize: typography.sizes.xl,
        fontWeight: typography.weights.black,
    },
    subtitle: {
        fontFamily: typography.family,
        color: colors.textDim,
        fontSize: typography.sizes.sm,
        marginTop: 2,
        maxWidth: 260,
    },
    submitCard: {
        backgroundColor: colors.surface,
        borderRadius: radius.md,
        padding: spacing.lg,
        gap: spacing.sm,
        borderWidth: 1,
        borderColor: colors.border,
    },
    submitLabel: {
        fontFamily: typography.familyDisplay,
        color: colors.textDim,
        fontSize: typography.sizes.xs,
        fontWeight: typography.weights.bold,
        letterSpacing: 1,
        textTransform: 'uppercase',
    },
    input: {
        fontFamily: typography.familyDisplay,
        backgroundColor: colors.bg,
        borderRadius: radius.sm,
        padding: spacing.md,
        color: colors.text,
        fontSize: typography.sizes.lg,
        fontWeight: typography.weights.bold,
        letterSpacing: 2,
        textAlign: 'center',
        borderWidth: 1,
        borderColor: colors.border,
    },
    hint: {
        fontFamily: typography.family,
        color: colors.textMuted,
        fontSize: typography.sizes.xs,
        marginBottom: spacing.xs,
    },
    pendingCard: {
        backgroundColor: colors.surface,
        borderRadius: radius.md,
        padding: spacing.lg,
        alignItems: 'center',
        gap: spacing.xs,
        borderWidth: 1,
        borderColor: colors.warning,
    },
    pendingLabel: {
        fontFamily: typography.familyDisplay,
        color: colors.textDim,
        fontSize: typography.sizes.xs,
        fontWeight: typography.weights.bold,
        letterSpacing: 1.5,
    },
    pendingWord: {
        fontFamily: typography.familyDisplay,
        color: colors.warning,
        fontSize: 36,
        fontWeight: typography.weights.black,
        letterSpacing: 4,
    },
    pendingMeta: {
        fontFamily: typography.family,
        color: colors.textDim,
        fontSize: typography.sizes.sm,
        marginBottom: spacing.sm,
    },
    btnRow: {
        flexDirection: 'row',
        gap: spacing.sm,
        width: '100%',
    },
    withdrawBtn: {
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
        borderRadius: radius.sm,
        borderWidth: 1,
        borderColor: colors.border,
        justifyContent: 'center',
    },
    withdrawText: {
        fontFamily: typography.familyDisplay,
        color: colors.textDim,
        fontSize: typography.sizes.sm,
        fontWeight: typography.weights.semibold,
    },
    howCard: {
        marginTop: spacing.lg,
        padding: spacing.md,
        backgroundColor: colors.surface,
        borderRadius: radius.sm,
        borderWidth: 1,
        borderColor: colors.border,
    },
    howTitle: {
        fontFamily: typography.familyDisplay,
        color: colors.textDim,
        fontSize: typography.sizes.xs,
        fontWeight: typography.weights.bold,
        textTransform: 'uppercase',
        letterSpacing: 1,
        marginBottom: spacing.xs,
    },
    howBody: {
        fontFamily: typography.family,
        color: colors.textDim,
        fontSize: typography.sizes.sm,
        lineHeight: 22,
    },
}));
