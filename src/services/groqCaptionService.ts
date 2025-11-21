import axios from 'axios';
import log from '../log';

const API_URL = process.env.GROQ_API_URL || 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_MODEL = process.env.GROQ_DEFAULT_MODEL || 'gemma2-9b-it';
const MAX_LENGTH = 150;
const HASHTAG_COUNT = 3;

interface GroqCaptionResponse {
    product: string;
    tone: string;
    hashtags: string[];
}

export async function generateSocialCaptionWithGroq(context: string): Promise<string> {
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) {
        throw new Error('GROQ_API_KEY não está configurada.');
    }
    const sanitizedContext = (context || '').trim();
    if (!sanitizedContext) {
        throw new Error('Contexto inválido para gerar legenda.');
    }

    const prompt = buildPrompt(sanitizedContext);
    try {
        const { data } = await axios.post(API_URL, {
            model: DEFAULT_MODEL,
            messages: [
                {
                    role: 'system',
                    content: 'Você cria legendas curtas para promover produtos em posts de redes sociais em português do Brasil.',
                },
                {
                    role: 'user',
                    content: prompt,
                },
            ],
            temperature: 0.7,
            max_tokens: 200,
        }, {
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
            },
            timeout: 30_000,
        });

        const rawContent = data?.choices?.[0]?.message?.content;
        const parsed = parseGroqResponse(rawContent);
        const finalText = formatCaption(parsed);
        return finalText;
    } catch (error) {
        log.error('[Groq] Falha ao gerar legenda', error);
        throw new Error('Falha ao gerar legenda com IA.');
    }
}

function buildPrompt(context: string): string {
    return [
        'Você receberá a descrição de um vídeo de produto.',
        'Com base nela, gere campos em JSON com a estrutura:',
        '{"product": "...", "tone": "...", "hashtags": ["...", "...", "..."]}',
        'Regras:',
        '- O texto final terá: nome curto do produto (pode ser genérico), tom animado (tipo "no precinho", "imperdível"), e exatamente 3 hashtags.',
        '- Evite marcas específicas se não houver necessidade; use termos genéricos como "Tripé para celular".',
        '- As hashtags devem ser curtas e relevantes, sem espaços (ex.: #PromoRelampago).',
        '- Use emojis no campo "tone" quando fizer sentido.',
        `- Considerar o seguinte contexto: """${context}"""`,
    ].join('\n');
}

function parseGroqResponse(rawContent: string | undefined): GroqCaptionResponse {
    if (!rawContent) {
        throw new Error('Resposta vazia do Groq.');
    }
    try {
        const jsonMatch = extractJsonSnippet(rawContent);
        const parsed = JSON.parse(jsonMatch);
        const product = String(parsed.product || '').trim();
        const tone = String(parsed.tone || '').trim();
        const hashtags = Array.isArray(parsed.hashtags) ? parsed.hashtags.map((tag: string) => String(tag || '').trim()).filter(Boolean) : [];
        if (!product || !tone || hashtags.length < HASHTAG_COUNT) {
            throw new Error('JSON incompleto retornado pelo Groq.');
        }
        return {
            product,
            tone,
            hashtags: hashtags.slice(0, HASHTAG_COUNT),
        };
    } catch (error) {
        log.error('[Groq] Falha ao interpretar resposta:', rawContent);
        throw new Error('Não foi possível interpretar a resposta da IA.');
    }
}

function extractJsonSnippet(input: string): string {
    const trimmed = input.trim();
    const firstBrace = trimmed.indexOf('{');
    if (firstBrace === -1) {
        return trimmed;
    }
    let depth = 0;
    for (let i = firstBrace; i < trimmed.length; i += 1) {
        const char = trimmed[i];
        if (char === '{') {
            depth += 1;
        } else if (char === '}') {
            depth -= 1;
            if (depth === 0) {
                return trimmed.slice(firstBrace, i + 1);
            }
        }
    }
    return trimmed.slice(firstBrace);
}

function formatCaption(data: GroqCaptionResponse): string {
    const tags = data.hashtags.map(tag => tag.startsWith('#') ? tag : `#${tag.replace(/^#+/, '')}`);
    const baseText = `${data.product} ${data.tone}`.trim();
    const tagsText = tags.join(' ');
    let finalText = `${baseText} ${tagsText}`.trim();

    if (finalText.length > MAX_LENGTH) {
        const available = MAX_LENGTH - tagsText.length - 1; // space before tags
        const shortenedBase = available > 0 ? truncateAndClean(baseText, available) : '';
        finalText = `${shortenedBase} ${tagsText}`.trim();
    }
    if (finalText.length > MAX_LENGTH) {
        finalText = truncateAndClean(finalText, MAX_LENGTH);
    }
    return finalText;
}

function truncateAndClean(text: string, limit: number): string {
    if (text.length <= limit) return text;
    return text.slice(0, limit).trimEnd();
}

function isValidHttpUrl(value: string): boolean {
    try {
        const url = new URL(value);
        return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
        return false;
    }
}
