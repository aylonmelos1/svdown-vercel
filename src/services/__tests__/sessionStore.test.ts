import fs from 'fs';
import os from 'os';
import path from 'path';

type StoreModule = typeof import('../sessionStore');

function loadStoreWithTempDb(): StoreModule {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'svdown-session-'));
    process.env.SVDOWN_DATA_DIR = tmpDir;
    let store: StoreModule | null = null;

    jest.isolateModules(() => {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        store = require('../sessionStore') as StoreModule;
    });

    if (!store) {
        throw new Error('Failed to load sessionStore module');
    }
    return store;
}

describe('sessionStore', () => {
    it('incrementa downloads e estatísticas por serviço válido', () => {
        const store = loadStoreWithTempDb();
        const userId = 'user-123';

        store.recordDownloadEvent({ userId, service: 'shopee', mediaType: 'video', durationSeconds: 12 });

        expect(store.getDownloadCount(userId)).toBe(1);
        const stats = store.getSessionStatsSummary(userId);
        expect(stats.user.downloads).toBe(1);
        expect(stats.user.totalDurationSeconds).toBe(12);
        expect(stats.user.services).toEqual([
            { service: 'shopee', downloads: 1, totalDurationSeconds: 12 },
        ]);
        expect(stats.global.downloads).toBe(1);
    });

    it('ignora serviços desconhecidos, mas ainda conta download e duração', () => {
        const store = loadStoreWithTempDb();
        const userId = 'user-456';

        store.recordDownloadEvent({ userId, service: 'shopee', durationSeconds: 10 });
        store.recordDownloadEvent({ userId, service: 'desconhecido', durationSeconds: 5 });

        const stats = store.getSessionStatsSummary(userId);
        expect(stats.user.downloads).toBe(2);
        expect(stats.user.totalDurationSeconds).toBe(15);
        expect(stats.user.services).toEqual([
            { service: 'shopee', downloads: 1, totalDurationSeconds: 10 },
        ]);
        expect(stats.global.downloads).toBe(2);
        expect(stats.global.totalDurationSeconds).toBe(15);
    });

    it('normaliza duração inválida para zero', () => {
        const store = loadStoreWithTempDb();
        const userId = 'user-789';

        store.recordDownloadEvent({ userId, service: 'tiktok', durationSeconds: -5 });
        const stats = store.getSessionStatsSummary(userId);

        expect(stats.user.downloads).toBe(1);
        expect(stats.user.totalDurationSeconds).toBe(0);
    });
});
