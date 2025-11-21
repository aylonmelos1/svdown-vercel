import { TwelveLabs } from 'twelvelabs-js';
import log from '../log';

const SUMMARY_CHAR_LIMIT = 150;
const WAIT_INTERVAL_SECONDS = 5;

let client: TwelveLabs | null = null;

export async function generateVideoDescriptionWithTwelveLabs(videoUrl: string, locale: string = 'pt-BR'): Promise<string> {
    if (!isValidHttpUrl(videoUrl)) {
        throw new Error('URL de vídeo inválida para análise.');
    }

    const apiKey = process.env.TWELVELABS_API_KEY;
    if (!apiKey) {
        throw new Error('TWELVELABS_API_KEY não está configurada.');
    }
    const indexId = process.env.TWELVELABS_INDEX_ID;
    if (!indexId) {
        throw new Error('TWELVELABS_INDEX_ID não está configurado.');
    }

    const tl = getClient(apiKey);
    const createResponse = await tl.tasks.create({ indexId, videoUrl });
    const taskId = resolveTaskId(createResponse);
    if (!taskId) {
        throw new Error('TwelveLabs não retornou o identificador da tarefa.');
    }

    log.info(`[TwelveLabs] Tarefa ${taskId} criada. Aguardando indexação...`);
    const completedTask = await tl.tasks.waitForDone(taskId, {
        sleepInterval: WAIT_INTERVAL_SECONDS,
        callback: (task) => {
            log.info(`[TwelveLabs] Status da tarefa ${taskId}: ${task.status ?? 'desconhecido'}`);
        },
    });

    if (completedTask.status !== 'ready') {
        throw new Error(`A indexação do vídeo falhou com status ${completedTask.status ?? 'desconhecido'}.`);
    }

    const videoId = completedTask.videoId;
    if (!videoId) {
        throw new Error('TwelveLabs não retornou o videoId após a indexação.');
    }

    const prompt = buildPrompt(locale);
    const summarizeResponse = await tl.summarize({
        videoId,
        type: 'summary',
        prompt,
        temperature: 0.2,
        maxTokens: 200,
    });

    const summary = extractSummaryText(summarizeResponse);
    if (!summary) {
        throw new Error('TwelveLabs não retornou uma descrição.');
    }

    return limitDescription(summary);
}

function getClient(apiKey: string): TwelveLabs {
    if (!client) {
        client = new TwelveLabs({ apiKey });
    }
    return client;
}

function resolveTaskId(task: { id?: string } | null | undefined): string | null {
    if (!task) {
        return null;
    }
    if (typeof task.id === 'string' && task.id.trim()) {
        return task.id.trim();
    }
    return null;
}

function buildPrompt(locale: string): string {
    const languageHint = locale.toLowerCase().startsWith('pt') ? 'Escreva tudo em português do Brasil.' : 'Write in Portuguese (Brazil).';
    return [
        'Descreva o conteúdo visual principal do vídeo em até 150 caracteres.',
        'Não mencione áudio, música ou hashtags.',
        'Foque no produto ou ação principal que aparece na tela.',
        languageHint,
    ].join(' ');
}

function extractSummaryText(response: any): string | null {
    if (!response) return null;
    if (typeof response.summary === 'string') {
        return response.summary;
    }
    if (Array.isArray(response) && response.length > 0) {
        const first = response[0];
        if (typeof first?.summary === 'string') {
            return first.summary;
        }
    }
    return typeof response?.result === 'string' ? response.result : null;
}

function limitDescription(text: string): string {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (clean.length <= SUMMARY_CHAR_LIMIT) {
        return clean;
    }
    return `${clean.slice(0, SUMMARY_CHAR_LIMIT - 1).trim()}…`;
}

function isValidHttpUrl(value: string): boolean {
    try {
        const url = new URL(value);
        return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
        return false;
    }
}
