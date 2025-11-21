import { extractMediaDurationSeconds } from './duration.mjs';

const SERVICE_BADGES = {
    shopee: { label: 'Shopee Video', badge: 'bg-orange-500/20 text-orange-200 border-orange-400/30' },
    tiktok: { label: 'TikTok', badge: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/30' },
    pinterest: { label: 'Pinterest', badge: 'bg-rose-500/20 text-rose-100 border-rose-400/30' },
    youtube: { label: 'YouTube', badge: 'bg-red-500/20 text-red-200 border-red-400/30' },
    meta: { label: 'Instagram / Facebook', badge: 'bg-pink-500/20 text-pink-100 border-pink-400/30' },
    mercadolivre: { label: 'Mercado Livre', badge: 'bg-yellow-500/20 text-yellow-900 border-yellow-400/30' },
};

const FEEDBACK_VARIANTS = {
    error: {
        icon: 'alert-circle',
        classes: 'bg-red-500/10 border-red-500/20 text-red-300',
        message: 'Algo deu errado. Tente novamente.',
    },
    success: {
        icon: 'check-circle-2',
        classes: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200',
        message: 'Tudo certo!',
    },
    info: {
        icon: 'info',
        classes: 'bg-slate-800/60 border-slate-700 text-slate-200',
        message: '',
    },
};

const FEEDBACK_BASE = 'mt-4 p-3 border rounded-lg flex items-center justify-center gap-2 text-sm transition-colors';
const PROGRESS_ENABLED_SERVICES = new Set(['shopee', 'tiktok', 'pinterest']);
const VIDEO_DOWNLOAD_STAGES = ['receiving', 'resizing', 'quality', 'metadata', 'delivering', 'downloading'];
const STAGE_LABELS = {
    receiving: 'Recebendo vídeo',
    resizing: 'Redimensionando vídeo',
    quality: 'Conferindo qualidade',
    metadata: 'Removendo metadados',
    delivering: 'Enviando para você',
    downloading: 'Baixando no navegador',
};
const STAGE_STATUS_LABELS = {
    pending: 'Pendentes',
    active: 'Em andamento',
    completed: 'Concluído',
    error: 'Falhou',
};
const METADATA_TOAST_TIMEOUT = 6000;
const AI_DESCRIPTION_IDLE_MESSAGE = 'Peça para a IA gerar a descrição e a legenda do repost em PT-BR (máx. 150 caracteres).';
const AI_DESCRIPTION_CHAR_LIMIT = 150;

const state = {
    result: null,
    aiPlatform: 'Instagram',
    aiDescription: null,
    aiDescriptionSource: null,
    aiDescriptionGeneratedAt: null,
    socialCaption: null,
    socialCaptionSource: null,
    socialCaptionGeneratedAt: null,
};

const elements = {
    form: document.querySelector('[data-download-form]'),
    urlInput: document.querySelector('[data-url-input]'),
    downloadBtn: document.querySelector('[data-download-btn]'),
    downloadText: document.querySelector('[data-download-text]'),
    downloadSpinner: document.querySelector('[data-download-btn] [data-lucide="loader-2"]'),
    inputWrapper: document.querySelector('[data-input-wrapper]'),
    videoCardContainer: document.querySelector('[data-video-card]'),
    feedback: document.querySelector('[data-feedback]'),
    feedbackText: document.querySelector('[data-feedback-text]'),
    feedbackIcon: document.querySelector('[data-feedback-icon]'),
    footerYear: document.querySelector('[data-current-year]'),
    aiButtons: document.querySelectorAll('[data-ai-platform]'),
    aiTextarea: document.querySelector('[data-ai-textarea]'),
    aiButton: document.querySelector('[data-ai-generate]'),
    aiButtonText: document.querySelector('[data-ai-generate-text]'),
    aiButtonSpinner: document.querySelector('[data-ai-generate] [data-lucide="refresh-cw"]'),
    aiPlaceholder: document.querySelector('[data-ai-placeholder]'),
    aiResult: document.querySelector('[data-ai-result]'),
    aiCaption: document.querySelector('[data-ai-caption]'),
    aiHashtags: document.querySelector('[data-ai-hashtags]'),
    aiError: document.querySelector('[data-ai-error]'),
    metadataToast: document.querySelector('[data-metadata-toast]'),
    metadataToastText: document.querySelector('[data-metadata-toast-text]'),
};

let metadataToastTimer = null;
let downloadProgressController = null;
let downloadSocketChannel = null;

initialize();

function initialize() {
    if (elements.footerYear) {
        elements.footerYear.textContent = new Date().getFullYear();
    }
    refreshIcons();
    registerFormEvents();
    registerAiEvents();
    downloadProgressController = createDownloadProgressController();
    downloadSocketChannel = createDownloadSocket({
        onStage: (payload) => downloadProgressController.handleStageEvent(payload),
        onError: () => downloadProgressController.handleSocketError(),
    });
    downloadProgressController.setChannel(downloadSocketChannel);
}

function registerFormEvents() {
    if (!elements.form || !elements.urlInput) return;
    elements.form.addEventListener('submit', handleResolve);
}

function registerAiEvents() {
    elements.aiButtons?.forEach((btn) => {
        btn.addEventListener('click', () => {
            state.aiPlatform = btn.dataset.aiPlatform || state.aiPlatform;
            elements.aiButtons.forEach(button => {
                button.classList.remove('bg-brand-600', 'text-white');
                button.classList.add('bg-slate-700', 'text-slate-400', 'hover:bg-slate-600');
            });
            btn.classList.add('bg-brand-600', 'text-white');
            btn.classList.remove('bg-slate-700', 'text-slate-400');
        });
    });

    if (elements.aiButton) {
        elements.aiButton.addEventListener('click', () => {
            if (!elements.aiTextarea) return;
            const context = elements.aiTextarea.value.trim();
            if (!context) {
                showAiError('Conte um pouco sobre o vídeo antes de gerar.');
                return;
            }
            showAiError('Integração com IA em breve. Ainda estamos conectando ao Gemini.', false);
        });
    }

    document.querySelectorAll('[data-ai-copy]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const type = btn.dataset.aiCopy;
            const text = type === 'caption'
                ? elements.aiCaption?.textContent
                : elements.aiHashtags?.textContent;
            if (!text) {
                showAiError('Nada para copiar ainda.');
                return;
            }
            navigator.clipboard.writeText(text).then(() => {
                btn.classList.add('text-brand-200');
                setTimeout(() => btn.classList.remove('text-brand-200'), 1200);
            }).catch(() => showAiError('Não foi possível copiar automaticamente.'));
        });
    });
}

