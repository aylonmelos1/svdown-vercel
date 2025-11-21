import Database from 'better-sqlite3';
import crypto from 'crypto';
import { getDatabase } from './sessionStore'; // Re-use the existing database instance
import log from '../log';
import webpush from 'web-push';

export type PushSubscription = {
    endpoint: string;
    expirationTime: number | null;
    keys: {
        p256dh: string;
        auth: string;
    };
};

export async function saveSubscription(subscription: PushSubscription, userIdentifier: string | null = null): Promise<number> {
    const db = getDatabase();
    const subscriptionObject = JSON.stringify(subscription);

    const existingSubscription = db.prepare('SELECT id FROM push_subscriptions WHERE subscription_object = ?').get(subscriptionObject) as { id: number } | undefined;

    if (existingSubscription) {
        log.info(`Existing push subscription found for user_identifier: ${userIdentifier}. ID: ${existingSubscription.id}`);
        return existingSubscription.id;
    }

    const stmt = db.prepare(`
        INSERT INTO push_subscriptions (subscription_object, user_identifier, created_at)
        VALUES (?, ?, CURRENT_TIMESTAMP);
    `);
    const result = stmt.run(subscriptionObject, userIdentifier);
    const newId = result.lastInsertRowid as number;
    log.info(`New push subscription saved for user_identifier: ${userIdentifier}. ID: ${newId}`);

    // Send a welcome notification to the new subscriber
    if (newId > 0) {
        sendWelcomeNotification(subscription);
    }

    return newId;
}

export async function trackNotificationClick(logId: number): Promise<void> {
    const db = getDatabase();

    const transaction = db.transaction(() => {
        const logUpdateStmt = db.prepare(`
            UPDATE notification_log
            SET clicked_at = CURRENT_TIMESTAMP
            WHERE id = ? AND clicked_at IS NULL
            RETURNING subscription_id, type;
        `);
        const result = logUpdateStmt.get(logId) as { subscription_id: number; type?: string } | undefined;

        if (!result) {
            log.warn(`Attempted to track click for already clicked or non-existent log ID: ${logId}`);
            return;
        }

        const subscriptionId = result.subscription_id;
        log.info(`Notification click tracked for log ID: ${logId}`);

        const countUpdateStmt = db.prepare(`
            UPDATE push_subscriptions
            SET click_count = click_count + 1
            WHERE id = ?;
        `);
        countUpdateStmt.run(subscriptionId);
        log.info(`Incremented click_count for subscription ID: ${subscriptionId}`);

        // Update the optimal send hour for the user
        updateOptimalSendHour(subscriptionId);

        // Dispara evento no Measurement Protocol (GA4) se configurado
        sendClickAnalyticsEvent({
            logId,
            subscriptionId,
            type: result.type ?? 'unknown',
        });
    });

    try {
        transaction();
    } catch (error) {
        log.error(`Failed to process click tracking for log ID ${logId}:`, error);
    }
}

function updateOptimalSendHour(subscriptionId: number) {
    const db = getDatabase();
    // This query groups all clicks for a subscription by the hour of the day (in UTC)
    // and returns the hour with the most clicks.
    const stmt = db.prepare(`
        SELECT strftime('%H', clicked_at) as hour
        FROM notification_log
        WHERE subscription_id = ? AND clicked_at IS NOT NULL
        GROUP BY hour
        ORDER BY COUNT(*) DESC
        LIMIT 1;
    `);
    const result = stmt.get(subscriptionId) as { hour: string } | undefined;

    if (result && result.hour) {
        const optimalHour = parseInt(result.hour, 10);
        if (Number.isInteger(optimalHour)) {
            const updateStmt = db.prepare(`
                UPDATE push_subscriptions
                SET optimal_send_hour = ?
                WHERE id = ?;
            `);
            updateStmt.run(optimalHour, subscriptionId);
            log.info(`Updated optimal send hour for subscription ${subscriptionId} to ${optimalHour}:00 UTC.`);
        }
    }
}

