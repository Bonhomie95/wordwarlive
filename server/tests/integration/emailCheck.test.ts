import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import { hasDb, useDb } from './db.js';

describe.skipIf(!hasDb)('email-first sign-in check', () => {
    useDb();
    let server: Server;
    let origin: string;
    let userId: string | undefined;
    beforeAll(async () => {
        const app = express();
        app.use(express.json());
        app.use('/api/auth', (await import('../../src/routes/auth.js')).authRouter);
        server = app.listen(0, '127.0.0.1');
        await new Promise<void>((resolve) => server.on('listening', resolve));
        origin = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/auth`;
    });
    afterAll(async () => {
        if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
        if (userId) await (await import('../../src/services/userService.js')).deleteAccount(userId);
    });
    const post = (path: string, body: unknown) =>
        fetch(`${origin}${path}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
        });

    it('sends a new address to sign-up and a known one to its password', async () => {
        const email = `check-${randomUUID().slice(0, 8)}@example.com`;
        expect(await (await post('/email/check', { email })).json()).toEqual({ exists: false });

        const reg = await post('/email/register', {
            email,
            password: 'correct-horse-battery',
            username: `chk_${randomUUID().slice(0, 8)}`,
        });
        expect(reg.status).toBe(200);
        userId = ((await reg.json()) as { user: { id: string } }).user.id;

        // Same matching as login: case doesn't matter.
        expect(await (await post('/email/check', { email: email.toUpperCase() })).json()).toEqual({
            exists: true,
            provider: 'email',
        });
        expect((await post('/email/check', { email: 'not-an-email' })).status).toBe(400);
    });
});