async function handleResolve(event) {
    event.preventDefault();
    if (!elements.urlInput) return;
    const link = elements.urlInput.value.trim();
    if (!link) {
        showFeedback('Cole um link válido para começar.', 'error');
        return;
    }

    hideFeedback();
    setResolveLoading(true);

    try {
        const response = await fetch('/api/resolve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ link }),
        });
        const payload = await safeJson(response);
        if (!response.ok) {
            throw new Error(payload?.error || 'Não foi possível resolver o link.');
        }
        state.result = normalizeResult(payload);
        renderVideoResult();
        showFeedback('Link pronto! Escolha como baixar.', 'success');
    } catch (error) {
        console.error(error);
        const message = error instanceof Error ? error.message : 'Falha ao resolver link.';
        showFeedback(message, 'error');
        state.result = null;
    } finally {
        setResolveLoading(false);
    }
}

function renderVideoResult() {
    if (!state.result || !elements.videoCardContainer || !elements.inputWrapper) {
        return;
    }

    const {
        service,
        title,
        author,
        thumbnail,
        durationSeconds,
        shareUrl,
        video,
        audio,
        caption,
    } = state.result;

    const badge = SERVICE_BADGES[service?.toLowerCase?.() || ''] || {
        label: service ? service.toUpperCase() : 'Vídeo',
        badge: 'bg-brand-900 text-brand-200 border-brand-700/60',
    };
    const durationLabel = formatDuration(durationSeconds) || '—';

    const hasVideo = Boolean(video?.url);
    const hasAudio = Boolean(audio?.url);

    state.aiDescription = null;
    state.aiDescriptionSource = null;
    state.aiDescriptionGeneratedAt = null;
    state.socialCaption = null;
    state.socialCaptionSource = null;
    state.socialCaptionGeneratedAt = null;

    const captionSection = buildCaptionSection(caption);
    const includeProgress = shouldDisplayProgress(service);
    const progressSection = includeProgress ? buildProgressMarkup() : '';
    const socialCaptionSection = hasVideo ? buildSocialCaptionSection() : '';

    const cardHtml = `
        <div class="w-full max-w-2xl mx-auto mt-8 bg-slate-800/50 backdrop-blur-md border border-slate-700 rounded-2xl overflow-hidden shadow-2xl animate-in fade-in slide-in-from-bottom-4 duration-500" data-card-root>
            <div class="p-6">
                <div class="flex flex-col md:flex-row gap-6">
                    <div class="relative w-full md:w-1/3 aspect-[9/16] md:aspect-auto md:h-48 rounded-xl overflow-hidden group">
                        <img src="${thumbnail}" alt="${escapeHtml(title)}" class="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110" />
                        <div class="absolute inset-0 bg-black/30 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                            <span class="text-white font-medium">Preview</span>
                        </div>
                    </div>
                    <div class="flex-1 flex flex-col justify-between py-2">
                        <div>
                            <div class="flex items-center gap-2 mb-2">
                                <span class="px-2 py-1 rounded text-xs font-bold border ${badge.badge}">${badge.label}</span>
                                <span class="text-slate-400 text-xs">${durationLabel}</span>
                            </div>
                            <h3 class="text-xl font-bold text-white mb-1 line-clamp-2">${escapeHtml(title)}</h3>
                            <p class="text-slate-400 text-sm">${escapeHtml(author)}</p>
                            ${captionSection}
                        </div>
                        <div class="mt-6 flex flex-col gap-3">
                            <button class="w-full bg-brand-600 hover:bg-brand-500 text-white font-semibold py-3 px-4 rounded-xl flex items-center justify-center gap-2 transition-all hover:shadow-[0_0_20px_rgba(45,212,191,0.3)] disabled:bg-slate-700 disabled:text-slate-400" data-action="download-video" ${hasVideo ? '' : 'disabled'}>
                                <i data-lucide="download" class="w-5 h-5"></i>
                                <span data-button-text>${hasVideo ? 'Download Vídeo' : 'Vídeo indisponível'}</span>
                            </button>
                            <div class="flex gap-3 flex-col sm:flex-row">
                                <button class="flex-1 bg-slate-700 hover:bg-slate-600 text-slate-200 py-2 px-4 rounded-xl text-sm font-medium transition-colors flex items-center justify-center gap-2 disabled:opacity-50" data-action="download-audio" ${hasAudio ? '' : 'disabled'}>
                                    <i data-lucide="music" class="w-4 h-4"></i>
                                    <span data-button-text>${hasAudio ? 'MP3' : 'Sem MP3'}</span>
                                </button>
                                <button class="flex-1 bg-slate-700 hover:bg-slate-600 text-slate-200 py-2 px-4 rounded-xl text-sm font-medium transition-colors" data-action="reset-flow">
                                    Colar novo link
                                </button>
                            </div>
                            ${progressSection}
                            ${socialCaptionSection}
                        </div>
                    </div>
                </div>
            </div>
            <div class="bg-slate-900/50 px-6 py-3 border-t border-slate-700 flex flex-wrap items-center justify-between gap-3">
                <div class="flex items-center gap-2 text-green-400 text-sm">
                    <i data-lucide="check-circle" class="w-4 h-4"></i>
                    <span>Mídia pronta para salvar</span>
                </div>
                ${shareUrl
                    ? `<button class="text-slate-400 hover:text-white text-sm flex items-center gap-1 transition-colors" data-action="open-source">
                        <i data-lucide="arrow-up-right" class="w-4 h-4"></i> Abrir original
                    </button>`
                    : ''}
            </div>
        </div>
    `;

    elements.videoCardContainer.innerHTML = cardHtml;
    elements.videoCardContainer.classList.remove('hidden');
    elements.inputWrapper.classList.add('hidden');

    resetAiDescriptionUI();
    resetSocialCaptionUI();
    downloadProgressController?.refreshContexts();
    wireVideoCardActions();
    refreshIcons();
    scrollToCard();
}

