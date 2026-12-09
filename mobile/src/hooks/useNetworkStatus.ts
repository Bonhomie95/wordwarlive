// Is the player's own connection the problem? 'offline': the phone has no
// network, or says the internet is unreachable while our game socket is down
// too (Android's reachability needs Google's connectivity probe, which some
// networks block while the internet works). 'slow': a ping on the game socket
// every 10 s; two slow answers in a row (over 1.5 s) mean a slow link. An
// unanswered ping only counts once answers were already slow, and a dropped
// socket clears the notice, so a server outage on a good connection is never
// blamed on the player.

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
    const [socketUp, setSocketUp] = useState(true);

    useEffect(() => {
        let strikes = 0;
        let lastSlow = false;
        const ping = () => {
            const socket = getSocket();
            const active = AppState.currentState === 'active';
            if (active) setSocketUp(!!socket?.connected);
            if (!socket?.connected || !active) {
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

    if (net.isConnected === false || (net.isInternetReachable === false && !socketUp)) return 'offline';
    return slow ? 'slow' : 'ok';
}
