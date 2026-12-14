// Invite reward (see inviteService).
//
//   GET  /api/invites/me      — your invite code and where you stand
//   POST /api/invites/redeem  — enter a friend's code (first week only)

import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { myInvite, redeemInvite } from '../services/inviteService.js';

export const invitesRouter = Router();

invitesRouter.get('/invites/me', requireAuth, async (req, res) => {
    res.json(await myInvite(req.session!.userId));
});

invitesRouter.post('/invites/redeem', requireAuth, async (req, res) => {
    const result = await redeemInvite(req.session!.userId, String(req.body?.code ?? ''));
    res.status(result.ok ? 200 : 400).json(result);
});
