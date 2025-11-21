import { Request, Response } from 'express';
import log from '../log';
import { generateVideoDescriptionWithTwelveLabs } from '../services/twelveLabsService';
import { getVideoDescriptionRecord, saveVideoDescriptionRecord } from '../services/videoDescriptionStore';

const DEFAULT_LOCALE = 'pt-BR';

export const generateVideoDescriptionHandler = async (req: Request, res: Response) => {
    const linkHash = typeof req.body?.linkHash === 'string' ? req.body.linkHash.trim() : '';
    const videoUrl = typeof req.body?.videoUrl === 'string' ? req.body.videoUrl.trim() : '';

    if (!linkHash) {
        return res.status(400).json({ error: 'linkHash é obrigatório' });
    }

    if (!videoUrl || !isValidHttpUrl(videoUrl)) {
        return res.status(400).json({ error: 'videoUrl inválido para análise' });
    }

    const cached = getVideoDescriptionRecord(linkHash, DEFAULT_LOCALE);
    if (cached) {
        return res.json({
            description: cached.description,
            source: 'cache',
            generatedAt: cached.createdAt,
            model: cached.model ?? null,
        });
    }

    try {
        const description = await generateVideoDescriptionWithTwelveLabs(videoUrl, DEFAULT_LOCALE);
        saveVideoDescriptionRecord(linkHash, description, DEFAULT_LOCALE, process.env.TWELVELABS_MODEL || 'twelvelabs');
        return res.json({
            description,
            source: 'live',
            generatedAt: new Date().toISOString(),
            model: process.env.TWELVELABS_MODEL || 'twelvelabs',
        });
    } catch (error) {
        log.error('[Video Description] Falha ao gerar descrição', error);
        return res.status(502).json({ error: error instanceof Error ? error.message : 'Não foi possível gerar a descrição do vídeo.' });
    }
};

function isValidHttpUrl(value: string): boolean {
    try {
        const url = new URL(value);
        return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
        return false;
    }
}
