// Daily challenge endpoints.
//
//   GET  /api/daily          — today's metadata + my attempt (starts today's clock)
//   POST /api/daily/guess    — submit a guess
//   GET  /api/daily/board    — today's leaderboard
//   GET  /api/daily/results  — closed days' prizes to claim + unseen misses
//   POST /api/daily/claim    — pay every unclaimed prize; returns what it paid

import { claimDailyPrizes, currentEndsAt, dailyResults, prizeTable } from '../services/leaderboardRewardsService.js';
import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import {
    ensureAttemptStarted,
    getMyAttempt,
    getMyDailyHints,
    getOrCreateTodaysChallenge,
    redeemDailyHint,
    submitGuess,
    todaysLeaderboard,
} from '../services/dailyChallengeService.js';

export const dailyRouter = Router();

dailyRouter.get('/daily', requireAuth, async (req, res) => {
    const challenge = await getOrCreateTodaysChallenge();
    await ensureAttemptStarted(req.session!.userId);
    const [attempt, hints] = await Promise.all([
        getMyAttempt(req.session!.userId),
        getMyDailyHints(req.session!.userId),
    ]);
    res.json({ challenge, attempt, hints });
});

dailyRouter.post('/daily/hint', requireAuth, async (req, res) => {
    // Optional row being typed (apps before 1.0.12 send none); bad input just loses the skip.
    const current = req.body?.current;
    const typed = typeof current === 'string' && current.length <= 16 ? current : undefined;
    const result = await redeemDailyHint(req.session!.userId, typed);
    if (!result.ok) {
        const status =
            result.error === 'NOT_AFFORDABLE' ? 402 :
            result.error === 'PER_MATCH_LIMIT' || result.error === 'ALREADY_SOLVED' ? 409 :
            400;
        return res.status(status).json(result);
    }
    res.json(result);
});

dailyRouter.post('/daily/guess', requireAuth, async (req, res) => {
    const guess = String(req.body?.guess ?? '');
    if (!guess) return res.status(400).json({ error: 'Missing guess' });
    const result = await submitGuess(req.session!.userId, guess);
    if (!result.ok) {
        return res
            .status(result.errorCode === 'ALREADY_SOLVED' ? 409 : 400)
            .json(result);
    }
    res.json(result);
});

// Separate from GET /daily so claiming before play doesn't count toward solve time.
dailyRouter.get('/daily/results', requireAuth, async (req, res) => {
    res.json({ rewards: await dailyResults(req.session!.userId) });
});

dailyRouter.post('/daily/claim', requireAuth, async (req, res) => {
    res.json({ rewards: await claimDailyPrizes(req.session!.userId, true) });
});

dailyRouter.get('/daily/board', requireAuth, async (req, res) => {
    res.json({
        ...(await todaysLeaderboard(50, req.session!.userId)),
        prizes: prizeTable('daily_challenge'),
        endsAt: currentEndsAt('daily_challenge').toISOString(),
    });
});
