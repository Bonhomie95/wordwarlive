// Socket.io server setup. Authentication happens at handshake — we expect
// `auth: { token: '<jwt>' }` from the client (Socket.io's `io({ auth })`).
// Sockets without a valid token are rejected.

import type { Server as HttpServer } from 'node:http';
import { Server as IOServer, type Socket } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { redis } from '../db/redis.js';
import { env } from '../config/env.js';
import { verifySession, type SessionToken } from '../auth/jwt.js';
import { logger } from '../utils/logger.js';
import type {
    ClientToServerEvents,
    ServerToClientEvents,
} from '../types/index.js';
import { matchmakingHub } from './matchmaking.js';
import { matchRegistry } from './matchHandler.js';
import { mysteryHub } from './mysteryMatchmaking.js';
import { sendHome } from './searchQueue.js';
import { friendChallengeHub } from './friendChallenge.js';
import { getMyPendingSubmission } from '../services/mysteryService.js';
import { markOffline, markOnline, socketIdFor } from './presence.js';
import {
    befriend,
    consumePrivateMatchCode,
    resolvePrivateMatchCode,
} from '../services/friendsService.js';
import { findUserById, getSessionState } from '../services/userService.js';
import { isBlockedEither } from '../services/blocksService.js';
import {
    parse,
    guessSubmitSchema,
    powerUpSchema,
    hintRequestSchema,
    emojiSchema,
    privateJoinSchema,
    friendChallengeSchema,
    friendChallengeRespondSchema,
    challengeSendSchema,
} from './validate.js';
import { isShuttingDown } from './drain.js';

interface SocketData {
    session: SessionToken;
    /** Last packet from this client (a pong every 5 s at least): the match
     *  connection watch reads it. */
    heardAt?: number;
    /** The app sent a command on this connection (see `settle`). */
    spoke?: boolean;
}

export type AppIOServer = IOServer<
    ClientToServerEvents,
    ServerToClientEvents,
    Record<string, never>,
    SocketData
>;

export type AppSocket = Socket<
    ClientToServerEvents,
    ServerToClientEvents,
    Record<string, never>,
    SocketData
>;

