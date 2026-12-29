import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth/middleware.js';
import {
    changeUsername,
    deleteAccount,
    AppleRevocationPendingError,
    findUserById,
    isValidUsername,
    updateEquippedCosmetic,
    usernameChangeCost,
} from '../services/userService.js';
import { containsProfanity } from '../moderation/blocklist.js';
import { COIN_AD_DAILY_LIMIT } from '../services/adsService.js';
import { STREAK_SHIELD_MAX } from '../services/boostsService.js';
import { getCosmetic } from '../services/cosmeticsService.js';
import { getMyAttempt } from '../services/dailyChallengeService.js';
import { applyResetIfNeeded, getCurrentSeason, seasonView } from '../services/rankSeasonService.js';
import { effectiveStreak, MILESTONES, nextMilestone, streakVideoBonus } from '../services/streakService.js';

export const usersRouter = Router();

async function shapeMe(u: NonNullable<Awaited<ReturnType<typeof findUserById>>>) {
    // Resolve render_data for each equipped cosmetic. Lets the client apply
    // the actual visual change (board tile colors, victory animation type)
    // without a second roundtrip.
    const equippedIds = [
        u.equipped_board_theme,
        u.equipped_victory_anim,
        u.equipped_avatar,
        u.equipped_nameplate,
        u.equipped_profile_border,
    ].filter((id): id is string => !!id);

    const renderDataById: Record<string, Record<string, unknown>> = {};
    const found = await Promise.all(equippedIds.map((id) => getCosmetic(id)));
    for (const cos of found) if (cos) renderDataById[cos.id] = cos.render_data;
    const streak = effectiveStreak(u.play_streak, u.last_play_date, u.streak_shields);
    const daily = await getMyAttempt(u.id);

    return {
        id: u.id,
        username: u.username,
        provider: u.auth_provider,
        rankPoints: u.rank_points,
        rankTier: u.rank_tier,
        wins: u.wins,
        losses: u.losses,
        winStreak: u.win_streak,
        bestStreak: u.best_streak,
        equipped: {
            boardTheme: u.equipped_board_theme,
            victoryAnim: u.equipped_victory_anim,
            avatar: u.equipped_avatar,
            nameplate: u.equipped_nameplate,
            profileBorder: u.equipped_profile_border,
        },
        equippedRenderData: renderDataById,
        battlePass: {
            xp: u.battle_pass_xp,
            premium: u.battle_pass_premium,
            season: u.battle_pass_season,
        },
        ads: {
            removed: u.ads_removed,
            lastDailyAdAt: u.last_daily_ad_at
                ? new Date(u.last_daily_ad_at).toISOString()
                : null,
            xpBoostAdsToday:
                u.xp_boost_ads_day === todayUtcDate()
                    ? u.xp_boost_ads_today
                    : 0,
            xpBoostDailyLimit: 5,
            coinAdsToday: u.coin_ads_day === todayUtcDate() ? u.coin_ads_today : 0,
            coinAdsDailyLimit: COIN_AD_DAILY_LIMIT,
        },
        boosts: {
            streakShields: u.streak_shields,
            streakShieldMax: STREAK_SHIELD_MAX,
            xpBoostUntil:
                u.xp_boost_until && new Date(u.xp_boost_until).getTime() > Date.now()
                    ? new Date(u.xp_boost_until).toISOString()
                    : null,
        },
        bundles: { starterOwned: !!u.starter_bundle_at },
        usernameChangeCost: usernameChangeCost(u),
        powerups: {
            reveal: u.powerup_reveal,
            scramble: u.powerup_scramble,
            lock: u.powerup_lock,
        },
        coins: u.coins,
        hintCredits: u.hint_credits,
        lifetimeHintsUsed: u.lifetime_hints_used,
        streak: {
            playStreak: streak,
            playStreakBest: u.play_streak_best,
            lastPlayDate: u.last_play_date,
            /** Every reward day, so the app shows the ladder without a copy of it. */
            milestones: MILESTONES,
            nextMilestone: nextMilestone(streak),
            /** Extra coins the Daily Bonus video pays for this streak right now. */
            videoBonus: streakVideoBonus(streak),
        },
        /** Today (UTC) once today's Daily Challenge is solved: the app stops reminding. */
        dailySolvedOn: daily?.solved ? todayUtcDate() : null,
        /** The ranked season: its name and end, plus the one-time notice. */
        season: seasonView(await getCurrentSeason(), u),
    };
}