function wireVideoCardActions() {
    const container = elements.videoCardContainer;
    if (!container) return;
    const downloadVideoBtn = container.querySelector('[data-action="download-video"]');
    const downloadAudioBtn = container.querySelector('[data-action="download-audio"]');
    const resetBtn = container.querySelector('[data-action="reset-flow"]');
    const shareBtn = container.querySelector('[data-action="open-source"]');
    const copyCaptionBtn = container.querySelector('[data-action="copy-caption"]');
    const copyDescriptionBtn = container.querySelector('[data-action="copy-description"]');
    const generateSocialCaptionBtn = container.querySelector('[data-action="generate-social-caption"]');
    const copySocialCaptionBtn = container.querySelector('[data-action="copy-social-caption"]');

    if (downloadVideoBtn) {
        downloadVideoBtn.addEventListener('click', () => handleMediaDownload('video', downloadVideoBtn));
    }
    if (downloadAudioBtn) {
        downloadAudioBtn.addEventListener('click', () => handleMediaDownload('audio', downloadAudioBtn));
    }
    resetBtn?.addEventListener('click', resetFlow);
    if (shareBtn) {
        shareBtn.addEventListener('click', () => {
            openInNewTab(state.result?.shareUrl || state.result?.video?.url);
        });
    }
    if (copyCaptionBtn) {
        copyCaptionBtn.addEventListener('click', () => {
            copyCaption(state.result?.caption || '');
        });
    }
    if (copyDescriptionBtn) {
        copyDescriptionBtn.addEventListener('click', (event) => {
            event.preventDefault();
            copyAiDescription();
        });
    }
    if (generateSocialCaptionBtn) {
        generateSocialCaptionBtn.addEventListener('click', (event) => {
            event.preventDefault();
            handleGenerateSocialCaption(generateSocialCaptionBtn);
        });
    }
    if (copySocialCaptionBtn) {
        copySocialCaptionBtn.addEventListener('click', (event) => {
            event.preventDefault();
            copySocialCaption();
        });
    }
}

function buildCaptionSection(text) {
    if (!text || !text.trim()) {
        return '';
    }
    const formatted = formatCaptionForDisplay(text);
    return `
        <div class="mt-4 bg-slate-900/60 border border-slate-700 rounded-2xl p-4 text-left" data-caption-block>
            <div class="flex items-center justify-between mb-2">
                <span class="text-xs uppercase tracking-wide text-slate-400">Legenda</span>
                <button type="button" class="text-xs font-semibold text-brand-300 hover:text-brand-200 flex items-center gap-1" data-action="copy-caption">
                    <i data-lucide="copy" class="w-4 h-4"></i>
                    Copiar
                </button>
            </div>
            <p class="text-sm text-slate-200 leading-relaxed" data-caption-content>${formatted}</p>
        </div>
    `;
}

function buildSocialCaptionSection() {
    const helperMessage = AI_DESCRIPTION_IDLE_MESSAGE;
    return `
        <div class="bg-slate-900/40 border border-slate-800 rounded-2xl p-4 space-y-3" data-social-caption-card>
            <div class="flex items-start justify-between gap-4">
                <div>
                    <p class="text-xs uppercase tracking-wide text-slate-400">Descrição + Legenda IA</p>
                    <p class="text-sm text-slate-400" data-social-caption-status>${helperMessage}</p>
                </div>
                <button type="button" class="text-xs font-semibold px-3 py-1.5 rounded-lg bg-brand-600 text-white hover:bg-brand-500" data-action="generate-social-caption" data-label-default="Gerar">
                    Gerar
                </button>
            </div>
            <div class="space-y-3">
                <div>
                    <p class="text-xs uppercase tracking-wide text-slate-400">Descrição curta</p>
                    <p class="hidden text-sm text-slate-100 leading-relaxed" data-ai-description-text></p>
                    <div class="hidden text-xs text-slate-400" data-ai-description-meta></div>
                    <div class="hidden mt-2" data-ai-description-actions>
                        <button type="button" class="text-xs font-semibold text-slate-200 bg-slate-800 px-3 py-1.5 rounded-lg hover:bg-slate-700 transition" data-action="copy-description">
                            Copiar descrição
                        </button>
                    </div>
                </div>
                <div>
                    <p class="text-xs uppercase tracking-wide text-slate-400">Legenda de repost</p>
                    <p class="hidden text-sm text-slate-100 leading-relaxed" data-social-caption-text></p>
                    <div class="hidden text-xs text-slate-400" data-social-caption-meta></div>
                    <div class="hidden mt-2" data-social-caption-actions>
                        <button type="button" class="text-xs font-semibold text-slate-200 bg-slate-800 px-3 py-1.5 rounded-lg hover:bg-slate-700 transition" data-action="copy-social-caption">
                            Copiar legenda
                        </button>
                    </div>
                </div>
            </div>
        </div>
    `;
}

