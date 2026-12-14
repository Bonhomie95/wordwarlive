// Invite reward. Every player has a permanent 8-character invite code
// (private-match codes have 6, so the app can tell them apart). A player in
// their first week can enter one friend's code (which also makes them
// friends); the next match they really play (at least one guess, no quit)
// pays both INVITE_REWARD coins. An inviter is paid for at most INVITER_CAP
// friends, which bounds farming with throwaway guest accounts.

import { randomBytes } from 'node:crypto';
import { col, registerIndexes } from '../db/mongo.js';
import { logger } from '../utils/logger.js';
import { isBlockedEither } from './blocksService.js';
import { grantCoins } from './coinsService.js';
import { befriend } from './friendsService.js';
import { sendPushToUser } from './pushService.js';

export const INVITE_REWARD = 100;
export const INVITER_CAP = 10;
const REDEEM_WINDOW_MS = 7 * 86_400_000;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I

registerIndexes('users', [
    { key: { invite_code: 1 }, unique: true, partialFilterExpression: { invite_code: { $type: 'string' } } },
]);

interface InviteFields {
    id: string;
    username: string;
    created_at: Date;
    invite_code?: string;
    referred_by?: string;
    referred_at?: Date;
    invite_paid?: boolean;
    invites_rewarded?: number;
}
const users = () => col<InviteFields>('users');

const newCode = () => [...randomBytes(8)].map((b) => ALPHABET[b % ALPHABET.length]).join('');

export interface MyInvite {
    code: string;
    reward: number;
    /** Friends who joined and finished a match, as far as the cap pays. */
    rewarded: number;
    cap: number;
    /** May still enter a friend's code (first week, none entered yet). */
    canRedeem: boolean;
}

/** The player's invite code, created on first use, and where they stand. */
export async function myInvite(userId: string): Promise<MyInvite> {
    const read = () => users().findOne(
        { id: userId },
        { projection: { _id: 0, invite_code: 1, created_at: 1, referred_by: 1, invites_rewarded: 1 } }
    );
    let u = await read();
    for (let i = 0; u && !u.invite_code && i < 5; i++) {
        try {
            await users().updateOne({ id: userId, invite_code: { $exists: false } }, { $set: { invite_code: newCode() } });
        } catch (err) {
            if ((err as { code?: number }).code !== 11000) throw err; // another player has that code: draw again
        }
        u = await read();
    }
    if (!u?.invite_code) throw new Error('Could not create an invite code');
    return {
        code: u.invite_code,
        reward: INVITE_REWARD,
        rewarded: u.invites_rewarded ?? 0,
        cap: INVITER_CAP,
        canRedeem: !u.referred_by && Date.now() - u.created_at.getTime() <= REDEEM_WINDOW_MS,
    };
}

export type RedeemResult = { ok: true; friendUsername: string } | { ok: false; error: string };

/** Enter a friend's invite code: once, in the first week of the account. */
export async function redeemInvite(userId: string, rawCode: string): Promise<RedeemResult> {
    const code = rawCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{8}$/.test(code)) return { ok: false, error: 'Invite codes have 8 letters and numbers.' };
    const [me, inviter] = await Promise.all([
        users().findOne({ id: userId }, { projection: { _id: 0, created_at: 1, referred_by: 1 } }),
        users().findOne({ invite_code: code }, { projection: { _id: 0, id: 1, username: 1, referred_by: 1 } }),
    ]);
    if (!me) return { ok: false, error: 'Account not found.' };
    if (me.referred_by) return { ok: false, error: 'You already entered an invite code.' };
    if (Date.now() - me.created_at.getTime() > REDEEM_WINDOW_MS) {
        return { ok: false, error: 'Invite codes are for players in their first week.' };
    }
    if (!inviter) return { ok: false, error: 'No player has that code.' };
    if (inviter.id === userId) return { ok: false, error: "That's your own code." };
    // Two new accounts can't pay each other, and a block stays a block.
    if (inviter.referred_by === userId || (await isBlockedEither(inviter.id, userId))) {
        return { ok: false, error: "That code can't be used." };
    }
    const set = await users().updateOne(
        { id: userId, referred_by: { $exists: false } },
        { $set: { referred_by: inviter.id, referred_at: new Date() } }
    );
    if (!set.modifiedCount) return { ok: false, error: 'You already entered an invite code.' };
    await befriend(inviter.id, userId);
    logger.info({ inviter: inviter.id, invitee: userId }, 'invite code redeemed');
    return { ok: true, friendUsername: inviter.username };
}

/** After a match the player really played: pay their invite, once. */
export async function payInviteIfDue(userId: string): Promise<void> {
    const me = await users().findOneAndUpdate(
        { id: userId, referred_by: { $type: 'string' }, invite_paid: { $ne: true } },
        { $set: { invite_paid: true } },
        { projection: { _id: 0, username: 1, referred_by: 1 } }
    );
    const inviterId = me?.referred_by;
    if (!inviterId) return;
    await grantCoins({ userId, amount: INVITE_REWARD, source: 'invite_reward', metadata: { inviter: inviterId } });
    void sendPushToUser(userId, {
        title: `🎁 Invite bonus: +${INVITE_REWARD} coins`,
        body: 'Thanks for joining your friend on WordWar. Your friend got coins too.',
        data: { type: 'invite_reward' },
    }).catch(() => {});

    const inviter = await users().findOneAndUpdate(
        { id: inviterId, invites_rewarded: { $not: { $gte: INVITER_CAP } } },
        { $inc: { invites_rewarded: 1 } },
        { projection: { _id: 0, id: 1 } }
    );
    logger.info({ invitee: userId, inviter: inviterId, inviterPaid: !!inviter }, 'invite reward paid');
    if (!inviter) return; // inviter at the cap, or their account is gone
    await grantCoins({ userId: inviterId, amount: INVITE_REWARD, source: 'invite_reward', metadata: { invitee: userId } });
    void sendPushToUser(inviterId, {
        title: `🎉 Invite bonus: +${INVITE_REWARD} coins`,
        body: `${me.username} joined with your invite code and finished a match.`,
        data: { type: 'invite_reward' },
    }).catch(() => {});
}
