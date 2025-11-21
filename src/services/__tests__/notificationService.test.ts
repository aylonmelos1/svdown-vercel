import fs from 'fs';
import os from 'os';
import path from 'path';

type StoreModule = typeof import('../sessionStore');
type NotificationModule = typeof import('../notificationService');
const mockSendNotification = jest.fn().mockResolvedValue({ statusCode: 201 });

function setupTempEnv() {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'svdown-push-'));
    process.env.SVDOWN_DATA_DIR = tmpDir;
    process.env.MEASUREMENT_ID = 'G-TEST123';
    process.env.MEASUREMENT_API_SECRET = 'secret-test';
}

function loadModules(): { store: StoreModule; notification: NotificationModule } {
    jest.doMock('web-push', () => ({
        __esModule: true,
        default: {
            sendNotification: mockSendNotification,
        },
    }));

    let store: StoreModule | null = null;
    let notification: NotificationModule | null = null;
    jest.isolateModules(() => {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        store = require('../sessionStore') as StoreModule;
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        notification = require('../notificationService') as NotificationModule;
    });
    if (!store || !notification) {
        throw new Error('Failed to load modules');
    }
    return { store, notification };
}

describe('trackNotificationClick', () => {
    beforeEach(() => {
        setupTempEnv();
        (global as any).fetch = jest.fn().mockResolvedValue({ ok: true, status: 204 });
    });

    afterEach(() => {
        jest.resetModules();
        jest.restoreAllMocks();
        jest.clearAllMocks();
    });

    it('marca click e envia evento de analytics quando configurado', async () => {
        const { store, notification } = loadModules();
        const db = store.getDatabase();

        const subscriptionObject = JSON.stringify({
            endpoint: 'https://push.example/sub/123',
            expirationTime: null,
            keys: { p256dh: 'a', auth: 'b' },
        });
        const insertSub = db.prepare(`
            INSERT INTO push_subscriptions (subscription_object, user_identifier, created_at)
            VALUES (?, ?, CURRENT_TIMESTAMP);
        `);
        const subInfo = insertSub.run(subscriptionObject, 'user-1');
        const subscriptionId = subInfo.lastInsertRowid as number;

        const logInfo = db.prepare(`
            INSERT INTO notification_log (subscription_id, content, type)
            VALUES (?, ?, ?);
        `).run(subscriptionId, 'Hello', 'test_type');
        const logId = logInfo.lastInsertRowid as number;

        await notification.trackNotificationClick(logId);

        const clickedRow = db.prepare('SELECT clicked_at FROM notification_log WHERE id = ?').get(logId) as { clicked_at?: string };
        const subscriptionRow = db.prepare('SELECT click_count FROM push_subscriptions WHERE id = ?').get(subscriptionId) as { click_count: number };

        expect(clickedRow.clicked_at).toBeTruthy();
        expect(subscriptionRow.click_count).toBe(1);

        const fetchMock = (global as any).fetch as jest.Mock;
        expect(fetchMock).toHaveBeenCalled();
        const requestBody = JSON.parse(fetchMock.mock.calls[0][1].body);
        expect(requestBody.events[0].name).toBe('push_notification_click');
        expect(requestBody.events[0].params.log_id).toBe(logId);
    });

    it('envia evento de envio e inclui notificationId no payload', async () => {
        const { store, notification } = loadModules();
        const db = store.getDatabase();
        const fetchMock = (global as any).fetch as jest.Mock;

        const subObj = {
            endpoint: 'https://push.example/sub/abc',
            expirationTime: null,
            keys: { p256dh: 'p', auth: 'q' },
        };
        db.prepare(`
            INSERT INTO push_subscriptions (subscription_object, user_identifier, created_at)
            VALUES (?, ?, CURRENT_TIMESTAMP);
        `).run(JSON.stringify(subObj), 'user-2');

        await notification.sendNotification({ title: 'Hello', type: 'promo' });

        expect(mockSendNotification).toHaveBeenCalledTimes(1);
        const payloadSent = JSON.parse(mockSendNotification.mock.calls[0][1]);
        expect(payloadSent.notificationId).toBeTruthy();
        expect(payloadSent.type).toBe('promo');

        // Primeiro call de fetch deve ser o evento de envio
        expect(fetchMock).toHaveBeenCalled();
        const body1 = JSON.parse(fetchMock.mock.calls[0][1].body);
        expect(body1.events[0].name).toBe('push_notification_sent');
    });
});