function buildProgressMarkup() {
    const items = VIDEO_DOWNLOAD_STAGES.map((stage) => `
        <li class="flex items-center gap-3 text-xs text-slate-400" data-progress-step="${stage}">
            <span class="relative flex h-3 w-3">
                <span class="absolute inline-flex h-full w-full rounded-full bg-slate-600 opacity-40"></span>
                <span class="relative inline-flex rounded-full h-3 w-3 bg-slate-400"></span>
            </span>
            <span class="flex-1">${STAGE_LABELS[stage] || stage}</span>
        </li>
    `).join('');
    return `
        <div class="mt-4" data-progress-wrapper>
            <div class="hidden rounded-2xl border border-slate-700 bg-slate-900/40 px-4 py-3 space-y-3" data-download-progress="primary" aria-live="polite">
                <div>
                    <p class="text-sm font-semibold text-white" data-progress-title>Preparando seu vídeo…</p>
                    <p class="text-xs text-slate-400" data-progress-message></p>
                </div>
                <ul class="space-y-2">
                    ${items}
                </ul>
            </div>
        </div>
    `;
}

function formatCaptionForDisplay(text) {
    return escapeHtml(text).replace(/\r?\n/g, '<br />');
}

function copyCaption(text) {
    if (!text) {
        showFeedback('Nenhuma legenda disponível.', 'error');
        return;
    }
    navigator.clipboard.writeText(text).then(() => {
        showFeedback('Legenda copiada!', 'success');
    }).catch(() => {
        showFeedback('Não foi possível copiar automaticamente.', 'error');
    });
}

async function handleMediaDownload(mediaType, button) {
    if (!state.result) return;
    const selection = mediaType === 'audio' ? state.result.audio : state.result.video;
    if (!selection?.url) {
        showFeedback('Não encontramos o arquivo para este formato.', 'error');
        return;
    }

    setButtonLoading(button, true, mediaType === 'audio' ? 'Preparando MP3...' : 'Preparando...');
    const shouldTrackProgress = mediaType === 'video' && shouldDisplayProgress(state.result?.service);
    let progressHandle = null;
    let progressDownloadId = null;
    if (shouldTrackProgress && downloadProgressController) {
        downloadProgressController.refreshContexts();
        progressHandle = downloadProgressController.begin('primary');
        progressDownloadId = progressHandle?.downloadId || null;
    }

    try {
        const requestUrl = buildDownloadRequest(selection, mediaType, { downloadId: progressDownloadId });
        const response = await fetch(requestUrl);
        if (progressHandle && downloadProgressController?.markClientStage) {
            downloadProgressController.markClientStage(progressHandle, 'downloading', 'active');
        }
        if (!response.ok) {
            throw new Error('Falha ao iniciar o download.');
        }
        const blob = await response.blob();
        handleMetadataHeaders(response, mediaType);
        const contentDisposition = response.headers.get('Content-Disposition');
        const fileName = extractFileNameFromContentDisposition(contentDisposition)
            || buildFallbackFileName(selection.fileName, mediaType);
        const objectUrl = URL.createObjectURL(blob);
        triggerBrowserDownload(objectUrl, fileName);
        showFeedback('Download preparado com sucesso.', 'success');
        if (progressHandle) {
            downloadProgressController.finish(progressHandle, { success: true });
        }
    } catch (error) {
        console.error(error);
        const message = error instanceof Error ? error.message : 'Erro ao baixar.';
        showFeedback(message, 'error');
        if (progressHandle) {
            downloadProgressController.finish(progressHandle, { success: false });
        }
    } finally {
        setButtonLoading(button, false);
    }
}

function buildDownloadRequest(selection, mediaType, extra = {}) {
    const params = new URLSearchParams();
    params.set('url', selection.url);
    if (Array.isArray(selection.fallbackUrls)) {
        selection.fallbackUrls.filter(Boolean).forEach(url => params.append('fallback', url));
    }
    if (mediaType === 'audio') {
        params.set('type', 'audio');
    }
    if (state.result?.service) {
        params.set('service', state.result.service);
    }
    if (state.result?.shareUrl) {
        params.set('sourceUrl', state.result.shareUrl);
    }
    if (Number.isFinite(state.result?.durationSeconds)) {
        params.set('duration', String(Math.round(state.result.durationSeconds)));
    }
    if (extra.downloadId) {
        params.set('downloadId', extra.downloadId);
    }
    return `/api/download?${params.toString()}`;
}

function resetFlow() {
    state.result = null;
    state.aiDescription = null;
    state.aiDescriptionSource = null;
    state.aiDescriptionGeneratedAt = null;
    if (elements.videoCardContainer) {
        elements.videoCardContainer.classList.add('hidden');
        elements.videoCardContainer.innerHTML = '';
    }
    elements.inputWrapper?.classList.remove('hidden');
    elements.urlInput && (elements.urlInput.value = '');
    hideFeedback();
    hideMetadataToast();
    resetAiDescriptionUI();
    resetSocialCaptionUI();
    refreshIcons();
}

function setResolveLoading(isLoading) {
    if (!elements.downloadBtn || !elements.downloadText || !elements.downloadSpinner) {
        return;
    }
    elements.downloadBtn.disabled = isLoading;
    elements.downloadText.textContent = isLoading ? 'Buscando...' : 'Download';
    elements.downloadSpinner.classList.toggle('hidden', !isLoading);
}

