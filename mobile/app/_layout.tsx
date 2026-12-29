// Root layout. Hydrates the auth store from secure storage on mount, then
// gates the (auth) and (app) groups based on token presence. Expo Router's
// Redirect component handles the bounce.

import { ReducedMotionConfig, ReduceMotion } from 'react-native-reanimated';
import { useReducedMotion } from '../src/hooks/useReducedMotion';
import { useCallback, useEffect, useState } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import {
    useFonts,
    SpaceGrotesk_500Medium,
    SpaceGrotesk_600SemiBold,
    SpaceGrotesk_700Bold,
} from '@expo-google-fonts/space-grotesk';
import { SpaceMono_400Regular, SpaceMono_700Bold } from '@expo-google-fonts/space-mono';
import { useAuthStore } from '../src/store/authStore';
import { challengeWasShown, useGameStore } from '../src/store/gameStore';
import { initAds } from '../src/ads';
import { initIap, reconcilePurchases } from '../src/iap';
import { ErrorBoundary } from '../src/components/ErrorBoundary';
import { initObservability, track } from '../src/observability';
import { restoreHapticsPref } from '../src/lib/haptics';
import { restoreSoundPref } from '../src/lib/sound';
import { registerForPush, onNotificationResponse } from '../src/lib/notifications';
import { colors, useThemeStore, type ThemeId } from '../src/theme/colors';
import { AlertHost, appAlert } from '../src/components/ui/AppAlert';
import { RewardToastHost } from '../src/components/ui/RewardToast';
import { launchFinished, LaunchScreen } from '../src/components/ui/LaunchScreen';
import { UpdateRequired } from '../src/components/ui/UpdateRequired';
import { NetworkBanner } from '../src/components/ui/NetworkBanner';
import { useUpdateRequired } from '../src/hooks/useUpdateRequired';
import { disconnectSocket } from '../src/socket/client';

// The launch intro hides the native splash once it's on screen (seamless
// hand-over); the timeout is a safety net if that render never happens.
SplashScreen.preventAutoHideAsync().catch(() => {});
setTimeout(() => SplashScreen.hideAsync().catch(() => {}), 4000);

const THEME_STORAGE_KEY = 'wordwar.theme';

function useAuthGate(blocked: boolean) {
    const router = useRouter();
    const segments = useSegments();
    const hydrated = useAuthStore((s) => s.hydrated);
    const token = useAuthStore((s) => s.token);
    const suspended = useAuthStore((s) => s.suspended);

    useEffect(() => {
        if (!hydrated || blocked) return;
        // `segments` is a typed tuple whose length varies with the generated
        // route types; read it as a plain string[] so deeper indices typecheck.
        const segs = segments as readonly string[];
        // A suspended account is corralled onto the suspended screen and kept
        // out of both the app and the normal auth flow, regardless of token.
        if (suspended) {
            if (segs[1] !== 'suspended') {
                router.replace('/(auth)/suspended');
            }
            return;
        }
        const inAuthGroup = segs[0] === '(auth)';
        if (!token && !inAuthGroup) {
            router.replace('/(auth)/welcome');
        } else if (token && inAuthGroup) {
            router.replace('/(app)');
        }
    }, [hydrated, blocked, token, suspended, segments, router]);
}

