import { getDatabase } from './sessionStore';

export interface VideoDescriptionRecord {
    linkHash: string;
    locale: string;
    description?: string | null;
    descriptionModel?: string | null;
    createdAt: string;
    updatedAt: string;
}

const TABLE_NAME = 'video_ai_descriptions';
let tableInitialized = false;

function ensureTable() {
    if (tableInitialized) {
        return;
    }
    const db = getDatabase();
    db.exec(`
        CREATE TABLE IF NOT EXISTS ${TABLE_NAME} (
            link_hash TEXT NOT NULL,
            locale TEXT NOT NULL DEFAULT 'pt-BR',
            description TEXT,
            description_model TEXT,
            created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP),
            updated_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP),
            PRIMARY KEY (link_hash, locale)
        );
    `);
    addColumnIfMissing('description_model', 'TEXT');
    addColumnIfMissing('updated_at', 'TEXT', `UPDATE ${TABLE_NAME} SET updated_at = CURRENT_TIMESTAMP WHERE updated_at IS NULL OR updated_at = ''`);
    tableInitialized = true;
}

function addColumnIfMissing(column: string, definition: string, postUpdateSql?: string) {
    const db = getDatabase();
    const pragmaStmt = db.prepare(`PRAGMA table_info(${TABLE_NAME});`);
    const rows = pragmaStmt.all() as Array<{ name: string }>;
    const exists = rows.some(row => row.name === column);
    if (!exists) {
        db.exec(`ALTER TABLE ${TABLE_NAME} ADD COLUMN ${column} ${definition};`);
        if (postUpdateSql) {
            db.exec(postUpdateSql);
        }
    }
}

export function getVideoDescriptionRecord(linkHash: string, locale: string = 'pt-BR'): VideoDescriptionRecord | null {
    if (!linkHash) {
        return null;
    }
    ensureTable();
    const db = getDatabase();
    const stmt = db.prepare(`
        SELECT
            link_hash AS linkHash,
            locale,
            description,
            description_model AS descriptionModel,
            created_at AS createdAt,
            updated_at AS updatedAt
        FROM ${TABLE_NAME}
        WHERE link_hash = ? AND locale = ?
        LIMIT 1;
    `);
    const row = stmt.get(linkHash, locale) as VideoDescriptionRecord | undefined;
    return row ?? null;
}

export function saveVideoDescriptionRecord(
    linkHash: string,
    description: string,
    locale: string = 'pt-BR',
    model?: string | null
) {
    if (!linkHash || !description) {
        return;
    }
    ensureTable();
    const db = getDatabase();
    const stmt = db.prepare(`
        INSERT INTO ${TABLE_NAME} (link_hash, locale, description, description_model, updated_at)
        VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(link_hash, locale)
        DO UPDATE SET
            description = excluded.description,
            description_model = excluded.description_model,
            updated_at = CURRENT_TIMESTAMP;
    `);
    stmt.run(linkHash, locale, description, model ?? null);
}

export function saveSocialCaptionRecord(
    linkHash: string,
    caption: string,
    locale: string = 'pt-BR',
    model?: string | null
) {
    if (!linkHash || !caption) {
        return;
    }
    ensureTable();
    const existing = getVideoDescriptionRecord(linkHash, locale);
    const safeDescription = existing?.description ?? '';
    const safeDescriptionModel = existing?.descriptionModel ?? null;
    const db = getDatabase();
    const stmt = db.prepare(`
        INSERT INTO ${TABLE_NAME} (link_hash, locale, description, description_model, social_caption, social_caption_model, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(link_hash, locale)
        DO UPDATE SET
            social_caption = excluded.social_caption,
            social_caption_model = excluded.social_caption_model,
            updated_at = CURRENT_TIMESTAMP;
    `);
    stmt.run(linkHash, locale, safeDescription, safeDescriptionModel, caption, model ?? null);
}
