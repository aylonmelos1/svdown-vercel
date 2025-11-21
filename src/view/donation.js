const donationBlocks = document.querySelectorAll('.donation-blurb');
const donationModal = document.querySelector('[data-pix-modal]');
const donationModalDialog = donationModal?.querySelector('.donation-modal__dialog') || null;
const donationModalAmountInput = donationModal?.querySelector('[data-pix-amount]') || null;
const donationModalFeedback = donationModal?.querySelector('[data-pix-amount-feedback]') || null;
const donationModalPayloadDisplay = donationModal?.querySelector('[data-pix-display-payload]') || null;
const donationModalPayloadBubble = donationModal?.querySelector('[data-pix-payload-bubble]') || null;
const donationModalQrWrapper = donationModal?.querySelector('[data-pix-qr]') || null;
const donationModalQrImage = donationModalQrWrapper?.querySelector('[data-pix-qr-image]') || null;
const donationModalDismissTriggers = donationModal ? donationModal.querySelectorAll('[data-pix-dismiss]') : [];
const donationModalQuickButtons = donationModal ? donationModal.querySelectorAll('[data-pix-quick]') : [];
const toast = document.getElementById('toast');

if (donationBlocks.length || donationModal) {
    const lang = document.body?.dataset?.lang === 'en' ? 'en' : 'pt';
    const translations = {
        pt: {
            pixCopyFeedback: 'Chave PIX copiada. Obrigado pelo apoio!',
            pixCopyToast: 'Chave PIX copiada! Obrigado pelo apoio ❤',
            pixCopyFailed: 'Não foi possível copiar a chave PIX.',
            pixPayloadCopyFeedback: 'Código PIX copiado. Obrigado pelo apoio!',
            pixPayloadCopyToast: 'Código PIX copiado! Obrigado pelo apoio ❤',
            pixPayloadCopyFailed: 'Não foi possível copiar o código PIX.',
            pixPayloadUnavailable: 'Não foi possível preparar o código PIX no momento.',
            pixPayloadPlaceholder: 'Informe um valor para gerar o código PIX.',
            pixPayloadLoading: 'Gerando o QR Code do PIX...',
            pixAmountInvalid: 'Valor inválido. Use números e até duas casas decimais.',
            pixAmountReady: 'Código atualizado para {{value}}.',
            pixAmountReadyNoValue: 'Código gerado sem valor definido. Você pode informar no app do banco.',
            copied: 'Copiado!',
            copyHint: 'Toque para copiar'
        },
        en: {
            pixCopyFeedback: 'PIX key copied. Thanks for the support!',
            pixCopyToast: 'PIX key copied! Thanks for the support ❤',
            pixCopyFailed: 'Could not copy the PIX key.',
            pixPayloadCopyFeedback: 'PIX payload copied. Thanks for the support!',
            pixPayloadCopyToast: 'PIX payload copied! Thanks for the support ❤',
            pixPayloadCopyFailed: 'Could not copy the PIX payload.',
            pixPayloadUnavailable: 'We could not prepare the PIX payload right now.',
            pixPayloadPlaceholder: 'Enter an amount to generate the PIX code.',
            pixPayloadLoading: 'Preparing your PIX QR code...',
            pixAmountInvalid: 'Invalid amount. Use numbers with up to two decimal places.',
            pixAmountReady: 'PIX code updated for {{value}}.',
            pixAmountReadyNoValue: 'PIX code generated without a predefined amount. You can set it in your banking app.',
            copied: 'Copied!',
            copyHint: 'Tap to copy'
        }
    };

    const tr = (key) => {
        const table = translations[lang] || translations.pt;
        return table[key] ?? translations.pt[key] ?? key;
    };

    const donationContext = {
        payload: '',
        lastValidAmount: 0,
        rawAmountInput: '',
        defaultAmount: lang === 'en' ? '10.00' : '10,00'
    };
    let donationPayloadRequestId = 0;

    let lastFocusedElement = null;
    let payloadBubbleTimer = null;

    donationBlocks.forEach(block => initDonationBlock(block));
    if (donationModal) {
        donationModalDismissTriggers.forEach(trigger => {
            trigger.addEventListener('click', closeDonationModal);
        });
        donationModalAmountInput?.addEventListener('input', () => {
            void updateDonationPayload(donationModalAmountInput.value, { formatInput: false });
        });
        donationModalQuickButtons.forEach(button => {
            button.addEventListener('click', () => selectQuickAmount(button));
        });
        donationModalPayloadDisplay?.addEventListener('click', handlePayloadCopy);
        donationModalPayloadDisplay?.addEventListener('keydown', event => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                handlePayloadCopy();
            }
        });
        document.addEventListener('keydown', handleDonationModalKeydown);
        setPayloadBubbleDefault();
        if (donationModalPayloadDisplay) {
            donationModalPayloadDisplay.textContent = tr('pixPayloadPlaceholder');
            donationModalPayloadDisplay.classList.add('empty');
            donationModalPayloadDisplay.setAttribute('aria-label', tr('pixPayloadPlaceholder'));
        }
    }

    function initDonationBlock(container) {
        if (!container) return;
        const openButton = container.querySelector('[data-pix-open]');
        if (!openButton) return;
        openButton.addEventListener('click', () => openDonationModal());
    }

    function openDonationModal() {
        if (!donationModal) return;
        donationContext.payload = '';
        donationContext.lastValidAmount = 0;
        donationContext.rawAmountInput = donationContext.defaultAmount || '';

        resetModalFeedback();
        setPayloadBubbleDefault();
        updatePayloadDisplay(tr('pixPayloadPlaceholder'), true);
        hideQr();

        if (donationModalAmountInput) {
            donationModalAmountInput.value = donationContext.rawAmountInput;
        }
        void updateDonationPayload(donationContext.rawAmountInput);

        lastFocusedElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        donationModal.classList.remove('hidden');
        document.body.classList.add('modal-open');
        requestAnimationFrame(() => {
            donationModalAmountInput?.focus();
            donationModalAmountInput?.select();
        });
    }

    function closeDonationModal() {
        if (!donationModal) return;
        donationModal.classList.add('hidden');
        document.body.classList.remove('modal-open');
        if (donationModalQrImage) {
            donationModalQrImage.removeAttribute('src');
        }
        setPayloadBubbleDefault();
        if (lastFocusedElement && typeof lastFocusedElement.focus === 'function') {
            try {
                lastFocusedElement.focus();
            } catch (_) {
                // ignore focus errors
            }
        }
        lastFocusedElement = null;
    }

    function selectQuickAmount(button) {
        if (!button || !donationModalAmountInput) return;
        const rawValue = Number(button.getAttribute('data-pix-quick'));
        if (!Number.isFinite(rawValue) || rawValue <= 0) return;
        const formatted = formatPixAmountForInput(rawValue);
        donationModalAmountInput.value = formatted;
        void updateDonationPayload(formatted);
        donationModalAmountInput.focus();
        donationModalAmountInput.select();
    }

    function handlePayloadCopy() {
        if (!donationContext.payload) {
            updateModalFeedback(tr('pixPayloadUnavailable'), true);
            showToast(tr('pixPayloadUnavailable'), true);
            return;
        }
        copyTextValue(
            donationContext.payload,
            tr('pixPayloadCopyFeedback'),
            tr('pixPayloadCopyToast'),
            tr('pixPayloadCopyFailed')
        );
        showPayloadBubbleCopied();
    }

    async function updateDonationPayload(rawValue, options = {}) {
        const parsed = parsePixAmount(rawValue);
        if (parsed.error) {
            donationContext.payload = '';
            donationContext.lastValidAmount = 0;
            updateModalFeedback(parsed.error, true);
            updatePayloadDisplay(tr('pixPayloadPlaceholder'), true);
            hideQr();
            setPayloadBubbleDefault();
            return;
        }

        if (parsed.hasInput) {
            donationContext.rawAmountInput = parsed.formatted;
            if (donationModalAmountInput && options.formatInput !== false) {
                donationModalAmountInput.value = parsed.formatted;
            }
        } else {
            donationContext.rawAmountInput = '';
        }

        const hasAmount = parsed.hasInput && Number.isFinite(parsed.amount) && parsed.amount > 0;
        donationContext.lastValidAmount = hasAmount ? parsed.amount : 0;
        donationContext.payload = '';

        const requestId = ++donationPayloadRequestId;
        updateModalFeedback(tr('pixPayloadLoading'), false);
        updatePayloadDisplay(tr('pixPayloadPlaceholder'), true);
        hideQr();
        setPayloadBubbleDefault();

        try {
            const pixData = await requestPixPayload(hasAmount ? parsed.amount : undefined);
            if (requestId !== donationPayloadRequestId) {
                return;
            }

            const payload = pixData?.payload || '';
            if (!payload) {
                throw new Error(tr('pixPayloadUnavailable'));
            }

            donationContext.payload = payload;
            const message = hasAmount
                ? tr('pixAmountReady').replace('{{value}}', formatCurrencyValue(parsed.amount))
                : tr('pixAmountReadyNoValue');
            updateModalFeedback(message, false);
            updatePayloadDisplay(payload, false);
            renderQr(pixData?.qrCode || '');
            setPayloadBubbleDefault(true);
        } catch (error) {
            if (requestId !== donationPayloadRequestId) {
                return;
            }
            console.error('SVDown: erro ao solicitar PIX de doação', error);
            donationContext.payload = '';
            const fail = error instanceof Error && error.message ? error.message : tr('pixPayloadUnavailable');
            updateModalFeedback(fail, true);
            updatePayloadDisplay(tr('pixPayloadPlaceholder'), true);
            hideQr();
            setPayloadBubbleDefault();
            showToast(fail, true);
        }
    }

    function updateModalFeedback(message, isError) {
        if (!donationModalFeedback) return;
        donationModalFeedback.textContent = message;
        donationModalFeedback.classList.toggle('error', Boolean(isError));
    }

    function resetModalFeedback() {
        if (!donationModalFeedback) return;
        donationModalFeedback.textContent = '';
        donationModalFeedback.classList.remove('error');
    }

    function updatePayloadDisplay(text, isPlaceholder) {
        if (!donationModalPayloadDisplay) return;
        donationModalPayloadDisplay.textContent = text;
        donationModalPayloadDisplay.classList.toggle('empty', Boolean(isPlaceholder));
        donationModalPayloadDisplay.setAttribute(
            'aria-label',
            isPlaceholder ? tr('pixPayloadPlaceholder') : tr('copyHint')
        );
        donationModalPayloadDisplay.scrollTop = 0;
    }

    function hideQr() {
        if (donationModalQrWrapper) {
            donationModalQrWrapper.hidden = true;
        }
        if (donationModalQrImage) {
            donationModalQrImage.removeAttribute('src');
        }
    }

    function renderQr(dataUrl) {
        if (!donationModalQrWrapper || !donationModalQrImage || !dataUrl) {
            hideQr();
            return;
        }
        donationModalQrImage.onerror = () => {
            hideQr();
            updateModalFeedback(tr('pixPayloadUnavailable'), true);
            showToast(tr('pixPayloadUnavailable'), true);
        };
        donationModalQrImage.decoding = 'async';
        donationModalQrImage.referrerPolicy = 'no-referrer';
        donationModalQrImage.src = dataUrl;
        donationModalQrWrapper.hidden = false;
    }

    async function requestPixPayload(amountValue) {
        const params = new URLSearchParams();
        if (typeof amountValue === 'number' && Number.isFinite(amountValue) && amountValue > 0) {
            params.set('amount', amountValue.toFixed(2));
        }
        const url = params.toString() ? `/api/donation/pix?${params.toString()}` : '/api/donation/pix';
        const response = await fetch(url, {
            headers: { Accept: 'application/json' },
            credentials: 'same-origin'
        });
        if (!response.ok) {
            let message = '';
            try {
                const errorPayload = await response.json();
                message = errorPayload?.message || '';
            } catch (_) {
                // ignore parse errors
            }
            throw new Error(message || tr('pixPayloadUnavailable'));
        }
        return response.json();
    }

    function copyTextValue(value, feedbackMessage, toastMessage, failureMessage) {
        if (!value) {
            if (failureMessage) {
                updateModalFeedback(failureMessage, true);
                showToast(failureMessage, true);
            }
            return;
        }

        const onSuccess = () => {
            if (feedbackMessage) {
                updateModalFeedback(feedbackMessage, false);
            }
            if (toastMessage) {
                showToast(toastMessage);
            }
        };

        const onFailure = () => {
            if (failureMessage) {
                updateModalFeedback(failureMessage, true);
                showToast(failureMessage, true);
            }
        };

        if (navigator.clipboard?.writeText) {
            navigator.clipboard
                .writeText(value)
                .then(onSuccess)
                .catch(() => fallbackCopyText(value, onSuccess, onFailure));
        } else {
            fallbackCopyText(value, onSuccess, onFailure);
        }
    }

    function fallbackCopyText(value, onSuccess, onFailure) {
        try {
            const textarea = document.createElement('textarea');
            textarea.value = value;
            textarea.setAttribute('readonly', '');
            textarea.style.position = 'absolute';
            textarea.style.left = '-9999px';
            document.body.appendChild(textarea);
            textarea.select();
            document.execCommand('copy');
            document.body.removeChild(textarea);
            onSuccess();
        } catch (error) {
            console.error(error);
            onFailure();
        }
    }

    function parsePixAmount(rawValue) {
        const value = (rawValue ?? '').toString().trim();
        if (!value) {
            return {
                amount: 0,
                formatted: '',
                hasInput: false,
                error: ''
            };
        }

        let normalized = value;
        if (lang === 'pt') {
            normalized = normalized.replace(/\./g, '').replace(',', '.');
        } else {
            normalized = normalized.replace(/,/g, '');
        }
        normalized = normalized.replace(/[^\d.]/g, '');

        if (!normalized) {
            return {
                amount: 0,
                formatted: value,
                hasInput: true,
                error: tr('pixAmountInvalid')
            };
        }

        const amount = Number(normalized);
        if (!Number.isFinite(amount) || amount <= 0) {
            return {
                amount: 0,
                formatted: value,
                hasInput: true,
                error: tr('pixAmountInvalid')
            };
        }

        const rounded = Math.round(amount * 100) / 100;
        return {
            amount: rounded,
            formatted: formatPixAmountForInput(rounded),
            hasInput: true,
            error: ''
        };
    }

    function formatPixAmountForInput(amount) {
        if (!Number.isFinite(amount)) return '';
        const locale = lang === 'en' ? 'en-US' : 'pt-BR';
        return new Intl.NumberFormat(locale, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        })
            .format(amount)
            .replace(/\u00a0/g, ' ');
    }

    function formatCurrencyValue(amount) {
        if (!Number.isFinite(amount)) return '';
        const locale = lang === 'en' ? 'en-US' : 'pt-BR';
        return new Intl.NumberFormat(locale, {
            style: 'currency',
            currency: 'BRL',
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        }).format(amount);
    }


    function showToast(message, isError = false) {
        if (!toast || !message) return;
        toast.textContent = message;
        toast.classList.toggle('error', Boolean(isError));
        toast.classList.remove('hidden');
        toast.classList.add('show');
        setTimeout(() => {
            toast.classList.remove('show');
            setTimeout(() => toast.classList.add('hidden'), 250);
        }, 2200);
    }

    function handleDonationModalKeydown(event) {
        if (!donationModal || donationModal.classList.contains('hidden')) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            closeDonationModal();
            return;
        }
        if (event.key === 'Tab') {
            trapFocus(event);
        }
    }

    function trapFocus(event) {
        if (!donationModalDialog) return;
        const focusableSelectors = [
            'a[href]',
            'button:not([disabled])',
            'textarea:not([disabled])',
            'input:not([type="hidden"]):not([disabled])',
            'select:not([disabled])',
            '[tabindex]:not([tabindex="-1"])'
        ];
        const focusable = Array.from(
            donationModalDialog.querySelectorAll(focusableSelectors.join(','))
        ).filter(el => el.offsetParent !== null);
        if (!focusable.length) return;

        const firstElement = focusable[0];
        const lastElement = focusable[focusable.length - 1];
        const isShift = event.shiftKey;
        const active = document.activeElement;

        if (!isShift && active === lastElement) {
            event.preventDefault();
            firstElement.focus();
        } else if (isShift && active === firstElement) {
            event.preventDefault();
            lastElement.focus();
        }
    }

    function setPayloadBubbleDefault(show = false) {
        if (!donationModalPayloadBubble) return;
        clearTimeout(payloadBubbleTimer);
        donationModalPayloadBubble.textContent = tr('copyHint');
        donationModalPayloadBubble.classList.toggle('show', Boolean(show));
    }

    function showPayloadBubbleCopied() {
        if (!donationModalPayloadBubble) return;
        donationModalPayloadBubble.textContent = tr('copied');
        donationModalPayloadBubble.classList.add('show');
        clearTimeout(payloadBubbleTimer);
        payloadBubbleTimer = setTimeout(() => {
            setPayloadBubbleDefault(true);
        }, 1400);
    }
}
