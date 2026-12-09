// Is the player's own connection the problem? 'offline' comes from the phone
// (no network, or Android says it has no internet). 'slow' comes from timing a
// ping on the game socket every 10 s: two slow answers in a row (over 1.5 s)
// mean a slow link. An unanswered ping only counts once answers were already
// slow, and a dropped socket clears the notice, so a server outage on a good
// connection is never blamed on the player.

import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useNetworkState } from 'expo-network';
import { getSocket } from '../socket/client';

const PING_EVERY_MS = 10_000;
const SLOW_MS = 1_500;

export type NetworkStatus = 'ok' | 'slow' | 'offline';

export function useNetworkStatus(): NetworkStatus {
    const net = useNetworkState();
    const [slow, setSlow] = useState(false);

    useEffect(() => {
        let strikes = 0;
        let lastSlow = false;
        const ping = () => {
            const socket = getSocket();
            if (!socket?.connected || AppState.currentState !== 'active') {
                // No fresh evidence (and a dropped socket may be our server): stop blaming the network.
                strikes = 0;
                lastSlow = false;
                setSlow(false);
                return;
            }
            const sentAt = Date.now();
            socket.timeout(5_000).emit('net_ping', (err: Error | null) => {
                if (err) {
                    if (lastSlow) strikes++;
                } else {
                    lastSlow = Date.now() - sentAt > SLOW_MS;
                    strikes = lastSlow ? strikes + 1 : 0;
                }
                setSlow(strikes >= 2);
            });
        };
        const timer = setInterval(ping, PING_EVERY_MS);
        return () => clearInterval(timer);
    }, []);

    if (net.isConnected === false || net.isInternetReachable === false) return 'offline';
    return slow ? 'slow' : 'ok';
}