function setButtonLoading(button, isLoading, loadingLabel) {
    if (!button) return;
    const textEl = button.querySelector('[data-button-text]');
    if (isLoading) {
        if (!button.dataset.originalLabel && textEl) {
            button.dataset.originalLabel = textEl.textContent || '';
        }
        button.disabled = true;
        if (textEl && loadingLabel) {
            textEl.textContent = loadingLabel;
        }
        button.classList.add('opacity-80');
    } else {
        button.disabled = false;
        if (textEl && button.dataset.originalLabel) {
            textEl.textContent = button.dataset.originalLabel;
        }
        button.classList.remove('opacity-80');
    }
}

function showFeedback(message, variant = 'info') {
    const box = elements.feedback;
    if (!box || !elements.feedbackText || !elements.feedbackIcon) return;
    const config = FEEDBACK_VARIANTS[variant] || FEEDBACK_VARIANTS.info;
    elements.feedbackText.textContent = message || config.message;
    elements.feedbackIcon.setAttribute('data-lucide', config.icon);
    box.className = `${FEEDBACK_BASE} ${config.classes}`;
    box.classList.remove('hidden');
    refreshIcons();
}

function hideFeedback() {
    elements.feedback?.classList.add('hidden');
}

function handleMetadataHeaders(response, mediaType) {
    if (!response) return;
    const metadataHeader = response.headers.get('X-Metadata-Cleaned');
    if (metadataHeader === 'true') {
        showMetadataToast('Arquivo livre de metadados');
    } else if (metadataHeader === 'false') {
        showMetadataToast('Não foi possível remover todos os metadados.', true);
    } else if (mediaType !== 'audio') {
        hideMetadataToast();
    }
}

function showMetadataToast(message, isWarning = false) {
    const toast = elements.metadataToast;
    const text = elements.metadataToastText;
    if (!toast || !text) return;
    text.textContent = message;
    toast.classList.remove('hidden');
    toast.classList.toggle('text-red-200', isWarning);
    toast.classList.toggle('text-emerald-200', !isWarning);
    clearTimeout(metadataToastTimer);
    metadataToastTimer = window.setTimeout(() => {
        hideMetadataToast();
    }, METADATA_TOAST_TIMEOUT);
    refreshIcons();
}

function hideMetadataToast() {
    const toast = elements.metadataToast;
    if (!toast) return;
    toast.classList.add('hidden');
}

function updateAiDescriptionUI(result) {
    const card = getSocialCaptionCard();
    if (!card || !result?.description) {
        return;
    }
    const textEl = card.querySelector('[data-ai-description-text]');
    const metaEl = card.querySelector('[data-ai-description-meta]');
    const actionsEl = card.querySelector('[data-ai-description-actions]');
        const statusEl = card.querySelector('[data-social-caption-status]');

    if (textEl) {
        textEl.textContent = result.description;
        textEl.classList.remove('hidden');
    }
    if (actionsEl) {
        actionsEl.classList.remove('hidden');
    }
    if (statusEl) {
        statusEl.textContent = result.source === 'cache'
            ? 'Descrição reaproveitada do histórico.'
            : 'Descrição gerada agora.';
        statusEl.classList.remove('text-red-300');
    }
    if (metaEl) {
        metaEl.textContent = buildAiDescriptionMeta(result.source, result.generatedAt);
        metaEl.classList.remove('hidden');
    }
}

function resetAiDescriptionUI() {
    const card = getSocialCaptionCard();
    if (!card) return;
    const textEl = card.querySelector('[data-ai-description-text]');
    const metaEl = card.querySelector('[data-ai-description-meta]');
    const actionsEl = card.querySelector('[data-ai-description-actions]');
        const statusEl = card.querySelector('[data-social-caption-status]');
    textEl?.classList.add('hidden');
    metaEl?.classList.add('hidden');
    actionsEl?.classList.add('hidden');
    if (metaEl) metaEl.textContent = '';
    if (statusEl) {
        statusEl.textContent = AI_DESCRIPTION_IDLE_MESSAGE;
        statusEl.classList.remove('text-red-300');
    }
}

function copyAiDescription() {
    const text = state.aiDescription;
    if (!text) {
        showFeedback('Nenhuma descrição disponível para copiar.', 'error');
        return;
    }
    navigator.clipboard.writeText(text).then(() => {
        showFeedback('Descrição copiada!', 'success');
    }).catch(() => {
        showFeedback('Não foi possível copiar automaticamente.', 'error');
    });
}

function buildAiDescriptionMeta(source, generatedAt) {
    const timestamp = formatTimestamp(generatedAt);
    if (source === 'cache' && timestamp) {
        return `Reaproveitada em ${timestamp}`;
    }
    if (source === 'live' && timestamp) {
        return `Gerada em ${timestamp}`;
    }
    return timestamp || '';
}

function formatTimestamp(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return '';
    }
    return date.toLocaleString('pt-BR', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
    }).replace('.', '');
}

async function handleGenerateSocialCaption(button) {
    if (!state.result?.linkHash) {
        showFeedback('Resolva um vídeo antes de gerar a legenda.', 'error');
        return;
    }
    if (!state.result?.video?.url) {
        showFeedback('Nenhum vídeo disponível para análise.', 'error');
        return;
    }
    setSocialCaptionLoading(button, true);
    try {
        const response = await fetch('/api/ai/video/social-caption', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ linkHash: state.result.linkHash, videoUrl: state.result.video.url }),
        });
        const data = await safeJson(response);
        if (!response.ok) {
            throw new Error(data?.error || 'Falha ao gerar a legenda social.');
        }
        state.aiDescription = data?.description || '';
        state.aiDescriptionSource = data?.descriptionSource || data?.source || 'live';
        state.aiDescriptionGeneratedAt = data?.generatedAt || new Date().toISOString();
        state.socialCaption = data?.caption || '';
        state.socialCaptionSource = data?.captionSource || data?.source || 'live';
        state.socialCaptionGeneratedAt = data?.generatedAt || new Date().toISOString();
        updateAiDescriptionUI({
            description: state.aiDescription,
            source: state.aiDescriptionSource,
            generatedAt: state.aiDescriptionGeneratedAt,
        });
        updateSocialCaptionUI({
            caption: state.socialCaption,
            source: state.socialCaptionSource,
            generatedAt: state.socialCaptionGeneratedAt,
        });
        showFeedback('Legenda pronta!', 'success');
    } catch (error) {
        const message = error instanceof Error ? error.message : 'Não foi possível gerar a legenda social.';
        showFeedback(message, 'error');
        const card = getSocialCaptionCard();
        const statusEl = card?.querySelector('[data-social-caption-status]');
        if (statusEl) {
            statusEl.textContent = message;
            statusEl.classList.add('text-red-300');
        }
    } finally {
        setSocialCaptionLoading(button, false);
    }
}

