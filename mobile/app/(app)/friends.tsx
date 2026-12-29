// Friends screen.
// - Shows your friend list
// - Tap an online friend to CHALLENGE them to a live match
// - Play with a friend by code: generate + share a code; when they enter it the
//   match starts for both of you and you become friends
// - Invite friends: your permanent 8-character invite code. A new player who
//   enters it (in the same field as match codes, which have 6) becomes your
//   friend, and their next match pays you both coins (server: inviteService)
//
// Live challenge flow: tapping an online friend fires a real-time invite.
// They get a prompt instantly; if they accept, both players drop straight
// into the VS splash + match screen - identical to ranked matchmaking.
// While we wait, a "Waiting for ..." overlay shows, with a Cancel button.

import { useCallback, useState } from 'react';
import {
    ActivityIndicator,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    Share,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import { Modal } from '../../src/components/ui/Modal';
import { Pressable } from '../../src/components/ui/Pressable';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { friendsApi, invitesApi, type FriendInfo, type MyInvite } from '../../src/api/resources';
import { buildInviteMessage, shareText } from '../../src/share/shareResult';
import { registerForPush } from '../../src/lib/notifications';
import { Button } from '../../src/components/ui/Button';
import { RankBadge } from '../../src/components/ui/RankBadge';
import { useGameStore } from '../../src/store/gameStore';
import { colors, makeThemedStyles, type RankTier } from '../../src/theme/colors';
import { typography, radius, spacing } from '../../src/theme/typography';
import { contentColumn } from '../../src/theme/layout';
import { AlertHost, appAlert } from '../../src/components/ui/AppAlert';

export default function FriendsScreen() {
    const router = useRouter();
    const [friends, setFriends] = useState<FriendInfo[]>([]);
    const [redeemCode, setRedeemCode] = useState('');
    const [myCode, setMyCode] = useState<string | null>(null);
    const [invite, setInvite] = useState<MyInvite | null>(null);
    const [busy, setBusy] = useState(false);
    const [challenging, setChallenging] = useState(false);

    const challengeFriend = useGameStore((s) => s.challengeFriend);
    const joinPrivateMatch = useGameStore((s) => s.joinPrivateMatch);
    const cancelChallenge = useGameStore((s) => s.cancelChallenge);
    const pendingChallenge = useGameStore((s) => s.pendingChallenge);

    const load = useCallback(async () => {
        try {
            const r = await friendsApi.list();
            setFriends(r.friends);
        } catch {
            // soft fail
        }
        invitesApi.me().then(setInvite).catch(() => {});
    }, []);

    useFocusEffect(
        useCallback(() => {
            load();
            // Friend challenges reach a backgrounded app via push — this is
            // the moment the permission prompt makes sense to the player.
            registerForPush({ prompt: true }).catch(() => {});
        }, [load])
    );

    async function onGenerateCode() {
        setBusy(true);
        try {
            const r = await friendsApi.createPrivateMatch(null);
            setMyCode(r.code);
        } catch (err) {
            appAlert('Error', err instanceof Error ? err.message : 'Try again.');
        } finally {
            setBusy(false);
        }
    }

    async function onShareCode() {
        if (!myCode) return;
        try {
            await Share.share({
                message: `Play me on WordWar! Open WordWar → Friends → Join a friend and enter ${myCode}`,
            });
        } catch {
            // user cancelled — no-op
        }
    }

    async function onShareInvite() {
        if (invite) await shareText(buildInviteMessage(invite.code, invite.reward), 'invite');
    }

    /** 8 characters: a friend's invite code (match codes have 6). */
    async function onRedeemInvite(code: string) {
        setBusy(true);
        try {
            const r = await invitesApi.redeem(code);
            setRedeemCode('');
            load();
            appAlert(
                'Invite accepted',
                `You and ${r.friendUsername} are now friends. Play your next match and you both get ${invite?.reward ?? 100} coins.`
            );
        } catch (err) {
            appAlert('Could not use that code', err instanceof Error ? err.message : 'Try again.');
        } finally {
            setBusy(false);
        }
    }

    async function onJoin() {
        const code = redeemCode.trim().toUpperCase();
        if (!code) return;
        if (code.length === 8) return onRedeemInvite(code);
        setBusy(true);
        try {
            const r = await joinPrivateMatch(code);
            if (!r.ok) {
                appAlert('Could not join', r.error ?? 'Try again.');
                return;
            }
            setRedeemCode('');
            // match_found arrives next; MatchAutoRouter opens the match.
        } finally {
            setBusy(false);
        }
    }

    /** Tap an online friend -> send them a live challenge. */
    async function onChallengeFriend(f: FriendInfo) {
        if (challenging || pendingChallenge) return;
        if (!f.isOnline) {
            appAlert(
                `${f.username} is offline`,
                'They need the WordWar app open to receive your challenge. Try again when they are online.'
            );
            return;
        }
        setChallenging(true);
        try {
            const ack = await challengeFriend(f.userId, f.username);
            if (!ack.ok) {
                appAlert('Could not challenge', ack.error);
            }
            // On success, pendingChallenge is set in the store and the
            // waiting overlay below appears automatically. When the friend
            // accepts, MatchAutoRouter drops us into the match screen.
        } finally {
            setChallenging(false);
        }
    }

    async function onRemoveFriend(f: FriendInfo) {
        appAlert(
            'Remove friend?',
            `Remove ${f.username} from your friends list.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Remove',
                    style: 'destructive',
                    onPress: async () => {
                        try {
                            await friendsApi.remove(f.userId);
                            await load();
                        } catch (err) {
                            appAlert(
                                'Error',
                                err instanceof Error ? err.message : 'Try again.'
                            );
                        }
                    },
                },
            ]
        );
    }

    return (
        <SafeAreaView style={styles.safe} edges={['top']}>
            {/* Keeps the code field above the keyboard (the invite card pushed it
                down). iOS: automaticallyAdjustKeyboardInsets. Android runs
                edge-to-edge, where adjustResize no longer shrinks the screen,
                so pad by the keyboard and the ScrollView scrolls to the field. */}
            <KeyboardAvoidingView
                style={styles.flex}
                behavior={Platform.OS === 'android' ? 'padding' : undefined}
            >
                <ScrollView
                    contentContainerStyle={styles.scroll}
                    automaticallyAdjustKeyboardInsets
                    keyboardShouldPersistTaps="handled"
                >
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
                        <Text style={styles.title} allowFontScaling={false}>
                            Friends
                        </Text>
                    </View>

                    {/* Invite friends */}
                    {invite && (
                        <View style={styles.card}>
                            <Text style={styles.cardLabel} allowFontScaling={false}>
                                INVITE FRIENDS
                            </Text>
                            <Text style={styles.codeText} allowFontScaling={false} selectable>
                                {invite.code}
                            </Text>
                            <Text style={styles.hint} allowFontScaling={false}>
                                {invite.rewarded < invite.cap
                                    ? `When a new player enters your invite code and plays a match, you both get ${invite.reward} coins. ${invite.rewarded} of ${invite.cap} friends so far.`
                                    : `New players who enter your invite code still get ${invite.reward} coins. You've had the bonus for all ${invite.cap} friends.`}
                            </Text>
                            <Button label="SHARE INVITE" onPress={onShareInvite} icon="share-social" />
                        </View>
                    )}

                    {/* Play with a friend */}
                    <View style={styles.card}>
                        <Text style={styles.cardLabel} allowFontScaling={false}>
                            PLAY WITH A FRIEND
                        </Text>
                        {myCode ? (
                            <>
                                <Text style={styles.codeText} allowFontScaling={false}>
                                    {myCode}
                                </Text>
                                <Text style={styles.hint} allowFontScaling={false}>
                                    Keep WordWar open. The match starts the moment your
                                    friend enters this code, and you become friends.
                                    Expires in 15 minutes.
                                </Text>
                                <Button label="SHARE CODE" onPress={onShareCode} icon="share-social" />
                            </>
                        ) : (
                            <>
                                <Text style={styles.hint} allowFontScaling={false}>
                                    Get a code, send it to a friend, and play them 1v1
                                    as soon as they enter it.
                                </Text>
                                <Button label="GENERATE CODE" onPress={onGenerateCode} busy={busy} />
                            </>
                        )}
                    </View>

                    {/* Join a friend */}
                    <View style={styles.card}>
                        <Text style={styles.cardLabel} allowFontScaling={false}>
                            JOIN A FRIEND
                        </Text>
                        {invite?.canRedeem && (
                            <Text style={styles.hint} allowFontScaling={false}>
                                New here? Enter a friend&apos;s 8-character invite code and you both
                                get {invite.reward} coins after your next match.
                            </Text>
                        )}
                        <TextInput
                            value={redeemCode}
                            onChangeText={setRedeemCode}
                            placeholder="Match or invite code"
                            placeholderTextColor={colors.textMuted}
                            style={styles.input}
                            autoCapitalize="characters"
                            autoCorrect={false}
                            maxLength={8}
                            returnKeyType="go"
                            onSubmitEditing={() => !busy && redeemCode.trim().length >= 4 && onJoin()}
                            accessibilityLabel="Friend's match or invite code"
                        />
                        <Button
                            label={redeemCode.trim().length === 8 ? 'USE INVITE CODE' : 'JOIN MATCH'}
                            onPress={onJoin}
                            busy={busy}
                            disabled={redeemCode.trim().length < 4}
                        />
                    </View>

                    {/* Friend list */}
                    <View style={styles.section}>
                        <Text style={styles.sectionHeader} allowFontScaling={false}>
                            Your friends ({friends.length})
                        </Text>
                        {friends.length === 0 ? (
                            <Text style={styles.empty} allowFontScaling={false}>
                                No friends yet. Play someone with a code above and they&apos;ll show up here.
                            </Text>
                        ) : (
                            <>
                                <Text style={styles.listHint} allowFontScaling={false}>
                                    Tap an online friend to challenge them to a match.
                                </Text>
                                {friends.map((f) => (
                                    <Pressable
                                        key={f.userId}
                                        onPress={() => onChallengeFriend(f)}
                                        disabled={challenging || !!pendingChallenge}
                                        style={({ pressed }) => [
                                            styles.friendRow,
                                            pressed && f.isOnline
                                                ? styles.friendRowPressed
                                                : null,
                                        ]}
                                    >
                                        <RankBadge
                                            tier={f.rankTier as RankTier}
                                            size="sm"
                                        />
                                        <View style={{ flex: 1 }}>
                                            <Text
                                                style={styles.friendName}
                                                allowFontScaling={false}
                                            >
                                                {f.username}
                                            </Text>
                                            <Text
                                                style={styles.friendMeta}
                                                allowFontScaling={false}
                                            >
                                                {f.rankPoints} RP
                                                {f.isOnline ? ' · online' : ' · offline'}
                                            </Text>
                                        </View>
                                        {/* Challenge affordance */}
                                        <View
                                            style={[
                                                styles.challengePill,
                                                f.isOnline
                                                    ? null
                                                    : styles.challengePillOff,
                                            ]}
                                        >
                                            <Ionicons
                                                name="flash"
                                                size={12}
                                                color={
                                                    f.isOnline
                                                        ? colors.bg
                                                        : colors.textMuted
                                                }
                                            />
                                            <Text
                                                style={[
                                                    styles.challengePillText,
                                                    {
                                                        color: f.isOnline
                                                            ? colors.bg
                                                            : colors.textMuted,
                                                    },
                                                ]}
                                                allowFontScaling={false}
                                            >
                                                VS
                                            </Text>
                                        </View>
                                        <Pressable
                                            onPress={() => onRemoveFriend(f)}
                                            hitSlop={12}
                                            accessibilityRole="button"
                                            accessibilityLabel={`Remove ${f.username} from friends`}
                                        >
                                            <Ionicons
                                                name="close-circle"
                                                size={20}
                                                color={colors.textMuted}
                                            />
                                        </Pressable>
                                    </Pressable>
                                ))}
                            </>
                        )}
                    </View>
                </ScrollView>
            </KeyboardAvoidingView>

            {/* Waiting-for-friend overlay. Same spinner-style wait as
                matchmaking; closes itself when the friend accepts (the
                match starts and MatchAutoRouter takes over) or when the
                challenge is declined / cancelled / times out. */}
            <Modal
                visible={!!pendingChallenge}
                transparent
                animationType="fade"
                onRequestClose={() => cancelChallenge()}
            >
                <View style={styles.overlay}>
                    <View style={styles.overlayCard}>
                        <ActivityIndicator color={colors.primary} size="large" />
                        <Text style={styles.overlayTitle} allowFontScaling={false}>
                            Waiting for {pendingChallenge?.friendName ?? 'your friend'}…
                        </Text>
                        <Text style={styles.overlaySub} allowFontScaling={false}>
                            They&apos;ve been sent a challenge. The match starts
                            the moment they accept.
                        </Text>
                        <Button
                            label="Cancel"
                            variant="ghost"
                            onPress={() => cancelChallenge()}
                        />
                    </View>
                </View>
                <AlertHost scoped />
            </Modal>
        </SafeAreaView>
    );
}