function todayUtcDate(): string {
    return new Date().toISOString().slice(0, 10);
}

function shapePublic(u: NonNullable<Awaited<ReturnType<typeof findUserById>>>) {
    return {
        id: u.id,
        username: u.username,
        rankPoints: u.rank_points,
        rankTier: u.rank_tier,
        wins: u.wins,
        losses: u.losses,
        bestStreak: u.best_streak,
        equipped: {
            boardTheme: u.equipped_board_theme,
            victoryAnim: u.equipped_victory_anim,
            avatar: u.equipped_avatar,
            nameplate: u.equipped_nameplate,
            profileBorder: u.equipped_profile_border,
        },
    };
}

usersRouter.get('/me', requireAuth, async (req, res) => {
    // Apply rank-season reset if needed. Lazy migration — every player picks
    // up the reset the first time they hit /me after a new season starts.
    await applyResetIfNeeded(req.session!.userId);
    const user = await findUserById(req.session!.userId);
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json(await shapeMe(user));
});

usersRouter.get('/users/:id', async (req, res) => {
    const user = await findUserById(req.params.id!);
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json(shapePublic(user));
});

// Permanent account deletion. Required by the App Store for any app with
// account creation, and by GDPR/CCPA. Irreversible.
usersRouter.delete('/me', requireAuth, async (req, res) => {
    try {
        await deleteAccount(req.session!.userId);
    } catch (error) {
        if (error instanceof AppleRevocationPendingError) return res.status(503).json({ error: error.message });
        throw error;
    }
    res.json({ ok: true });
});

const usernameSchema = z.object({ username: z.string().min(3).max(16) });

/** Rename. First change is free; later ones cost coins (see userService). */
usersRouter.patch('/me/username', requireAuth, async (req, res) => {
    const parsed = usernameSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid body' });
    const username = parsed.data.username.trim();
    if (!isValidUsername(username)) {
        return res.status(400).json({ error: 'Username must be 3–16 chars, letters/numbers/underscores only' });
    }
    if (containsProfanity(username)) {
        return res.status(400).json({ error: 'That username contains blocked content.' });
    }
    const r = await changeUsername(req.session!.userId, username);
    if (!r.ok) {
        const status = { TAKEN: 409, NOT_AFFORDABLE: 402, NOT_FOUND: 404 }[r.error];
        const message = {
            TAKEN: 'Username taken',
            NOT_AFFORDABLE: 'Not enough coins.',
            NOT_FOUND: 'User not found',
        }[r.error];
        return res.status(status).json({ error: message, code: r.error });
    }
    const user = await findUserById(req.session!.userId);
    res.json(await shapeMe(user!));
});

const equipSchema = z.object({
    category: z.enum([
        'board_theme',
        'victory_anim',
        'avatar',
        'nameplate',
        'profile_border',
    ]),
    cosmeticId: z.string().min(1),
});

usersRouter.patch('/me/equip', requireAuth, async (req, res) => {
    const parsed = equipSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid body' });

    // Verify the cosmetic exists and is in the right category.
    const cos = await getCosmetic(parsed.data.cosmeticId);
    if (!cos) return res.status(404).json({ error: 'Cosmetic not found' });
    if (cos.category !== parsed.data.category) {
        return res
            .status(400)
            .json({ error: 'Cosmetic does not match the requested category' });
    }
    try {
        await updateEquippedCosmetic(
            req.session!.userId,
            parsed.data.category,
            parsed.data.cosmeticId
        );
    } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to equip';
        return res.status(400).json({ error: msg });
    }
    const user = await findUserById(req.session!.userId);
    res.json(await shapeMe(user!));
});