function setSocialCaptionLoading(button, isLoading) {
    const card = getSocialCaptionCard();
    const statusEl = card?.querySelector('[data-social-caption-status]');
    if (statusEl && statusEl.classList.contains('text-red-300')) {
        statusEl.classList.remove('text-red-300');
    }
    if (statusEl && isLoading) {
        statusEl.textContent = 'Gerando descrição e legenda...';
    } else if (statusEl && !state.socialCaption) {
                statusEl.textContent = AI_DESCRIPTION_IDLE_MESSAGE;
    }
    if (!button) return;
    if (!button.dataset.labelDefault) {
        button.dataset.labelDefault = button.textContent || 'Gerar';
    }
    button.disabled = isLoading;
    button.classList.toggle('opacity-70', isLoading);
    button.textContent = isLoading ? 'Gerando...' : button.dataset.labelDefault;
}

function getSocialCaptionCard() {
    return elements.videoCardContainer?.querySelector('[data-social-caption-card]') || null;
}

function updateSocialCaptionUI(result) {
    const card = getSocialCaptionCard();
    if (!card || !result?.caption) {
        return;
    }
    const textEl = card.querySelector('[data-social-caption-text]');
    const metaEl = card.querySelector('[data-social-caption-meta]');
    const actionsEl = card.querySelector('[data-social-caption-actions]');
    const statusEl = card.querySelector('[data-social-caption-status]');

    if (textEl) {
        textEl.textContent = result.caption;
        textEl.classList.remove('hidden');
    }
    if (actionsEl) {
        actionsEl.classList.remove('hidden');
    }
    if (statusEl) {
        statusEl.textContent = result.source === 'cache'
            ? 'Legenda reaproveitada do histórico.'
            : 'Legenda criada agora.';
        statusEl.classList.remove('text-red-300');
    }
    if (metaEl) {
        metaEl.textContent = buildAiDescriptionMeta(result.source, result.generatedAt);
        metaEl.classList.remove('hidden');
    }
}

function resetSocialCaptionUI() {
    const card = getSocialCaptionCard();
    if (!card) return;
    const textEl = card.querySelector('[data-social-caption-text]');
    const metaEl = card.querySelector('[data-social-caption-meta]');
    const actionsEl = card.querySelector('[data-social-caption-actions]');
    const statusEl = card.querySelector('[data-social-caption-status]');
    textEl?.classList.add('hidden');
    metaEl?.classList.add('hidden');
    actionsEl?.classList.add('hidden');
    if (metaEl) metaEl.textContent = '';
    if (statusEl) {
                statusEl.textContent = AI_DESCRIPTION_IDLE_MESSAGE;
        statusEl.classList.remove('text-red-300');
    }
}

function copySocialCaption() {
    const text = state.socialCaption;
    if (!text) {
        showFeedback('Nenhuma legenda disponível para copiar.', 'error');
        return;
    }
    navigator.clipboard.writeText(text).then(() => {
        showFeedback('Legenda copiada!', 'success');
    }).catch(() => {
        showFeedback('Não foi possível copiar automaticamente.', 'error');
    });
}

function showAiError(message, persistent = true) {
    if (!elements.aiError) return;
    elements.aiError.textContent = message;
    elements.aiError.classList.remove('hidden');
    if (!persistent) {
        setTimeout(() => elements.aiError?.classList.add('hidden'), 3000);
    }
}

function scrollToCard() {
    if (!elements.videoCardContainer) return;
    const top = elements.videoCardContainer.getBoundingClientRect().top + window.scrollY - 80;
    window.scrollTo({ top, behavior: 'smooth' });
}

function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
        window.lucide.createIcons();
    }
}

function triggerBrowserDownload(objectUrl, fileName) {
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = fileName || 'svdown-download.mp4';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
}

function buildFallbackFileName(originalName, mediaType) {
    const extension = mediaType === 'audio' ? '.mp3' : '.mp4';
    const sanitizedOriginal = sanitizeFileName(originalName || '');
    if (sanitizedOriginal) {
        return ensureExtension(sanitizedOriginal, extension);
    }
    const now = new Date();
    const pad = value => value.toString().padStart(2, '0');
    const timestamp = [
        now.getUTCFullYear(),
        pad(now.getUTCMonth() + 1),
        pad(now.getUTCDate()),
        pad(now.getUTCHours()),
        pad(now.getUTCMinutes()),
        pad(now.getUTCSeconds()),
    ].join('');
    return `SVDown-${timestamp}${extension}`;
}

function ensureExtension(fileName, extension) {
    return fileName.endsWith(extension) ? fileName : `${fileName}${extension}`;
}

