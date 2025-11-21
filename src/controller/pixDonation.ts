import { Request, Response } from 'express';
import log from '../log';
import { generateDonationPix, PixDonationConfigError } from '../services/pixDonationService';

export async function donationPixHandler(req: Request, res: Response) {
    const { amount, error } = parseDonationAmount(req.query);
    if (error) {
        return res.status(400).json({ message: error });
    }

    try {
        const result = await generateDonationPix(amount);
        res.json(result);
    } catch (err) {
        if (err instanceof PixDonationConfigError) {
            return res.status(err.statusCode || 503).json({ message: err.message });
        }
        log.error('Error generating PIX donation payload', err);
        res.status(500).json({ message: 'Unable to generate PIX donation at the moment.' });
    }
}

function parseDonationAmount(query: Request['query']) {
    const raw = extractQueryValue(query.amount ?? query.value);
    if (!raw) {
        return { amount: undefined, error: '' };
    }
    const normalized = normalizeAmountString(raw);
    if (!normalized) {
        return { amount: undefined, error: 'Donation amount must be a positive number.' };
    }
    const amount = Number(normalized);
    if (!Number.isFinite(amount) || amount <= 0) {
        return { amount: undefined, error: 'Donation amount must be a positive number.' };
    }
    return { amount: Math.round(amount * 100) / 100, error: '' };
}

function extractQueryValue(value: unknown): string {
    if (Array.isArray(value)) {
        return value[0]?.toString().trim() || '';
    }
    return value?.toString().trim() || '';
}

function normalizeAmountString(value: string) {
    if (!value) return '';
    let normalized = value.replace(/[^\d.,]/g, '');
    if (!normalized) {
        return '';
    }
    if (normalized.includes(',') && normalized.includes('.')) {
        if (normalized.lastIndexOf('.') > normalized.lastIndexOf(',')) {
            normalized = normalized.replace(/,/g, '');
        } else {
            normalized = normalized.replace(/\./g, '').replace(',', '.');
        }
    } else if (normalized.includes(',')) {
        normalized = normalized.replace(/\./g, '').replace(',', '.');
    } else {
        normalized = normalized.replace(/,/g, '');
    }
    return normalized;
}
