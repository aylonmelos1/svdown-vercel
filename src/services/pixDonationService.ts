import crypto from 'crypto';
import { staticPix } from 'pix-qrcode';
import log from '../log';

const DEFAULT_NAME = 'SVDOWN';
const DEFAULT_CITY = 'ILHEUS';
const DEFAULT_DESCRIPTION = 'SVDOWN';

export class PixDonationConfigError extends Error {
    public statusCode: number;

    constructor(message: string, statusCode = 500) {
        super(message);
        this.name = 'PixDonationConfigError';
        this.statusCode = statusCode;
    }
}

export type PixDonationResult = {
    payload: string;
    qrCode: string;
    amount: number | null;
};

export async function generateDonationPix(amount?: number): Promise<PixDonationResult> {
    const config = getPixConfig();
    const amountValue = normalizeAmount(amount);

    try {
        const pix = await staticPix({
            pixKey: config.key,
            merchant: config.name,
            merchantCity: config.city,
            description: config.description,
            transactionId: buildTransactionId(config.description),
            amount: amountValue ?? undefined,
        });

        return {
            payload: pix.payload,
            qrCode: pix.qrcode,
            amount: amountValue ? Number(amountValue) : null,
        };
    } catch (error) {
        log.error('Failed to generate PIX donation payload', error);
        throw new Error('Failed to generate PIX donation payload');
    }
}

function getPixConfig() {
    const key = normalizePixKey(process.env.PIX_KEY || '');
    const name = sanitizePixText(process.env.PIX_RECEIVER_NAME, DEFAULT_NAME, 25);
    const city = sanitizePixText(process.env.PIX_RECEIVER_CITY, DEFAULT_CITY, 15);
    const description = sanitizeDescription(process.env.PIX_TRANSACTION_DESCRIPTION);

    if (!key) {
        throw new PixDonationConfigError('PIX_KEY is not configured on the server.', 503);
    }

    return { key, name, city, description };
}

function normalizeAmount(value?: number) {
    if (!Number.isFinite(value as number)) {
        return null;
    }
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount <= 0) {
        return null;
    }
    return (Math.round(amount * 100) / 100).toFixed(2);
}

function sanitizeDescription(value?: string) {
    const fallback = DEFAULT_DESCRIPTION;
    const base = value?.toString().trim() || fallback;
    return sanitizeReference(base);
}

function sanitizeReference(value: string) {
    const fallback = DEFAULT_DESCRIPTION;
    const base = value?.toString().trim() || fallback;
    const sanitized = base
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^0-9A-Za-z]/g, '')
        .toUpperCase();
    return sanitized.slice(0, 25) || fallback.toUpperCase();
}

function sanitizePixText(value: string | undefined, fallback: string, maxLength: number) {
    const fallbackValue = fallback || DEFAULT_NAME;
    const base = value?.toString().trim() || fallbackValue;
    const normalized = base
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^0-9A-Za-z ]/g, ' ')
        .toUpperCase()
        .replace(/\s+/g, ' ')
        .trim();
    const candidate = normalized || fallbackValue.toUpperCase();
    return candidate.slice(0, maxLength);
}

function normalizePixKey(value: string) {
    if (!value) return '';
    const trimmed = value.trim();
    if (!trimmed) return '';
    const noSpaces = trimmed.replace(/\s+/g, '');
    if (noSpaces.includes('@')) return noSpaces;
    if (/^[0-9a-fA-F-]{36}$/.test(noSpaces)) return noSpaces.toLowerCase();
    if (noSpaces.startsWith('+')) {
        const digits = noSpaces.slice(1).replace(/\D/g, '');
        return digits ? `+${digits}` : '';
    }
    const onlyDigits = noSpaces.replace(/\D/g, '');
    return onlyDigits || noSpaces;
}

function buildTransactionId(base: string) {
    const prefix = sanitizeReference(base);
    const random = crypto.randomBytes(4).toString('hex').toUpperCase();
    return `${prefix}${random}`.slice(0, 25);
}
