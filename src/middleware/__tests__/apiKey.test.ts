import express from 'express';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import { apiKeyGuard } from '../apiKey';
import { ensureApiCookie } from '../cookieInitializer';

describe('apiKeyGuard', () => {
    function buildApp() {
        const app = express();
        app.use(cookieParser());
        app.get('/protected', apiKeyGuard, (req, res) => res.json({ ok: true }));
        return app;
    }

    it('authorizes when header has the valid key and sets cookie', async () => {
        const app = buildApp();
        const response = await request(app)
            .get('/protected')
            .set('x-svdown-key', 'dev-key')
            .expect(200);

        expect(response.body).toEqual({ ok: true });
        const setCookie = response.headers['set-cookie'];
        const cookies = Array.isArray(setCookie) ? setCookie.join(';') : setCookie ?? '';
        expect(cookies).toContain('svdown_key=dev-key');
    });

    it('authorizes when cookie has the valid key and does not override it', async () => {
        const app = buildApp();
        const response = await request(app)
            .get('/protected')
            .set('Cookie', 'svdown_key=dev-key')
            .expect(200);

        expect(response.body).toEqual({ ok: true });
        expect(response.headers['set-cookie']).toBeUndefined();
    });

    it('rejects when no valid key is provided', async () => {
        const app = buildApp();
        const response = await request(app).get('/protected').expect(401);
        expect(response.body).toEqual({ error: 'Unauthorized' });
    });
});

describe('ensureApiCookie', () => {
    function buildApp() {
        const app = express();
        app.use(cookieParser());
        app.get('/ensure', ensureApiCookie, (_req, res) => res.json({ ok: true }));
        return app;
    }

    it('sets api cookie when missing', async () => {
        const app = buildApp();
        const response = await request(app).get('/ensure').expect(200);

        expect(response.body).toEqual({ ok: true });
        const setCookie = response.headers['set-cookie'];
        const cookies = Array.isArray(setCookie) ? setCookie.join(';') : setCookie ?? '';
        expect(cookies).toContain('svdown_key=dev-key');
    });

    it('keeps existing api cookie and does not duplicate header', async () => {
        const app = buildApp();
        const response = await request(app)
            .get('/ensure')
            .set('Cookie', 'svdown_key=dev-key')
            .expect(200);

        expect(response.body).toEqual({ ok: true });
        expect(response.headers['set-cookie']).toBeUndefined();
    });
});
