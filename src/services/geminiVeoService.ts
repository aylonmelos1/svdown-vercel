import axios from 'axios';
import log from '../log';

interface GeminiDescriptionResult {
    description: string;
    model?: string;
}

const DEFAULT_MODEL = process.env.GEMINI_VEO_3_MODEL || 'veo-2.5-pro';
const API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const DESCRIPTION_LIMIT = 150;
let loggedModelList = false;

export async function generatePortugueseVideoDescription(videoUrl: string, locale: string = 'pt-BR'): Promise<GeminiDescriptionResult> {
    if (!videoUrl || !isValidHttpUrl(videoUrl)) {
        throw new Error('URL de vídeo inválida para análise.');
    }
    const apiKey = process.env.GEMINI_VEO_3_KEY;
    if (!apiKey) {
        throw new Error('GEMINI_VEO_3_KEY não está configurado.');
    }

    const requestBody = buildRequestPayload(videoUrl, locale);
    const endpoint = `${API_BASE_URL}/models/${encodeURIComponent(DEFAULT_MODEL)}:generateContent?key=${apiKey}`;

    try {
        const response = await axios.post(endpoint, requestBody, {
            timeout: 60_000,
        });
        const description = extractDescription(response.data);
        if (!description) {
            throw new Error('A IA não retornou uma descrição válida.');
        }
        return {
            description: limitDescription(description),
            model: DEFAULT_MODEL,
        };
    } catch (error) {
        log.error('[Gemini Veo] Falha ao gerar descrição', error);
        if (axios.isAxiosError(error)) {
            const payload = error.response?.data;
            log.error('[Gemini Veo] Resposta da API:', payload);
            maybeLogAvailableModels(apiKey);
        }
        throw new Error('Falha ao gerar descrição com IA.');
    }
}

function buildRequestPayload(videoUrl: string, locale: string) {
    const prompt = [
        'Você é um assistente especializado em entender vídeos curtos de produtos.',
        'Assista ao vídeo fornecido e descreva em até 150 caracteres o produto ou situação principal.',
        'A resposta deve estar em português do Brasil, sem hashtags e sem mencionar áudio ou trilha sonora.',
        'Foque no que aparece visualmente. Evite opiniões ou adjetivos exagerados.',
        'Formate a resposta como JSON {"description": "..."} sem texto adicional.',
    ].join(' ');
    return {
        contents: [
            {
                role: 'user',
                parts: [
                    {
                        file_data: {
                            file_uri: videoUrl,
                            mime_type: inferMimeType(videoUrl),
                        },
                    },
                    {
                        text: prompt,
                    },
                ],
            },
        ],
        generationConfig: {
            temperature: 0.4,
            topP: 0.8,
            responseMimeType: 'application/json',
            responseSchema: {
                type: 'object',
                properties: {
                    description: {
                        type: 'string',
                        description: 'Descrição curta (até 150 caracteres) em português do Brasil.',
                    },
                },
                required: ['description'],
            },
        },
    };
}

function extractDescription(payload: any): string {
    if (!payload) return '';
    const parts = payload?.candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) {
        return '';
    }
    const textPart = parts
        .map((part: any) => part?.text)
        .filter((value: unknown): value is string => typeof value === 'string')
        .join('')
        .trim();
    if (!textPart) {
        return '';
    }
    try {
        const parsed = JSON.parse(textPart);
        const description = typeof parsed?.description === 'string' ? parsed.description : '';
        return description.trim();
    } catch {
        return textPart;
    }
}

function limitDescription(value: string): string {
    if (!value) return '';
    const clean = value.replace(/\s+/g, ' ').trim();
    if (clean.length <= DESCRIPTION_LIMIT) {
        return clean;
    }
    return `${clean.slice(0, DESCRIPTION_LIMIT - 1).trim()}…`;
}

function inferMimeType(url: string): string {
    const normalized = url.toLowerCase();
    if (normalized.endsWith('.webm')) return 'video/webm';
    if (normalized.endsWith('.mov')) return 'video/quicktime';
    if (normalized.endsWith('.mkv')) return 'video/x-matroska';
    return 'video/mp4';
}

function isValidHttpUrl(value: string): boolean {
    try {
        const url = new URL(value);
        return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
        return false;
    }
}

async function maybeLogAvailableModels(apiKey: string) {
    if (loggedModelList) {
        return;
    }
    loggedModelList = true;
    try {
        const response = await axios.get(`${API_BASE_URL}/models?key=${apiKey}`);
        const list = response.data?.models;
        if (!Array.isArray(list)) {
            log.warn('[Gemini Veo] Lista de modelos inesperada.');
            return;
        }
        const videoModels = list
            .filter((model: any) => {
                const supported = model?.supportedGenerationMethods || model?.supportedActions || [];
                return Array.isArray(supported) && supported.includes('generateContent');
            })
            .map((model: any) => model?.name)
            .filter(Boolean);
        if (videoModels.length) {
            log.info(`[Gemini Veo] Modelos disponíveis para generateContent: ${videoModels.join(', ')}`);
        } else {
            log.warn('[Gemini Veo] Nenhum modelo com generateContent foi retornado.');
        }
    } catch (error) {
        log.error('[Gemini Veo] Falha ao listar modelos disponíveis', error);
    }
}