export function createSocketServer(http: HttpServer): AppIOServer {
    const io: AppIOServer = new IOServer(http, {
        cors: {
            origin: env.corsOrigins as string | string[],
            credentials: true,
        },
        // Keep the connection light — we don't need binary or large payloads.
        maxHttpBufferSize: 64 * 1024,
        // A ping every 5 s gives every app version a pong to answer, so a match
        // can tell within seconds that a player went quiet (matchHandler's
        // connection watch: weak at 8 s, the win to the opponent at 15 s).
        // A socket silent 10 s after a ping is closed; the app reconnects.
        pingInterval: 5_000,
        pingTimeout: 10_000,
        // Allow long-polling as a fallback for clients on networks that
        // block websocket upgrades.
        transports: ['websocket', 'polling'],
        // Allow upgrading from polling to websocket (default true; explicit
        // for clarity).
        allowUpgrades: true,
    });

    // Redis adapter — lets `io.to(socketId).emit(...)` reach a socket that is
    // connected to a DIFFERENT server instance. This makes presence-driven
    // features (friend challenges, private-match invites) correct across a
    // multi-node deployment. NOTE: the live match RUNTIME (timers, guess
    // handling, in-memory match state) is still node-local, so the load
    // balancer must route a given user consistently to one node (sticky
    // sessions) and matchmaking co-locates a pair on the enqueuing node.
    // See DEPLOYMENT.md "Scaling".
    const pubClient = redis;
    const subClient = redis.duplicate();
    io.adapter(createAdapter(pubClient, subClient));

    // Revocation reaches every node. Validate the current DB version rather than
    // blindly disconnecting newly rotated sessions when delivery is delayed.
    subClient.subscribe('wordwar:session-revoked').catch((err) => logger.error({ err }, 'Revocation subscription failed'));
    subClient.on('message', (channel, userId) => {
        if (channel !== 'wordwar:session-revoked') return;
        void getSessionState(userId).then((state) => {
            for (const socket of io.sockets.sockets.values()) {
                if (socket.data.session.userId !== userId) continue;
                if (state && !state.banned && state.tokenVersion === socket.data.session.tokenVersion) continue;
                socket.emit('session_revoked', { suspended: state?.banned ?? false });
                if (state?.banned) void matchRegistry.handleQuit(io, socket).catch((err) => logger.error({ err }, 'Banned match cleanup failed'));
                socket.disconnect(true);
            }
        }).catch((err) => logger.error({ err }, 'Revocation check failed'));
    });
    io.on('close', () => subClient.disconnect());

    io.use(async (socket, next) => {
        const tok = (socket.handshake.auth as { token?: string } | undefined)
            ?.token;
        if (!tok) return next(new Error('No token'));
        try {
            const session = verifySession(tok);
            // Reject revoked or banned sessions (see requireAuth for rationale).
            const state = await getSessionState(session.userId);
            if (state?.banned) return next(new Error('Account suspended'));
            if (state === null || state.tokenVersion !== session.tokenVersion) {
                return next(new Error('Session expired'));
            }
            if (state.banned) {
                return next(new Error('Account suspended'));
            }
            socket.data.session = session;
            next();
        } catch (err) {
            logger.warn({ err }, 'Socket handshake failed');
            next(new Error('Invalid token'));
        }
    });

    io.on('connection', (socket) => {
        const { userId } = socket.data.session;
        logger.info({ userId }, 'Socket connected');
        socket.data.heardAt = Date.now();
        socket.conn.on('packet', () => { socket.data.heardAt = Date.now(); });
        markOnline(socket.data.session.userId, socket.id).catch(() => {});
        // Invites still waiting for this player (e.g. they opened the app
        // from the challenge notification). A beat later so the app is ready.
        setTimeout(() => {
            if (socket.connected) friendChallengeHub.deliverPending(io, socket);
        }, 1500);

        /** Their search can't go on: end it and take the app off that screen. */
        const giveUp = () => {
            matchmakingHub.queue.leave(userId);
            mysteryHub.queue.leave(userId);
            sendHome(io, socket.id);
        };

        // A connecting app speaks first (match_resume, or a search), except when
        // it reconnects on its search screen: versions up to 1.0.14 just go on
        // waiting there. So give a silent app its search back or send it home,
        // and any app the match that started for it on an older connection;
        // never leave it searching forever. (On the results screen it's silent
        // too, and ignores being sent home.)
        const settle = async (): Promise<void> => {
            if (!socket.connected) return;
            try {
                if (matchRegistry.isBusy(userId)) {
                    if (matchRegistry.isAttached(socket)) return;
                    if ((await matchRegistry.handleResume(io, socket)).ok) logger.info({ userId }, 'Match moved to a new connection');
                    else setTimeout(settle, 1_000); // just starting or just ending: look again
                } else if (!socket.data.spoke && !matchmakingHub.queue.adopt(io, socket) && !mysteryHub.queue.adopt(io, socket)) {
                    logger.info({ userId }, 'Silent app has no search; sent home');
                    giveUp();
                }
            } catch (err) {
                logger.error({ err, userId }, 'Silent reconnect not settled');
                giveUp();
            }
        };
        setTimeout(settle, 4_000); // a first command can take a while on a bad network

        // Fail closed per incoming command, including when Redis revocation
        // delivery was unavailable. A connected socket is not permanent auth.
        // One check at a time, so commands sent together (a Cancel and a new
        // Play flushed after a reconnect) are handled in the order they came.
        let checked = Promise.resolve();
        socket.use((packet, next) => {
            // The connection ping carries nothing and changes nothing: answer it
            // without the DB read, so it times only the player's network.
            if (packet[0] === 'net_ping') return next();
            socket.data.spoke = true;
            checked = checked.then(async () => {
                try {
                    const state = await getSessionState(userId);
                    if (!state || state.banned || state.tokenVersion !== socket.data.session.tokenVersion) {
                        socket.emit('session_revoked', { suspended: state?.banned ?? false });
                        socket.disconnect(true);
                        return next(new Error('Session revoked'));
                    }
                    next();
                } catch {
                    // The app doesn't hear about this error; it would search on for nothing.
                    if (packet[0] === 'queue_join' || packet[0] === 'mystery_queue') giveUp();
                    next(new Error('Auth temporarily unavailable'));
                }
            });
        });
        socket.on('error', (err) => logger.warn({ err }, 'Socket command rejected'));

        socket.on('net_ping', (ack) => {
            if (typeof ack === 'function') ack();
        });

        // One search at a time: the other queue may still hold one whose Cancel
        // was lost with an old connection.
        socket.on('queue_join', () => {
            mysteryHub.queue.leave(userId);
            matchmakingHub.enqueue(io, socket).catch((err) => {
                logger.error({ err }, 'queue_join failed');
                giveUp();
            });
        });

        socket.on('queue_leave', () => {
            matchmakingHub.queue.leave(userId);
        });

        socket.on('guess_submit', (payload, ack) => {
            const data = parse(guessSubmitSchema, payload);
            if (!data) {
                ack({ ok: false, error: 'Invalid guess', errorCode: 'NON_ALPHABETIC' });
                return;
            }
            matchRegistry
                .handleGuess(io, socket, data.guess)
                .then(async (result) => { await matchRegistry.checkpointUser(socket.data.session.userId); ack(result); })
                .catch((err) => {
                    logger.error({ err }, 'guess_submit failed');
                    ack({ ok: false, error: 'Internal error' });
                });
        });

        socket.on('powerup_use', (payload, ack) => {
            const data = parse(powerUpSchema, payload);
            if (!data) {
                ack({ ok: false, error: 'Invalid powerup request' });
                return;
            }
            matchRegistry
                .handlePowerUp(io, socket, data.kind, data.targetGuessIndex ?? null, data.current)
                .then(async (result) => { await matchRegistry.checkpointUser(socket.data.session.userId); ack(result); })
                .catch((err) => {
                    logger.error({ err }, 'powerup_use failed');
                    ack({ ok: false, error: 'Internal error' });
                });
        });

        socket.on('hint_request', (payload, ack) => {
            // A malformed typed row only loses the skip-typed-letters nicety.
            const typed = parse(hintRequestSchema, payload)?.current;
            matchRegistry
                .handleHint(socket, typed)
                .then(async (result) => { await matchRegistry.checkpointUser(socket.data.session.userId); ack(result); })
                .catch((err) => {
                    logger.error({ err }, 'hint_request failed');
                    ack({
                        ok: false,
                        error: 'Internal error',
                        errorCode: 'GAME_NOT_ACTIVE',
                    });
                });
        });

        socket.on('match_resume', (_payload, ack) => {
            matchRegistry
                .handleResume(io, socket)
                .then(async (result) => {
                    // An app that asks this isn't on its search screen.
                    if (!result.ok) for (const hub of [matchmakingHub, mysteryHub]) hub.queue.forgetAbandoned(io, userId);
                    await matchRegistry.checkpointUser(userId);
                    ack(result);
                })
                .catch((err) => {
                    logger.error({ err }, 'match_resume failed');
                    ack({ ok: false, reason: 'Internal error' });
                });
        });

        socket.on('match_quit', (_payload, ack) => {
            matchRegistry
                .handleQuit(io, socket)
                .then(async (result) => { await matchRegistry.checkpointUser(socket.data.session.userId); ack(result); })
                .catch((err) => {
                    logger.error({ err }, 'match_quit failed');
                    ack({ ok: false, reason: 'Internal error' });
                });
        });

        socket.on('emoji_send', (payload) => {
            // No ack — fire and forget. Errors logged only.
            const data = parse(emojiSchema, payload);
            if (!data) return;
            matchRegistry
                .handleEmoji(io, socket, data.emoji)
                .catch((err) => logger.error({ err }, 'emoji_send failed'));
        });

        socket.on('mystery_queue', async (_payload, ack) => {
            try {
                if (isShuttingDown()) {
                    ack({ ok: false, error: 'Server is restarting — try again in a moment.' });
                    return;
                }
                // Still in a live match: show it (as in matchmakingHub.enqueue).
                if (matchRegistry.isInMatch(userId) && (await matchRegistry.handleResume(io, socket)).ok) {
                    ack({ ok: true });
                    return;
                }
                // Require a pending submission first.
                const sub = await getMyPendingSubmission(userId);
                if (!sub) {
                    ack({
                        ok: false,
                        error: 'Submit a mystery word first.',
                    });
                    return;
                }
                matchmakingHub.queue.leave(userId);
                mysteryHub.enqueue(io, socket);
                ack({ ok: true });
            } catch (err) {
                logger.error({ err }, 'mystery_queue failed');
                ack({ ok: false, error: 'Internal error' });
            }
        });

        socket.on('mystery_leave', () => {
            mysteryHub.queue.leave(userId);
        });

        // ─── Friend challenges (live "play with friends") ────────────────
        socket.on('friend_challenge', async (payload, ack) => {
            try {
                const data = parse(friendChallengeSchema, payload);
                if (!data) {
                    ack({ ok: false, error: 'Invalid friend id' });
                    return;
                }
                const friendId = data.friendId;
                const resp = await friendChallengeHub.challenge(
                    io,
                    socket,
                    friendId
                );
                ack(resp);
            } catch (err) {
                logger.error({ err }, 'friend_challenge failed');
                ack({ ok: false, error: 'Internal error' });
            }
        });

        socket.on('friend_challenge_respond', async (payload, ack) => {
            try {
                const data = parse(friendChallengeRespondSchema, payload);
                if (!data) {
                    ack({ ok: false, error: 'Invalid challenge response' });
                    return;
                }
                const resp = await friendChallengeHub.respond(
                    io,
                    socket,
                    data.challengeId,
                    data.accept,
                    data.word
                );
                ack(resp);
            } catch (err) {
                logger.error({ err }, 'friend_challenge_respond failed');
                ack({ ok: false, error: 'Internal error' });
            }
        });

        socket.on('challenge_send', async (payload, ack) => {
            try {
                const data = parse(challengeSendSchema, payload);
                if (!data) {
                    ack({ ok: false, error: 'Invalid challenge' });
                    return;
                }
                ack(await friendChallengeHub.challenge(io, socket, data.targetId, { mode: data.mode, word: data.word }));
            } catch (err) {
                logger.error({ err }, 'challenge_send failed');
                ack({ ok: false, error: 'Internal error' });
            }
        });

        socket.on('friend_challenge_cancel', () => {
            friendChallengeHub.cancel(io, socket);
        });

        socket.on('private_join', async (payload, ack) => {
            try {
                const data = parse(privateJoinSchema, payload);
                if (!data) return ack({ ok: false, error: 'Missing code' });
                const code = data.code.toUpperCase();

                const resolved = await resolvePrivateMatchCode(code);
                if (!resolved) {
                    return ack({ ok: false, error: 'Invalid or expired code.' });
                }
                if (resolved.hostId === socket.data.session.userId) {
                    return ack({ ok: false, error: "That's your own code." });
                }
                if (await isBlockedEither(resolved.hostId, socket.data.session.userId)) {
                    return ack({ ok: false, error: 'You cannot join this match.' });
                }

                const hostSocketId = await socketIdFor(resolved.hostId);
                if (!hostSocketId) {
                    return ack({
                        ok: false,
                        error: "Your friend isn't in WordWar right now. Ask them to keep the app open, then try again.",
                    });
                }
                // Both sockets must be on this node (node-local match runtime).
                if (!io.sockets.sockets.has(hostSocketId)) {
                    return ack({
                        ok: false,
                        error: 'The host is on a different game server. Ask them to create a new code and retry.',
                    });
                }

                const [host, joiner] = await Promise.all([
                    findUserById(resolved.hostId),
                    findUserById(socket.data.session.userId),
                ]);
                if (!host || !joiner) {
                    return ack({ ok: false, error: 'User not found.' });
                }

                await consumePrivateMatchCode(code);
                await matchRegistry.startMatch(io, {
                    p1SocketId: hostSocketId,
                    p2SocketId: socket.id,
                    p1UserId: host.id,
                    p2UserId: joiner.id,
                    p1IsBot: false,
                    p2IsBot: false,
                    wordLength: resolved.wordLength,
                    unranked: true,
                    mode: 'classic',
                });
                // Playing by code also makes you friends, so next time you
                // can challenge each other straight from the list.
                befriend(host.id, joiner.id).catch((err) =>
                    logger.warn({ err }, 'befriend after private match failed')
                );
                ack({ ok: true });
            } catch (err) {
                logger.error({ err }, 'private_join failed');
                ack({ ok: false, error: 'Internal error' });
            }
        });

        socket.on('disconnect', (reason) => {
            // Doesn't end their search: see searchQueue.
            logger.info({ userId, reason }, 'Socket disconnected');
            markOffline(socket.id).catch(() => {});
            friendChallengeHub
                .handleDisconnect(io, socket)
                .catch((err) => logger.error({ err }, 'friend challenge disconnect cleanup failed'));
            matchRegistry.handleDisconnect(io, socket).catch((err) => {
                logger.error({ err }, 'disconnect cleanup failed');
            });
        });
    });

    return io;
}
