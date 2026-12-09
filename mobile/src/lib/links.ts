// Single source of truth for external links + support contact. The legal
// pages are served by the API server (server/src/routes/legal.ts), so by
// default they live next to the API; override per environment if you host
// them elsewhere.

import { Linking, Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { apiUrl } from '../api/client';

export const PRIVACY_URL = process.env.EXPO_PUBLIC_PRIVACY_URL ?? `${apiUrl}/legal/privacy`;
export const TERMS_URL = process.env.EXPO_PUBLIC_TERMS_URL ?? `${apiUrl}/legal/terms`;
export const DELETE_ACCOUNT_URL =
    process.env.EXPO_PUBLIC_DELETE_ACCOUNT_URL ?? `${apiUrl}/legal/delete-account`;
export const SUPPORT_EMAIL =
    process.env.EXPO_PUBLIC_SUPPORT_EMAIL ?? 'support@bonhomieinc.dev';

// WordWar's store page: the store app first, the web page if that fails.
const STORE_URLS =
    Platform.OS === 'ios'
        ? ['itms-apps://apps.apple.com/app/id6832551406', 'https://apps.apple.com/app/id6832551406']
        : [
              'market://details?id=dev.bonhomieinc.wordwar',
              'https://play.google.com/store/apps/details?id=dev.bonhomieinc.wordwar',
          ];

/** Open WordWar in the App Store / Google Play (to update it). */
export function openStore(): void {
    Linking.openURL(STORE_URLS[0]!).catch(() => Linking.openURL(STORE_URLS[1]!).catch(() => {}));
}

/** Open a legal page in the in-app browser sheet. */
export function openLegal(url: string): void {
    WebBrowser.openBrowserAsync(url).catch(() => Linking.openURL(url).catch(() => {}));
}

/** Open the mail app addressed to support with a prefilled subject. */
export function contactSupport(subject = 'WordWar support'): void {
    Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}`).catch(
        () => {}
    );
}