export default function RootLayout() {
    const router = useRouter();
    const reducedMotion = useReducedMotion();
    const [fontsLoaded] = useFonts({
        SpaceGrotesk_500Medium,
        SpaceGrotesk_600SemiBold,
        SpaceGrotesk_700Bold,
        SpaceMono_400Regular,
        SpaceMono_700Bold,
    });
    const hydrate = useAuthStore((s) => s.hydrate);
    const hydrated = useAuthStore((s) => s.hydrated);
    const token = useAuthStore((s) => s.token);
    const connectPersistent = useGameStore((s) => s.connectPersistent);
    // Subscribe to theme bump so root + children re-render when the theme
    // changes. We never read the bump value — we just want the re-render.
    useThemeStore((s) => s.bump);
    const applyTheme = useThemeStore((s) => s.applyTheme);
    // When the server says this version is too old, the update screen
    // replaces the whole app: no screens, popups, socket or push routing.
    const updateRequired = useUpdateRequired();

    useEffect(() => {
        initObservability();
        hydrate();
        restoreHapticsPref();
        restoreSoundPref();
        // Restore saved theme — persisted across app launches via SecureStore.
        SecureStore.getItemAsync(THEME_STORAGE_KEY)
            .then((stored) => {
                if (stored) applyTheme(stored as ThemeId);
            })
            .catch(() => {});
        initAds().catch(() => {});
        // Open the billing connection so the store is ready by the time the
        // user reaches the shop (no-op in Expo Go / on the simulator).
        initIap().catch(() => {});
    }, [hydrate, applyTheme]);

    // Open the persistent socket as soon as we have a token. This keeps a
    // live connection for the whole session so friend challenges can reach
    // the player even when they're idle on the home screen. Also register
    // this device for push so challenges reach a backgrounded app.
    useEffect(() => {
        if (updateRequired) {
            disconnectSocket();
            return;
        }
        if (token) {
            connectPersistent(token);
            // Silent: registers only if permission is already granted. The
            // prompt itself is shown in context on the Friends screen.
            registerForPush({ prompt: false }).catch(() => {});
            // Fulfil anything the store still holds for this account (an
            // interrupted purchase, a non-consumable to restore). Idempotent.
            reconcilePurchases().then((count) => {
                if (count > 0) return useAuthStore.getState().refreshMe();
            }).catch(() => {});
        }
    }, [token, connectPersistent, updateRequired]);

    // Tapping a Daily Challenge reminder opens it, unless a match or a search
    // is on. Tapping a challenge push routes the player to the app; the server
    // re-sends a still-open invite when the app connects. If none shows up,
    // it lapsed while the app was closed: offer to challenge them back.
    useEffect(() => {
        if (updateRequired) return;
        const unsub = onNotificationResponse(async (data) => {
            await launchFinished; // the tap may have opened the app: no screens to go to before this
            if (data.type === 'reminder' && String(data.kind).startsWith('daily')) {
                if (!['idle', 'finished'].includes(useGameStore.getState().phase)) return;
                track('daily_reminder', { offer: 'alert' });
                router.navigate('/(app)/daily');
                return;
            }
            if (data.type !== 'friend_challenge') return;
            router.navigate('/(app)');
            const id = String(data.challengeId ?? '');
            const fromId = String(data.fromUserId ?? '');
            const from = String(data.fromUsername ?? 'Your challenger');
            setTimeout(() => {
                const game = useGameStore.getState();
                if (!fromId || challengeWasShown(id) || game.phase !== 'idle') return;
                appAlert('Challenge expired', `${from}'s challenge timed out. Challenge them back?`, [
                    { text: 'Not now', style: 'cancel' },
                    {
                        text: 'Challenge',
                        onPress: () => {
                            void game.sendChallenge(fromId, from, 'classic').then((r) => {
                                if (!r.ok) appAlert('WordWar', r.error, [{ text: 'OK' }]);
                            });
                        },
                    },
                ]);
            }, 5000);
        });
        return unsub;
    }, [router, updateRequired]);

    useAuthGate(updateRequired);

    const ready = hydrated && fontsLoaded;
    const [launchDone, setLaunchDone] = useState(false);
    const onLaunchDone = useCallback(() => setLaunchDone(true), []);

    return (
        <ErrorBoundary>
            <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
                <SafeAreaProvider>
                    <ReducedMotionConfig mode={reducedMotion ? ReduceMotion.Always : ReduceMotion.System} />
                    <StatusBar style="light" />
                    {ready && !updateRequired ? (
                        <Stack
                            screenOptions={{
                                headerShown: false,
                                contentStyle: { backgroundColor: colors.bg },
                                animation: reducedMotion ? 'none' : 'fade',
                            }}
                        >
                            <Stack.Screen name="(auth)" />
                            <Stack.Screen name="(app)" />
                        </Stack>
                    ) : null}
                    {ready && !updateRequired ? <AlertHost /> : null}
                    {ready && !updateRequired ? <RewardToastHost /> : null}
                    {ready && updateRequired ? <UpdateRequired /> : null}
                    {ready ? <NetworkBanner /> : null}
                    {/* Branded intro over the app while it loads underneath. */}
                    {!launchDone ? (
                        <LaunchScreen ready={ready} fontsReady={fontsLoaded} onDone={onLaunchDone} />
                    ) : null}
                </SafeAreaProvider>
            </GestureHandlerRootView>
        </ErrorBoundary>
    );
}
