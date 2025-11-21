import { Request, Response } from 'express';
import log from '../log';
import { generateSocialCaptionWithGroq } from '../services/groqCaptionService';
import { generateVideoDescriptionWithTwelveLabs } from '../services/twelveLabsService';
import { getVideoDescriptionRecord, saveVideoDescriptionRecord } from '../services/videoDescriptionStore';

const DEFAULT_LOCALE = 'pt-BR';

export const generateVideoSocialCaptionHandler = async (req: Request, res: Response) => {
    const linkHash = typeof req.body?.linkHash === 'string' ? req.body.linkHash.trim() : '';
    const videoUrl = typeof req.body?.videoUrl === 'string' ? req.body.videoUrl.trim() : '';

    if (!linkHash) {
        return res.status(400).json({ error: 'linkHash é obrigatório' });
    }

    const record = getVideoDescriptionRecord(linkHash, DEFAULT_LOCALE);
    let description = record?.description || '';
    let descriptionSource: 'cache' | 'live' = 'cache';

    if (!description) {
        if (!videoUrl) {
            return res.status(400).json({ error: 'videoUrl é obrigatório para gerar a descrição.' });
        }
        try {
            description = await generateVideoDescriptionWithTwelveLabs(videoUrl, DEFAULT_LOCALE);
            saveVideoDescriptionRecord(linkHash, description, DEFAULT_LOCALE, process.env.TWELVELABS_MODEL || 'twelvelabs');
            descriptionSource = 'live';
        } catch (error) {
            log.error('[Video Social Caption] Falha ao gerar descrição antes da legenda', error);
            return res.status(502).json({ error: error instanceof Error ? error.message : 'Falha ao gerar descrição para a legenda.' });
        }
    }

    try {
        const caption = await generateSocialCaptionWithGroq(description);
        const captionModel = process.env.GROQ_DEFAULT_MODEL || 'gemma2-9b-it';
        const responsePayload = {
            description,
            descriptionSource,
            caption,
            captionSource: 'live',
            generatedAt: new Date().toISOString(),
            model: captionModel,
        };
        return res.json(responsePayload);
    } catch (error) {
        log.error('[Video Social Caption] Falha ao gerar legenda', error);
        return res.status(502).json({ error: error instanceof Error ? error.message : 'Não foi possível gerar a legenda.' });
    }
};