async function sendWelcomeNotification(subscription: PushSubscription) {
    const payload = {
        title: 'Inscrição concluída!',
        body: 'Obrigado por se inscrever! Agora você receberá as notificações de quando seu vídeo ficar pronto.',
        type: 'welcome'
    };
    try {
        await webpush.sendNotification(subscription, JSON.stringify(payload), { TTL: 86400 });
        log.info('Welcome notification sent successfully.');
    } catch (error) {
        log.error('Error sending welcome notification:', error);
    }
}

export async function sendNotification(payload: any): Promise<void> {
    const db = getDatabase();
    const subscriptions = db.prepare('SELECT * FROM push_subscriptions').all() as any[];

    const options = {
        TTL: 86400 // 1 day in seconds
    };

    const logStmt = db.prepare(`
        INSERT INTO notification_log (subscription_id, content, type)
        VALUES (?, ?, ?);
    `);

    for (const subscriptionRow of subscriptions) {
        const subscription = JSON.parse(subscriptionRow.subscription_object);
        let logId: number | null = null;
        try {
            const info = logStmt.run(subscriptionRow.id, payload.title || 'Notification', payload.type || 'general');
            logId = info.lastInsertRowid as number;

            const enrichedPayload = {
                ...payload,
                notificationId: logId,
            };
            const result = await webpush.sendNotification(subscription, JSON.stringify(enrichedPayload), options);
            log.info(`Notification sent to subscription ID: ${subscriptionRow.id}`, result.statusCode);
            log.info(`Notification logged with ID: ${logId}`);
            await sendMeasurementEvent('push_notification_sent', {
                log_id: logId,
                subscription_id: subscriptionRow.id,
                type: payload.type || 'general',
            }, subscriptionRow.id);

        } catch (error: any) {
            log.error(`Error sending notification to subscription ID: ${subscriptionRow.id}`, error.body);
            if (logId) {
                db.prepare('DELETE FROM notification_log WHERE id = ?').run(logId);
            }
            if (error.statusCode === 410) {
                db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(subscriptionRow.id);
                log.info(`Subscription ID ${subscriptionRow.id} has expired and was deleted.`);
            }
        }
    }
}

type ClickAnalyticsPayload = {
    logId: number;
    subscriptionId: number;
    type: string;
};

const MEASUREMENT_ID = process.env.MEASUREMENT_ID;
const MEASUREMENT_API_SECRET = process.env.MEASUREMENT_API_SECRET;
const MEASUREMENT_ENDPOINT = MEASUREMENT_ID && MEASUREMENT_API_SECRET
    ? `https://www.google-analytics.com/mp/collect?measurement_id=${MEASUREMENT_ID}&api_secret=${MEASUREMENT_API_SECRET}`
    : null;

async function sendClickAnalyticsEvent(event: ClickAnalyticsPayload) {
    await sendMeasurementEvent('push_notification_click', {
        log_id: event.logId,
        subscription_id: event.subscriptionId,
        type: event.type,
    }, event.subscriptionId);
}

async function sendMeasurementEvent(eventName: string, params: Record<string, string | number>, subscriptionId: number) {
    if (!MEASUREMENT_ENDPOINT) {
        return;
    }

    const db = getDatabase();
    const subscriptionRow = db.prepare('SELECT subscription_object FROM push_subscriptions WHERE id = ?').get(subscriptionId) as { subscription_object: string } | undefined;
    let clientId = 'svdown-notification';
    if (subscriptionRow) {
        try {
            const parsed = JSON.parse(subscriptionRow.subscription_object);
            if (parsed?.endpoint) {
                clientId = crypto.createHash('sha256').update(String(parsed.endpoint)).digest('hex');
            }
        } catch {
            // ignore parsing errors, fallback to default clientId
        }
    }

    const body = {
        client_id: clientId,
        events: [
            {
                name: eventName,
                params,
            },
        ],
    };

    try {
        await fetch(MEASUREMENT_ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        log.info(`[analytics] Sent ${eventName} to GA (subscription ${subscriptionId})`);
    } catch (err) {
        log.warn(`[analytics] Failed to send Measurement Protocol event ${eventName} for subscription ${subscriptionId}`, err);
    }
}
