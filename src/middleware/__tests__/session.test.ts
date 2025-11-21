import express from 'express';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import { ensureSession, SHARED_KEY_NAME } from '../session';

describe('ensureSession middleware', () => {
    function buildApp() {
        const app = express();
        app.use(cookieParser());
        app.get('/page', ensureSession, (_req, res) => res.json({ ok: true }));
        app.get('/api/ping', ensureSession, (_req, res) => res.json({ ok: true }));
        return app;
    }

    it('define cookie de sessão em rotas não-API quando ausente', async () => {
        process.env.SVDOWN_SHARED_KEY = 'local-dev-key';
        const app = buildApp();

        const response = await request(app).get('/page').expect(200);
        expect(response.body).toEqual({ ok: true });
        const setCookie = response.headers['set-cookie'];
        const cookies = Array.isArray(setCookie) ? setCookie.join(';') : setCookie ?? '';
        expect(cookies).toContain(`${SHARED_KEY_NAME}=local-dev-key`);
    });

    it('não interfere nas rotas /api/*', async () => {
        process.env.SVDOWN_SHARED_KEY = 'another-key';
        const app = buildApp();

        const response = await request(app).get('/api/ping').expect(200);
        expect(response.body).toEqual({ ok: true });
        expect(response.headers['set-cookie']).toBeUndefined();
    });
});
