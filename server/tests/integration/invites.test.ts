// Invite reward: a permanent code per player; a first-week player enters a
// friend's code once; both get coins when the invitee next really plays a
// match (a guess, no quit); inviters are paid for at most INVITER_CAP friends.
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { hasDb, useDb } from './db';

/** socket.io stand-in: these socket ids are connected to this node; emits go nowhere. */
const fakeIo = (...socketIds: string[]) => ({
    sockets: { sockets: new Map(socketIds.map((id) => [id, {}])) },
    to: () => ({ emit: () => {} }),
}) as any;

describe.skipIf(!hasDb)('invite reward', () => {
    useDb();

    const load = async () => {
        const { col } = await import('../../src/db/mongo.js');
        const { createUser } = await import('../../src/services/userService.js');
        const invites = await import('../../src/services/inviteService.js');
        const user = async (daysOld = 0) => {
            const u = await createUser({ username: `inv_${randomUUID().slice(0, 8)}`, provider: 'anonymous', subject: randomUUID() });
            if (daysOld) await col('users').updateOne({ id: u.id }, { $set: { created_at: new Date(Date.now() - daysOld * 86_400_000) } });
            return u;
        };
        const coins = async (id: string) => (await col<{ coins: number }>('users').findOne({ id }))!.coins;
        return { col, user, coins, ...invites };
    };

    it('gives each player one code and lets a first-week player enter a friend’s code once', async () => {
        const { col, user, myInvite, redeemInvite } = await load();
        const inviter = await user();
        const friend = await user();
        const veteran = await user(8);

        const mine = await myInvite(inviter.id);
        expect(mine.code).toMatch(/^[A-Z2-9]{8}$/);
        expect((await myInvite(inviter.id)).code).toBe(mine.code);
        expect(mine).toMatchObject({ reward: 100, rewarded: 0, cap: 10, canRedeem: true });

        expect(await redeemInvite(inviter.id, mine.code)).toEqual({ ok: false, error: "That's your own code." });
        expect(await redeemInvite(friend.id, 'ZZZZZZZZ')).toEqual({ ok: false, error: 'No player has that code.' });
        expect((await redeemInvite(friend.id, 'ABC123')).ok).toBe(false); // a 6-character match code
        expect(await redeemInvite(veteran.id, mine.code)).toEqual({ ok: false, error: 'Invite codes are for players in their first week.' });

        expect(await redeemInvite(friend.id, ` ${mine.code.toLowerCase()} `)).toEqual({ ok: true, friendUsername: inviter.username });
        expect(await col('friendships').countDocuments({ user_id: friend.id, friend_id: inviter.id })).toBe(1);
        expect(await redeemInvite(friend.id, mine.code)).toEqual({ ok: false, error: 'You already entered an invite code.' });
        expect((await myInvite(friend.id)).canRedeem).toBe(false);

        // Two new accounts can't pay each other.
        expect(await redeemInvite(inviter.id, (await myInvite(friend.id)).code)).toEqual({ ok: false, error: "That code can't be used." });
    });

    it('pays both once when the invitee finishes a match, and the inviter only up to the cap', async () => {
        const { col, user, coins, myInvite, redeemInvite, payInviteIfDue } = await load();
        const inviter = await user();
        const { code } = await myInvite(inviter.id);
        const a = await user();
        const b = await user();
        await redeemInvite(a.id, code);
        await redeemInvite(b.id, code);

        await payInviteIfDue(a.id);
        await payInviteIfDue(a.id); // only once
        expect(await coins(a.id)).toBe(a.coins + 100);
        expect(await coins(inviter.id)).toBe(inviter.coins + 100);
        expect((await myInvite(inviter.id)).rewarded).toBe(1);

        await col('users').updateOne({ id: inviter.id }, { $set: { invites_rewarded: 10 } });
        await payInviteIfDue(b.id);
        expect(await coins(b.id)).toBe(b.coins + 100); // the invitee is still paid
        expect(await coins(inviter.id)).toBe(inviter.coins + 100); // the inviter is at the cap

        const stranger = await user();
        await payInviteIfDue(stranger.id); // no code entered: nothing
        expect(await coins(stranger.id)).toBe(stranger.coins);
    });

    it('pays after a match the invitee played, not one they quit or sat out', async () => {
        const { col, user, coins, myInvite, redeemInvite } = await load();
        const { matchRegistry } = await import('../../src/socket/matchHandler.js');
        await (await import('../../src/game/words.js')).loadWordBank();
        const reg = matchRegistry as any;
        const inviter = await user();
        const invitee = await user();
        await redeemInvite(invitee.id, (await myInvite(inviter.id)).code);
        await col('word_meanings').updateOne({ word: 'CRANE' }, { $setOnInsert: { word: 'CRANE', part_of_speech: null, definition: null, fetched_at: new Date() } }, { upsert: true });

        const play = async (guess: boolean, end: { reason: 'time_up' | 'disconnect'; forfeitedSlot?: 1 | 2 }) => {
            const io = fakeIo(`s-${invitee.id}`, `s-${inviter.id}`);
            await matchRegistry.startMatch(io, { p1SocketId: `s-${invitee.id}`, p2SocketId: `s-${inviter.id}`, p1UserId: invitee.id, p2UserId: inviter.id, p1IsBot: false, p2IsBot: false, unranked: true, explicitWord: 'CRANE' });
            const match = reg.byMatchId.get(reg.byUserId.get(invitee.id));
            if (guess) {
                await (await import('../../src/db/redis.js')).redis.del(`rl:guess:${invitee.id}`); // one guess per match, matches back to back
                const ack = await matchRegistry.handleGuess(io, { id: `s-${invitee.id}`, data: { session: { userId: invitee.id } }, emit: () => {} } as any, 'SLATE');
                expect(ack).toMatchObject({ ok: true });
            }
            const over: { outcome: string }[] = [];
            io.to = () => ({ emit: (ev: string, p: { outcome: string }) => ev === 'match_over' && over.push(p) });
            await reg.endMatch(io, match, end);
            // Both players are told a quit decided it, so the app can say who left.
            expect(over.map((p) => p.outcome === 'forfeit')).toEqual(end.reason === 'disconnect' ? [true, true] : [false, false]);
            await col('match_checkpoints').deleteOne({ id: match.id });
        };
        const paid = async () => (await col<{ invite_paid?: boolean }>('users').findOne({ id: invitee.id }))!.invite_paid;

        const before = await coins(invitee.id);
        await play(true, { reason: 'disconnect', forfeitedSlot: 1 }); // the invitee quits
        await play(false, { reason: 'time_up' }); // the invitee never guesses
        await play(true, { reason: 'disconnect', forfeitedSlot: 2 }); // the friend quits: a quit private match pays nobody
        await new Promise((r) => setTimeout(r, 300));
        expect(await paid()).toBeUndefined();

        await play(true, { reason: 'time_up' });
        await vi.waitFor(async () => expect(await paid()).toBe(true));
        await vi.waitFor(async () => expect(await coins(invitee.id)).toBeGreaterThanOrEqual(before + 100));
        await vi.waitFor(async () => expect((await myInvite(inviter.id)).rewarded).toBe(1)); // the inviter is paid second
    });
});
