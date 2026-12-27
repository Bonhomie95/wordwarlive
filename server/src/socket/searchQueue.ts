// Who is searching for an opponent (Classic and Mystery each have a queue).
//
// A search belongs to the player, not to one connection. When a phone changes
// network or wakes up, its new connection arrives before the server notices the
// old one is dead (up to 15 s), and installed apps (up to 1.0.14) don't ask
// again from the search screen. So a connection closing never ends a search:
// the player is passed over while their phone is silent, and adopt() hands the
// search to their next connection. Until 2026-12-27 the old connection timing
// out deleted the new search, and the app searched forever.
//
// Kept in this process: both players of a match must be on the same node anyway
// (README "Scaling & sticky routing").

import { logger } from '../utils/logger.js';
import { isShuttingDown } from './drain.js';
import { QUIET_MS, matchRegistry } from './matchHandler.js';
import type { AppIOServer, AppSocket } from './server.js';

/** Lower / upper bound of the randomized wait for a bot opponent, ms. */
const BOT_AFTER_MS_MIN = 8_000;
const BOT_AFTER_MS_MAX = 10_000;
/** A search whose phone never comes back is dropped after this long. */
const HOLD_MS = 10 * 60_000;

export interface Search {
    userId: string;
    socketId: string;
    /** NaN until loaded (and in Mystery): never within range of anyone. */
    rankPoints: number;
    enqueuedAt: number; // ms epoch
    botAfterMs: number;
    /** A match is being created for this player right now. */
    starting: boolean;
}

/** Take the app off its search screen. Installed apps leave it only on this
 *  event ("Server is updating — try again in a moment") and ignore it anywhere
 *  else. An `error` event changes nothing there, so the search would go on. */
export function sendHome(io: AppIOServer, socketId: string): void {
    io.to(socketId).emit('server_restarting', { graceMs: 0 });
}

export class SearchQueue {
    private byUser = new Map<string, Search>();

    get size(): number {
        return this.byUser.size;
    }

    /** Play was pressed, or the app asks again after a reconnect: a search that
     *  is already on keeps its waiting time. */
    join(io: AppIOServer, socket: AppSocket): Search {
        const { userId } = socket.data.session;
        let search = this.byUser.get(userId);
        if (!search) {
            search = {
                userId,
                socketId: socket.id,
                rankPoints: NaN,
                enqueuedAt: Date.now(),
                botAfterMs: BOT_AFTER_MS_MIN + Math.floor(Math.random() * (BOT_AFTER_MS_MAX - BOT_AFTER_MS_MIN)),
                starting: false,
            };
            this.byUser.set(userId, search);
        }
        this.move(io, search, socket);
        return search;
    }

    /** Another phone of theirs that was showing this search goes home. (An old
     *  connection of the same phone doesn't hear this any more.) */
    private move(io: AppIOServer, search: Search, socket: AppSocket): void {
        if (search.socketId !== socket.id) sendHome(io, search.socketId);
        search.socketId = socket.id;
    }

    leave(userId: string): void {
        this.byUser.delete(userId);
    }

    /** This search can't go on: end it and take the app off its search screen. */
    drop(io: AppIOServer, search: Search): void {
        if (this.byUser.get(search.userId) !== search) return; // cancelled meanwhile
        this.byUser.delete(search.userId);
        sendHome(io, search.socketId);
    }

    /** The player's app is on a new connection, still on its search screen:
     *  their search goes on there. False if they have none. */
    adopt(io: AppIOServer, socket: AppSocket): boolean {
        const search = this.byUser.get(socket.data.session.userId);
        if (!search) return false;
        this.move(io, search, socket);
        logger.info({ userId: search.userId, waitedMs: Date.now() - search.enqueuedAt }, 'Search moved to a new connection');
        return true;
    }

    /** The app came back and isn't searching (e.g. it was restarted): forget the
     *  search its closed connection left. One on another live phone stays. */
    forgetAbandoned(io: AppIOServer, userId: string): void {
        const search = this.byUser.get(userId);
        if (search && !io.sockets.sockets.has(search.socketId)) this.byUser.delete(userId);
    }

    /** Still searching, their phone is answering, and no match is on or being
     *  created for them another way (friend challenge, private code). */
    isLive(io: AppIOServer, search: Search): boolean {
        const socket = io.sockets.sockets.get(search.socketId);
        return this.byUser.get(search.userId) === search
            && !!socket && Date.now() - (socket.data.heardAt ?? 0) < QUIET_MS
            && !matchRegistry.isBusy(search.userId);
    }

    /** Can be given an opponent now. Ask again after every await. */
    isReady(io: AppIOServer, search: Search): boolean {
        return !search.starting && this.isLive(io, search);
    }

    /** Everyone who can be given an opponent now. */
    ready(io: AppIOServer): Search[] {
        // Apps were told to leave the search screen: start nothing new.
        if (isShuttingDown()) this.byUser.clear();
        for (const s of this.byUser.values()) {
            if (Date.now() - s.enqueuedAt > HOLD_MS && !io.sockets.sockets.has(s.socketId)) this.byUser.delete(s.userId);
        }
        return [...this.byUser.values()].filter((s) => this.isReady(io, s));
    }
}