function sanitizeFileName(name) {
    return name.replace(/[<>:"/\\|?*\x00-\x1F]/g, '').trim();
}

function extractFileNameFromContentDisposition(headerValue) {
    if (!headerValue) return '';
    const filenameStarMatch = headerValue.match(/filename\*\s*=\s*(?:UTF-8'')?([^;]+)/i);
    if (filenameStarMatch?.[1]) {
        const candidate = decodeAndSanitizeFileName(filenameStarMatch[1]);
        if (candidate) return candidate;
    }
    const filenameMatch = headerValue.match(/filename\s*=\s*\"?([^\";]+)\"?/i);
    if (filenameMatch?.[1]) {
        const candidate = decodeAndSanitizeFileName(filenameMatch[1]);
        if (candidate) return candidate;
    }
    return '';
}

function decodeAndSanitizeFileName(rawValue) {
    if (!rawValue) return '';
    const trimmed = rawValue.trim().replace(/^\"|\"$/g, '');
    if (!trimmed) return '';
    let decoded = trimmed;
    try {
        decoded = decodeURIComponent(trimmed);
    } catch {
        decoded = trimmed;
    }
    return sanitizeFileName(decoded);
}

function normalizeResult(payload) {
    const durationSeconds =
        extractMediaDurationSeconds(payload, 'video') ??
        extractMediaDurationSeconds(payload, 'audio') ??
        null;
    return {
        service: payload?.service || null,
        video: payload?.video || null,
        audio: payload?.audio || null,
        shareUrl: resolveShareUrl(payload),
        linkHash: payload?.linkHash || '',
        title: resolveTitle(payload),
        description: typeof payload?.description === 'string' ? payload.description : '',
        author: resolveAuthor(payload),
        thumbnail: resolveThumbnail(payload),
        caption: resolveCaption(payload),
        durationSeconds,
        raw: payload || null,
    };
}

function resolveShareUrl(data) {
    const candidates = [
        data?.shareUrl,
        data?.pageProps?.mediaInfo?.video?.shareUrl,
        data?.pageProps?.shareUrl,
        data?.extras?.shareUrl,
        data?.video?.url,
    ];
    return firstString(candidates);
}

function resolveTitle(data) {
    const candidates = [
        data?.title,
        data?.description,
        data?.pageProps?.mediaInfo?.video?.caption,
        data?.pageProps?.videoInfo?.title,
        data?.extras?.title,
    ];
    return firstString(candidates) || 'Vídeo resolvido';
}

function resolveAuthor(data) {
    const candidates = [
        data?.pageProps?.mediaInfo?.userInfo?.videoUserName,
        data?.pageProps?.mediaInfo?.userInfo?.nickname,
        data?.pageProps?.mediaInfo?.userInfo?.uniqueId,
        data?.pageProps?.videoInfo?.author,
        data?.extras?.author,
        data?.extras?.uploader,
    ];
    return firstString(candidates) || 'Criador desconhecido';
}

function resolveCaption(data) {
    const candidates = [
        data?.description,
        data?.pageProps?.mediaInfo?.video?.caption,
        data?.pageProps?.videoInfo?.caption,
        data?.extras?.caption,
    ];
    return firstString(candidates) || '';
}

function resolveThumbnail(data) {
    const candidates = [
        data?.thumbnail,
        data?.pageProps?.mediaInfo?.video?.cover,
        data?.pageProps?.videoInfo?.cover,
        data?.pageProps?.videoInfo?.poster,
        data?.extras?.thumbnail,
        data?.extras?.cover,
    ];
    return firstString(candidates) || `https://picsum.photos/seed/${Date.now() % 1000}/400/700`;
}

function formatDuration(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return null;
    const total = Math.round(seconds);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    if (hours > 0) {
        return `${hours}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${minutes}:${secs.toString().padStart(2, '0')}`;
}

async function safeJson(response) {
    try {
        return await response.json();
    } catch {
        return null;
    }
}

function firstString(candidates = []) {
    for (const candidate of candidates) {
        if (typeof candidate === 'string') {
            const trimmed = candidate.trim();
            if (trimmed) {
                return trimmed;
            }
        }
    }
    return '';
}

function openInNewTab(url) {
    if (!url) return;
    window.open(url, '_blank', 'noopener,noreferrer');
}

function shouldDisplayProgress(service) {
    if (!service) return false;
    return PROGRESS_ENABLED_SERVICES.has(service.toLowerCase?.() || service);
}

function escapeHtml(value = '') {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function createDownloadProgressController() {
    const contexts = new Map();
    const downloadToContext = new Map();
    let channel = null;

    function refreshContexts() {
        contexts.clear();
        document.querySelectorAll('[data-download-progress]').forEach((container) => {
            const contextKey = container.getAttribute('data-download-progress');
            if (!contextKey) return;
            const steps = {};
            VIDEO_DOWNLOAD_STAGES.forEach((stage) => {
                const stepElement = container.querySelector(`[data-progress-step="${stage}"]`);
                if (stepElement) {
                    steps[stage] = stepElement;
                    setStepState(stepElement, 'pending');
                }
            });
            contexts.set(contextKey, {
                element: container,
                steps,
                title: container.querySelector('[data-progress-title]'),
                message: container.querySelector('[data-progress-message]'),
                currentId: null,
                hideTimer: null,
            });
            container.classList.add('hidden');
            container.setAttribute('aria-hidden', 'true');
        });
    }

    function setChannel(nextChannel) {
        channel = nextChannel;
    }

    function begin(contextKey) {
        const ctx = contexts.get(contextKey);
        if (!ctx) return null;
        clearTimeout(ctx.hideTimer);
        ctx.hideTimer = null;
        Object.values(ctx.steps).forEach((step) => setStepState(step, 'pending'));
        if (ctx.message) {
            ctx.message.textContent = STAGE_STATUS_LABELS.pending;
            ctx.message.classList.remove('text-red-300');
        }
        const downloadId = generateDownloadId();
        ctx.currentId = downloadId;
        downloadToContext.set(downloadId, contextKey);
        ctx.element.classList.remove('hidden');
        ctx.element.setAttribute('aria-hidden', 'false');
        channel?.subscribe?.(downloadId);
        return { downloadId, contextKey };
    }

    function finish(handle, { success }) {
        if (!handle) return;
        const ctx = contexts.get(handle.contextKey);
        if (!ctx || ctx.currentId !== handle.downloadId) return;
        Object.values(ctx.steps).forEach((step) => setStepState(step, success ? 'completed' : 'error'));
        if (ctx.message) {
            ctx.message.textContent = success ? 'Download concluído!' : 'Erro durante o download.';
            ctx.message.classList.toggle('text-red-300', !success);
        }
        scheduleHide(ctx);
        downloadToContext.delete(handle.downloadId);
        channel?.release?.(handle.downloadId);
        ctx.currentId = null;
    }

    function markClientStage(handle, stage, status) {
        if (!handle) return;
        const ctx = contexts.get(handle.contextKey);
        if (!ctx || ctx.currentId !== handle.downloadId) return;
        const step = ctx.steps[stage];
        if (!step) return;
        setStepState(step, status);
        if (ctx.message) {
            const label = STAGE_LABELS[stage] || stage;
            ctx.message.textContent = `${label} — ${STAGE_STATUS_LABELS[status] || ''}`;
            ctx.message.classList.toggle('text-red-300', status === 'error');
        }
    }

    function handleStageEvent(payload = {}) {
        const { downloadId, stage, status } = payload;
        if (!downloadToContext.has(downloadId) || !VIDEO_DOWNLOAD_STAGES.includes(stage)) return;
        const contextKey = downloadToContext.get(downloadId);
        if (!contextKey) return;
        const ctx = contexts.get(contextKey);
        if (!ctx || ctx.currentId !== downloadId) return;
        const nextStatus = status || 'pending';
        markClientStage({ contextKey, downloadId }, stage, nextStatus);
        if (nextStatus === 'error') {
            finish({ contextKey, downloadId }, { success: false });
        } else if (stage === 'downloading' && nextStatus === 'completed') {
            finish({ contextKey, downloadId }, { success: true });
        }
    }

    function handleSocketError() {
        contexts.forEach((ctx) => {
            if (ctx.currentId && ctx.message) {
                ctx.message.textContent = 'Sem conexão com o progresso em tempo real.';
                ctx.message.classList.add('text-red-300');
            }
        });
    }

    function scheduleHide(ctx) {
        ctx.hideTimer = window.setTimeout(() => {
            ctx.element.classList.add('hidden');
            ctx.element.setAttribute('aria-hidden', 'true');
        }, 2000);
    }

    function setStepState(stepElement, state) {
        const indicator = stepElement.querySelector('span.relative.inline-flex');
        stepElement.classList.remove('text-slate-400', 'text-emerald-300', 'text-white', 'text-red-300');
        if (state === 'completed') {
            stepElement.classList.add('text-emerald-300');
        } else if (state === 'active') {
            stepElement.classList.add('text-white');
        } else if (state === 'error') {
            stepElement.classList.add('text-red-300');
        } else {
            stepElement.classList.add('text-slate-400');
        }
        if (indicator) {
            indicator.classList.remove('bg-slate-400', 'bg-emerald-400', 'bg-red-400', 'bg-white');
            if (state === 'completed') {
                indicator.classList.add('bg-emerald-400');
            } else if (state === 'active') {
                indicator.classList.add('bg-white');
            } else if (state === 'error') {
                indicator.classList.add('bg-red-400');
            } else {
                indicator.classList.add('bg-slate-400');
            }
        }
    }

    return {
        refreshContexts,
        setChannel,
        begin,
        finish,
        markClientStage,
        handleStageEvent,
        handleSocketError,
    };
}

function createDownloadSocket(handlers = {}) {
    if (typeof WebSocket === 'undefined') {
        return {
            subscribe() {
                handlers.onError?.();
            },
            release() {},
        };
    }

    let socket = null;
    const pendingIds = new Set();
    const activeIds = new Set();

    function ensureSocket() {
        if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
            return;
        }
        const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
        socket = new WebSocket(`${protocol}://${window.location.host}`);
        socket.addEventListener('open', flushQueue);
        socket.addEventListener('message', handleMessage);
        socket.addEventListener('close', () => {
            socket = null;
            if (activeIds.size > 0) {
                handlers.onError?.();
                window.setTimeout(() => {
                    ensureSocket();
                }, 1500);
            }
        });
        socket.addEventListener('error', () => socket?.close());
    }

    function handleMessage(event) {
        try {
            const data = JSON.parse(event.data);
            if (data.type === 'download_stage') {
                handlers.onStage?.(data);
            } else if (data.type === 'download_error') {
                handlers.onError?.();
            }
        } catch (error) {
            console.error('SVDown v2: falha no socket', error);
        }
    }

    function flushQueue() {
        if (!socket || socket.readyState !== WebSocket.OPEN) {
            return;
        }
        pendingIds.forEach((downloadId) => {
            socket.send(JSON.stringify({ type: 'download_subscribe', downloadId }));
            pendingIds.delete(downloadId);
        });
    }

    return {
        subscribe(downloadId) {
            if (!downloadId) return;
            activeIds.add(downloadId);
            pendingIds.add(downloadId);
            ensureSocket();
            flushQueue();
        },
        release(downloadId) {
            if (!downloadId) return;
            activeIds.delete(downloadId);
            pendingIds.delete(downloadId);
        },
    };
}

function generateDownloadId() {
    if (window.crypto?.randomUUID) {
        return window.crypto.randomUUID();
    }
    const randomPart = Math.random().toString(36).slice(2, 10);
    return `dl-${Date.now().toString(36)}-${randomPart}`;
}