const styles = makeThemedStyles(() => StyleSheet.create({
    safe: { ...contentColumn, backgroundColor: colors.bg },
    flex: { flex: 1 },
    scroll: { padding: spacing.md, paddingBottom: spacing.xxl, gap: spacing.md },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        marginBottom: spacing.sm,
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
        fontSize: typography.sizes.xxl,
        fontWeight: typography.weights.black,
    },
    card: {
        backgroundColor: colors.surface,
        borderRadius: radius.md,
        padding: spacing.md,
        gap: spacing.sm,
        borderWidth: 1,
        borderColor: colors.border,
    },
    cardLabel: {
        fontFamily: typography.familyDisplay,
        color: colors.textDim,
        fontSize: typography.sizes.xs,
        fontWeight: typography.weights.bold,
        letterSpacing: 1,
        textTransform: 'uppercase',
    },
    codeText: {
        fontFamily: typography.familyDisplay,
        color: colors.primary,
        fontSize: 32,
        fontWeight: typography.weights.black,
        letterSpacing: 6,
        textAlign: 'center',
        marginVertical: spacing.xs,
    },
    hint: {
        fontFamily: typography.family,
        color: colors.textMuted,
        fontSize: typography.sizes.sm,
        lineHeight: 18,
    },
    input: {
        fontFamily: typography.familyDisplay,
        backgroundColor: colors.bg,
        borderRadius: radius.sm,
        padding: spacing.md,
        color: colors.text,
        fontSize: typography.sizes.lg,
        fontWeight: typography.weights.bold,
        letterSpacing: 3,
        textAlign: 'center',
        borderWidth: 1,
        borderColor: colors.border,
    },
    section: { gap: spacing.xs, marginTop: spacing.sm },
    sectionHeader: {
        fontFamily: typography.familyDisplay,
        color: colors.textDim,
        fontSize: typography.sizes.xs,
        fontWeight: typography.weights.bold,
        letterSpacing: 1.5,
        textTransform: 'uppercase',
        marginBottom: spacing.sm,
    },
    listHint: {
        fontFamily: typography.family,
        color: colors.textMuted,
        fontSize: typography.sizes.xs,
        marginBottom: spacing.xs,
    },
    empty: {
        fontFamily: typography.family,
        color: colors.textMuted,
        fontSize: typography.sizes.sm,
        fontStyle: 'italic',
        paddingVertical: spacing.md,
        textAlign: 'center',
    },
    friendRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        padding: spacing.sm,
        backgroundColor: colors.surface,
        borderRadius: radius.sm,
        borderWidth: 1,
        borderColor: colors.border,
        marginBottom: spacing.xs,
    },
    friendRowPressed: {
        borderColor: colors.primary,
        backgroundColor: colors.surfaceElevated,
    },
    friendName: {
        fontFamily: typography.familyDisplay,
        color: colors.text,
        fontSize: typography.sizes.md,
        fontWeight: typography.weights.semibold,
    },
    friendMeta: {
        fontFamily: typography.family,
        color: colors.textDim,
        fontSize: typography.sizes.xs,
    },
    challengePill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3,
        backgroundColor: colors.primary,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: radius.pill,
    },
    challengePillOff: {
        backgroundColor: colors.surfaceElevated,
        borderWidth: 1,
        borderColor: colors.border,
    },
    challengePillText: {
        fontFamily: typography.familyDisplay,
        fontSize: 11,
        fontWeight: typography.weights.black,
        letterSpacing: 0.5,
    },
    overlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.7)',
        alignItems: 'center',
        justifyContent: 'center',
        padding: spacing.xl,
    },
    overlayCard: {
        backgroundColor: colors.surface,
        borderRadius: radius.lg,
        padding: spacing.xl,
        alignItems: 'center',
        gap: spacing.md,
        borderWidth: 1,
        borderColor: colors.border,
        width: '100%',
    },
    overlayTitle: {
        fontFamily: typography.familyDisplay,
        color: colors.text,
        fontSize: typography.sizes.lg,
        fontWeight: typography.weights.bold,
        textAlign: 'center',
    },
    overlaySub: {
        fontFamily: typography.family,
        color: colors.textDim,
        fontSize: typography.sizes.sm,
        textAlign: 'center',
        lineHeight: 18,
    },
}));
