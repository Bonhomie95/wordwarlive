// Asks the server at launch and on every return to the foreground whether
// this app version is too old to play (GET /api/app/status; the floor is the
// server's MIN_IOS_VERSION / MIN_ANDROID_VERSION). A failed check never
// blocks: the last answer stands.

import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import Constants from 'expo-constants';
import { apiRequest } from '../api/client';

const VERSION = Constants.expoConfig?.version ?? '';

export function useUpdateRequired(): boolean {
    const [required, setRequired] = useState(false);
    useEffect(() => {
        const check = () => {
            apiRequest<{ updateRequired?: boolean }>(
                `/api/app/status?platform=${Platform.OS}&version=${encodeURIComponent(VERSION)}`,
                { auth: false, retries: 0 }
            )
                .then((r) => setRequired(r.updateRequired === true))
                .catch(() => {});
        };
        check();
        const sub = AppState.addEventListener('change', (state) => {
            if (state === 'active') check();
        });
        return () => sub.remove();
    }, []);
    return required;
}
