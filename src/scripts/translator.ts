import {
	formatByteSize,
	prepareImageForUpload,
	type PreparedImage,
} from '../lib/image-utils';
import {
	MAX_CHARS,
	TARGET_LANGUAGES,
	TRANSLATION_STYLES,
	normalizeImageActionMode,
	normalizeOcrPurpose,
	normalizeStyle,
	normalizeTargetLang,
	type ImageActionMode,
	type OcrPurpose,
	type TargetLangId,
	type TranslationStyleId,
} from '../lib/translate-config';

type ThemePref = 'system' | 'light' | 'dark';
type WorkspaceMode = 'text' | 'image';
type CompletedKind = 'text' | 'image-translate' | 'image-ocr' | null;

const STORAGE_KEYS = {
	theme: 'bw-theme',
	lang: 'bw-target-lang',
	style: 'bw-style',
	imageMode: 'bw-image-mode',
	ocrPurpose: 'bw-ocr-purpose',
} as const;

const DEBOUNCE_MS = 400;

function readStorage(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function writeStorage(key: string, value: string): void {
	try {
		localStorage.setItem(key, value);
	} catch {
		// Ignore storage quota or private mode errors
	}
}

function isMacPlatform(): boolean {
	if (typeof navigator === 'undefined') return false;
	return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

async function copyText(text: string): Promise<boolean> {
	if (navigator.clipboard?.writeText) {
		try {
			await navigator.clipboard.writeText(text);
			return true;
		} catch {
			// Fall through to legacy copy
		}
	}

	try {
		const helper = document.createElement('textarea');
		helper.value = text;
		helper.setAttribute('readonly', '');
		helper.style.position = 'fixed';
		helper.style.opacity = '0';
		helper.style.pointerEvents = 'none';
		document.body.appendChild(helper);
		helper.select();
		const ok = document.execCommand('copy');
		document.body.removeChild(helper);
		return ok;
	} catch {
		return false;
	}
}

function extractImageFromClipboard(clipboardData: DataTransfer | null): File | null {
	if (!clipboardData) return null;
	if (clipboardData.items) {
		for (const item of Array.from(clipboardData.items)) {
			if (item.kind === 'file' && item.type.startsWith('image/')) {
				const file = item.getAsFile();
				if (file) return file;
			}
		}
	}
	if (clipboardData.files) {
		for (const file of Array.from(clipboardData.files)) {
			if (file.type.startsWith('image/')) {
				return file;
			}
		}
	}
	return null;
}

function queryElements() {
	const workspaceCard = document.getElementById('workspace-card');
	const dropOverlay = document.getElementById('drop-overlay');

	const sourcePane = document.getElementById('source-pane');
	const sourcePaneLabel = document.getElementById('source-pane-label');
	const sourceInput = document.getElementById('source-input') as HTMLTextAreaElement | null;
	const imagePreviewWrap = document.getElementById('image-preview-wrap');
	const sourceImagePreview = document.getElementById(
		'source-image-preview',
	) as HTMLImageElement | null;
	const imageFileInput = document.getElementById('image-file-input') as HTMLInputElement | null;
	const uploadImageBtn = document.getElementById('upload-image-btn') as HTMLButtonElement | null;
	const uploadImageLabel = document.getElementById('upload-image-label');
	const clearBtn = document.getElementById('clear-btn') as HTMLButtonElement | null;
	const charCountEl = document.getElementById('char-count');
	const focusHintEl = document.getElementById('focus-hint');
	const sourceFooterHintText = document.getElementById('source-footer-hint-text');

	const outputPane = document.getElementById('output-pane');
	const outputTitleText = document.getElementById('output-title-text');
	const imageModeSwitch = document.getElementById('image-mode-switch');
	const imageModeButtons = Array.from(
		document.querySelectorAll<HTMLButtonElement>('[data-image-mode]'),
	);
	const outputScroll = document.getElementById('output-scroll');
	const outputEmpty = document.getElementById('output-empty');
	const outputEmptyMsg = document.getElementById('output-empty-msg');
	const ocrLoading = document.getElementById('ocr-loading');
	const ocrLoadingText = document.getElementById('ocr-loading-text');
	const outputWrap = document.getElementById('output-wrap');
	const outputTextEl = document.getElementById('output-text');
	const streamCaret = document.getElementById('stream-caret');
	const outputError = document.getElementById('output-error');
	const outputErrorMsg = document.getElementById('output-error-msg');
	const retryBtn = document.getElementById('retry-btn') as HTMLButtonElement | null;
	const sendToTranslateBtn = document.getElementById(
		'send-to-translate-btn',
	) as HTMLButtonElement | null;
	const copyBtn = document.getElementById('copy-btn') as HTMLButtonElement | null;
	const copyLabel = document.getElementById('copy-label');
	const copyIconDefault = document.getElementById('copy-icon-default');
	const copyIconDone = document.getElementById('copy-icon-done');
	const statusDot = document.getElementById('status-dot');
	const statusBadge = document.getElementById('status-badge');
	const outputMeta = document.getElementById('output-meta');
	const ocrLayoutToggle = document.getElementById('ocr-layout-toggle') as HTMLButtonElement | null;
	const latencyMeta = document.getElementById('latency-meta');
	const networkStatus = document.getElementById('network-status');

	const langSelect = document.getElementById('target-lang') as HTMLSelectElement | null;
	const styleSelect = document.getElementById('translation-style') as HTMLSelectElement | null;
	const themeButtons = Array.from(
		document.querySelectorAll<HTMLButtonElement>('[data-theme-choice]'),
	);

	if (
		!workspaceCard ||
		!dropOverlay ||
		!sourcePane ||
		!sourcePaneLabel ||
		!sourceInput ||
		!imagePreviewWrap ||
		!sourceImagePreview ||
		!imageFileInput ||
		!uploadImageBtn ||
		!uploadImageLabel ||
		!clearBtn ||
		!charCountEl ||
		!sourceFooterHintText ||
		!outputPane ||
		!outputTitleText ||
		!imageModeSwitch ||
		!outputScroll ||
		!outputEmpty ||
		!outputEmptyMsg ||
		!ocrLoading ||
		!ocrLoadingText ||
		!outputWrap ||
		!outputTextEl ||
		!streamCaret ||
		!outputError ||
		!outputErrorMsg ||
		!retryBtn ||
		!sendToTranslateBtn ||
		!copyBtn ||
		!copyLabel ||
		!copyIconDefault ||
		!copyIconDone ||
		!statusDot ||
		!statusBadge ||
		!outputMeta ||
		!ocrLayoutToggle ||
		!latencyMeta ||
		!langSelect ||
		!styleSelect
	) {
		return null;
	}

	return {
		workspaceCard,
		dropOverlay,
		sourcePane,
		sourcePaneLabel,
		sourceInput,
		imagePreviewWrap,
		sourceImagePreview,
		imageFileInput,
		uploadImageBtn,
		uploadImageLabel,
		clearBtn,
		charCountEl,
		focusHintEl,
		sourceFooterHintText,
		outputPane,
		outputTitleText,
		imageModeSwitch,
		imageModeButtons,
		outputScroll,
		outputEmpty,
		outputEmptyMsg,
		ocrLoading,
		ocrLoadingText,
		outputWrap,
		outputTextEl,
		streamCaret,
		outputError,
		outputErrorMsg,
		retryBtn,
		sendToTranslateBtn,
		copyBtn,
		copyLabel,
		copyIconDefault,
		copyIconDone,
		statusDot,
		statusBadge,
		outputMeta,
		ocrLayoutToggle,
		latencyMeta,
		networkStatus,
		langSelect,
		styleSelect,
		themeButtons,
	};
}

export function initTranslator(): void {
	const elements = queryElements();
	if (!elements) return;

	const {
		workspaceCard,
		dropOverlay,
		sourcePane,
		sourcePaneLabel,
		sourceInput,
		imagePreviewWrap,
		sourceImagePreview,
		imageFileInput,
		uploadImageBtn,
		uploadImageLabel,
		clearBtn,
		charCountEl,
		focusHintEl,
		sourceFooterHintText,
		outputTitleText,
		imageModeSwitch,
		imageModeButtons,
		outputScroll,
		outputEmpty,
		outputEmptyMsg,
		ocrLoading,
		ocrLoadingText,
		outputWrap,
		outputTextEl,
		streamCaret,
		outputError,
		outputErrorMsg,
		retryBtn,
		sendToTranslateBtn,
		copyBtn,
		copyLabel,
		copyIconDefault,
		copyIconDone,
		statusDot,
		statusBadge,
		outputMeta,
		ocrLayoutToggle,
		latencyMeta,
		networkStatus,
		langSelect,
		styleSelect,
		themeButtons,
	} = elements;

	// Update platform-specific shortcut hints (⌘ on macOS, Ctrl on Windows/Linux)
	const isMac = isMacPlatform();
	document.querySelectorAll<HTMLElement>('[data-mod-label]').forEach((el) => {
		const macText = el.dataset.mac;
		const winText = el.dataset.win;
		if (macText && winText) {
			el.textContent = isMac ? macText : winText;
		}
	});

	// ------------------------------------------------------------------------
	// Theme Management (System / Light / Dark)
	// ------------------------------------------------------------------------
	const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

	function applyTheme(pref: ThemePref, persist = true): void {
		const isDark = pref === 'dark' || (pref === 'system' && mediaQuery.matches);
		document.documentElement.classList.toggle('dark', isDark);
		document.documentElement.dataset.themePref = pref;

		const metaTheme = document.getElementById('meta-theme-color');
		if (metaTheme) {
			metaTheme.setAttribute('content', isDark ? '#000000' : '#fafafa');
		}

		themeButtons.forEach((btn) => {
			btn.setAttribute('aria-pressed', String(btn.dataset.themeChoice === pref));
		});

		if (persist) {
			writeStorage(STORAGE_KEYS.theme, pref);
		}
	}

	const initialThemeRaw = readStorage(STORAGE_KEYS.theme);
	const initialTheme: ThemePref =
		initialThemeRaw === 'light' || initialThemeRaw === 'dark' || initialThemeRaw === 'system'
			? initialThemeRaw
			: 'system';
	applyTheme(initialTheme, false);

	themeButtons.forEach((btn) => {
		btn.addEventListener('click', () => {
			const choice = btn.dataset.themeChoice as ThemePref | undefined;
			if (choice === 'system' || choice === 'light' || choice === 'dark') {
				applyTheme(choice, true);
			}
		});
	});

	mediaQuery.addEventListener('change', () => {
		if (document.documentElement.dataset.themePref === 'system') {
			applyTheme('system', false);
		}
	});

	// ------------------------------------------------------------------------
	// Preferences & Workspace State
	// ------------------------------------------------------------------------
	let targetLang: TargetLangId = normalizeTargetLang(readStorage(STORAGE_KEYS.lang));
	let translationStyle: TranslationStyleId = normalizeStyle(readStorage(STORAGE_KEYS.style));
	let imageActionMode: ImageActionMode = normalizeImageActionMode(
		readStorage(STORAGE_KEYS.imageMode),
	);
	let ocrPurpose: OcrPurpose = normalizeOcrPurpose(readStorage(STORAGE_KEYS.ocrPurpose));

	langSelect.value = targetLang;
	styleSelect.value = translationStyle;

	let workspaceMode: WorkspaceMode = 'text';
	let currentImage: PreparedImage | null = null;
	let activeController: AbortController | null = null;
	let debounceTimer: number | null = null;
	let copyResetTimer: number | null = null;
	let requestSeq = 0;
	let imageLoadSeq = 0;
	let currentOutput = '';
	let lastCompletedKind: CompletedKind = null;
	let isComposing = false;
	let pastePending = false;

	function getTranslateModeTag(): string {
		const langShort =
			TARGET_LANGUAGES.find((item) => item.id === targetLang)?.short ?? 'AUTO';
		const styleShort =
			TRANSLATION_STYLES.find((item) => item.id === translationStyle)?.short ?? 'STD';
		return `${langShort} · ${styleShort}`;
	}

	function getOcrModeTag(): string {
		return ocrPurpose === 'rich_layout_recognition' ? 'OCR · LAYOUT' : 'OCR · TEXT';
	}

	function getActiveModeTag(): string {
		if (workspaceMode === 'image' && imageActionMode === 'ocr') {
			return getOcrModeTag();
		}
		return getTranslateModeTag();
	}

	function setStatus(
		state: 'idle' | 'loading' | 'streaming' | 'done' | 'error',
		badgeText?: string,
	): void {
		statusDot.className = 'inline-block h-1.5 w-1.5 shrink-0 rounded-full transition-colors';
		const hideIdleBadgeInImageMode =
			workspaceMode === 'image' && (state === 'idle' || state === 'done');

		if (state === 'loading' || state === 'streaming') {
			statusDot.classList.add('geist-dot-active');
			statusBadge.textContent = badgeText || 'PROCESSING…';
			statusBadge.className = 'truncate font-mono text-[11px] text-accent';
		} else if (state === 'error') {
			statusDot.classList.add('bg-error');
			statusBadge.textContent = badgeText || 'ERROR';
			statusBadge.className = 'truncate font-mono text-[11px] text-error';
		} else if (state === 'done') {
			statusDot.classList.add('bg-ink');
			statusBadge.textContent = hideIdleBadgeInImageMode ? '' : badgeText || getActiveModeTag();
			statusBadge.className = hideIdleBadgeInImageMode
				? 'hidden'
				: 'truncate font-mono text-[11px] text-mute';
		} else {
			statusDot.classList.add('bg-hairline-strong');
			statusBadge.textContent = hideIdleBadgeInImageMode ? '' : badgeText || getActiveModeTag();
			statusBadge.className = hideIdleBadgeInImageMode
				? 'hidden'
				: 'truncate font-mono text-[11px] text-mute';
		}
	}

	function setCopyButtonState(copied: boolean): void {
		if (copied) {
			copyLabel.textContent = '已复制';
			copyIconDefault.classList.add('hidden');
			copyIconDone.classList.remove('hidden');
			copyBtn.classList.add('text-ink', 'border-hairline-strong');
		} else {
			copyLabel.textContent = '复制';
			copyIconDefault.classList.remove('hidden');
			copyIconDone.classList.add('hidden');
			copyBtn.classList.remove('text-ink', 'border-hairline-strong');
		}
	}

	function updateOutputActionsVisibility(): void {
		const hasOutput = currentOutput.length > 0;
		copyBtn.classList.toggle('hidden', !hasOutput);

		const canSendToTranslate =
			workspaceMode === 'image' &&
			imageActionMode === 'ocr' &&
			lastCompletedKind === 'image-ocr' &&
			currentOutput.trim().length > 0;
		sendToTranslateBtn.classList.toggle('hidden', !canSendToTranslate);
	}

	function setOcrLoadingVisible(visible: boolean, label?: string): void {
		ocrLoading.classList.toggle('hidden', !visible);
		ocrLoading.classList.toggle('flex', visible);
		if (label) {
			ocrLoadingText.textContent = label;
		}
	}

	function syncWorkspaceUI(): void {
		const isImage = workspaceMode === 'image' && currentImage !== null;
		const isOcr = isImage && imageActionMode === 'ocr';

		sourcePaneLabel.textContent = isImage ? 'IMAGE' : 'SOURCE';
		uploadImageLabel.textContent = isImage ? '换图' : '传图';

		if (focusHintEl) {
			focusHintEl.style.display = isImage ? 'none' : '';
		}

		sourceInput.classList.toggle('hidden', isImage);
		imagePreviewWrap.classList.toggle('hidden', !isImage);
		imagePreviewWrap.classList.toggle('flex', isImage);

		outputTitleText.classList.toggle('hidden', isImage);
		imageModeSwitch.classList.toggle('hidden', !isImage);
		imageModeButtons.forEach((btn) => {
			btn.setAttribute('aria-pressed', String(btn.dataset.imageMode === imageActionMode));
		});

		ocrLayoutToggle.classList.toggle('hidden', !isOcr);
		ocrLayoutToggle.setAttribute(
			'aria-checked',
			String(ocrPurpose === 'rich_layout_recognition'),
		);

		langSelect.disabled = isOcr;
		styleSelect.disabled = isOcr;

		if (isImage && currentImage) {
			sourceImagePreview.src = currentImage.previewUrl;
			sourcePane.dataset.invalid = 'false';
			charCountEl.classList.remove('text-error', 'font-medium');
			charCountEl.textContent = `${currentImage.width}×${currentImage.height} · ${formatByteSize(currentImage.uploadSize)}${currentImage.compressed ? ' · 已压缩' : ''}`;
			clearBtn.classList.remove('hidden');
			clearBtn.title = '清空并返回文本 (Esc)';
			sourceFooterHintText.textContent = '替换图片 · Esc 返回文本';
		} else {
			sourceImagePreview.removeAttribute('src');
			clearBtn.title = '清空 (Esc)';
			sourceFooterHintText.textContent = '文本/截图即时触发';
			updateSourceMetrics();
		}

		updateOutputActionsVisibility();
	}

	function resetOutputToIdle(emptyText?: string): void {
		currentOutput = '';
		lastCompletedKind = null;
		outputTextEl.textContent = '';
		streamCaret.classList.add('hidden');
		setOcrLoadingVisible(false);
		outputWrap.classList.add('hidden');
		outputError.classList.add('hidden');
		outputEmptyMsg.textContent = emptyText || '译文或图片识别结果将在此呈现';
		outputEmpty.classList.remove('hidden');
		outputMeta.textContent = getActiveModeTag();
		latencyMeta.textContent = 'READY';
		setStatus('idle', getActiveModeTag());
		setCopyButtonState(false);
		updateOutputActionsVisibility();
	}

	function showOutputError(message: string, canRetry: boolean): void {
		streamCaret.classList.add('hidden');
		setOcrLoadingVisible(false);
		outputEmpty.classList.add('hidden');
		outputWrap.classList.toggle('hidden', currentOutput.length === 0);
		outputErrorMsg.textContent = message;
		retryBtn.classList.toggle('hidden', !canRetry);
		outputError.classList.remove('hidden');
		setStatus('error', 'ERROR');
		latencyMeta.textContent = canRetry ? 'FAILED' : 'INVALID';
		updateOutputActionsVisibility();
	}

	function updateSourceMetrics(): boolean {
		if (workspaceMode === 'image' && currentImage) {
			return true;
		}
		const len = sourceInput.value.length;
		const overLimit = len > MAX_CHARS;
		charCountEl.textContent = `${len.toLocaleString()} / ${MAX_CHARS.toLocaleString()}`;
		charCountEl.classList.toggle('text-error', overLimit);
		charCountEl.classList.toggle('font-medium', overLimit);
		sourcePane.dataset.invalid = overLimit ? 'true' : 'false';
		clearBtn.classList.toggle('hidden', len === 0);
		return !overLimit;
	}

	function abortActiveRequest(): void {
		if (debounceTimer !== null) {
			window.clearTimeout(debounceTimer);
			debounceTimer = null;
		}
		if (activeController) {
			activeController.abort();
			activeController = null;
		}
	}

	function releaseCurrentImage(): void {
		if (currentImage) {
			URL.revokeObjectURL(currentImage.previewUrl);
			currentImage = null;
		}
	}

	function updateNetworkIndicator(): void {
		if (!networkStatus) return;
		const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
		networkStatus.classList.toggle('hidden', !offline);
	}

	// ------------------------------------------------------------------------
	// Core Streaming Translation (Text & Image)
	// ------------------------------------------------------------------------
	async function runStreamTranslation(
		payload:
			| { kind: 'text'; text: string }
			| { kind: 'image-translate'; imageDataUrl: string },
	): Promise<void> {
		abortActiveRequest();

		if (typeof navigator !== 'undefined' && navigator.onLine === false) {
			currentOutput = '';
			lastCompletedKind = null;
			outputTextEl.textContent = '';
			showOutputError('当前网络已断开，请检查网络连接后重试。', true);
			return;
		}

		const currentId = ++requestSeq;
		const controller = new AbortController();
		activeController = controller;

		currentOutput = '';
		lastCompletedKind = null;
		outputTextEl.textContent = '';
		outputEmpty.classList.add('hidden');
		outputError.classList.add('hidden');
		setOcrLoadingVisible(false);
		outputWrap.classList.remove('hidden');
		streamCaret.classList.remove('hidden');
		setCopyButtonState(false);
		updateOutputActionsVisibility();
		setStatus(
			'loading',
			payload.kind === 'image-translate' ? 'READING IMAGE…' : 'CONNECTING…',
		);
		outputMeta.textContent = getTranslateModeTag();
		latencyMeta.textContent = 'STREAMING';

		const startTime = performance.now();
		let ttftMs: number | null = null;

		try {
			const requestBody =
				payload.kind === 'text'
					? { text: payload.text, targetLang, style: translationStyle }
					: { imageDataUrl: payload.imageDataUrl, targetLang, style: translationStyle };

			const response = await fetch('/api/translate', {
				method: 'POST',
				signal: controller.signal,
				headers: {
					'Content-Type': 'application/json',
				},
				body: JSON.stringify(requestBody),
			});

			if (currentId !== requestSeq) return;

			if (!response.ok || !response.body) {
				let errMessage = '翻译失败，请检查网络或重试。';
				try {
					const errJson = (await response.json()) as { error?: string };
					if (errJson?.error) {
						errMessage = errJson.error;
					}
				} catch {
					// Keep default error message
				}
				showOutputError(errMessage, response.status !== 400);
				return;
			}

			const reader = response.body.getReader();
			const decoder = new TextDecoder('utf-8');
			let buffer = '';

			while (true) {
				const { done, value } = await reader.read();
				if (currentId !== requestSeq) {
					reader.cancel().catch(() => {});
					return;
				}
				if (done) break;

				buffer += decoder.decode(value, { stream: true });
				const lines = buffer.split(/\r?\n/);
				buffer = lines.pop() ?? '';

				for (const rawLine of lines) {
					const line = rawLine.trim();
					if (!line || line.startsWith(':') || !line.startsWith('data:')) continue;

					const data = line.slice(5).trim();
					if (data === '[DONE]') continue;

					try {
						const parsed = JSON.parse(data) as {
							choices?: Array<{ delta?: { content?: string | null } }>;
							error?: { message?: string };
						};

						if (parsed.error?.message) {
							showOutputError(`翻译服务错误：${parsed.error.message}`, true);
							return;
						}

						const chunk = parsed.choices?.[0]?.delta?.content;
						if (typeof chunk === 'string' && chunk.length > 0) {
							if (ttftMs === null) {
								ttftMs = Math.round(performance.now() - startTime);
								setStatus('streaming', `TTFT ${ttftMs}ms`);
							}

							const nearBottom =
								outputScroll.scrollHeight -
									outputScroll.scrollTop -
									outputScroll.clientHeight <
								48;

							currentOutput += chunk;
							outputTextEl.textContent = currentOutput;
							updateOutputActionsVisibility();

							if (nearBottom) {
								outputScroll.scrollTop = outputScroll.scrollHeight;
							}
						}
					} catch {
						// Ignore incomplete JSON fragments
					}
				}
			}

			const tail = decoder.decode();
			if (tail) {
				buffer += tail;
			}

			if (currentId !== requestSeq) return;

			streamCaret.classList.add('hidden');
			activeController = null;

			if (!currentOutput) {
				showOutputError('翻译服务未返回有效内容，请重试。', true);
				return;
			}

			lastCompletedKind = payload.kind;
			const totalSec = ((performance.now() - startTime) / 1000).toFixed(2);
			setStatus('done', getTranslateModeTag());
			outputMeta.textContent = `${currentOutput.length.toLocaleString()} chars`;
			latencyMeta.textContent =
				ttftMs !== null ? `TTFT ${ttftMs}ms · ${totalSec}s` : `${totalSec}s`;
			updateOutputActionsVisibility();
		} catch (error) {
			if (currentId !== requestSeq) return;
			if (
				controller.signal.aborted ||
				(error instanceof DOMException && error.name === 'AbortError')
			) {
				return;
			}
			activeController = null;
			showOutputError('翻译失败，请检查网络或重试。', true);
		}
	}

	async function startTextTranslation(rawText: string): Promise<void> {
		const trimmed = rawText.trim();
		abortActiveRequest();

		if (!trimmed) {
			resetOutputToIdle();
			return;
		}

		if (rawText.length > MAX_CHARS) {
			currentOutput = '';
			lastCompletedKind = null;
			outputTextEl.textContent = '';
			showOutputError(
				`超出 ${MAX_CHARS.toLocaleString()} 字符上限（当前 ${rawText.length.toLocaleString()} 字符），请精简后再试。`,
				false,
			);
			return;
		}

		await runStreamTranslation({ kind: 'text', text: rawText });
	}

	// ------------------------------------------------------------------------
	// Core Dedicated Image OCR (/api/ocr -> DeepSeek /v1/tools/ocr)
	// ------------------------------------------------------------------------
	async function runImageOcr(image: PreparedImage): Promise<void> {
		abortActiveRequest();

		if (typeof navigator !== 'undefined' && navigator.onLine === false) {
			currentOutput = '';
			lastCompletedKind = null;
			outputTextEl.textContent = '';
			showOutputError('当前网络已断开，请检查网络连接后重试。', true);
			return;
		}

		const currentId = ++requestSeq;
		const controller = new AbortController();
		activeController = controller;

		currentOutput = '';
		lastCompletedKind = null;
		outputTextEl.textContent = '';
		outputEmpty.classList.add('hidden');
		outputError.classList.add('hidden');
		outputWrap.classList.add('hidden');
		streamCaret.classList.add('hidden');
		setOcrLoadingVisible(
			true,
			ocrPurpose === 'rich_layout_recognition'
				? '正在提取图片文字与版面结构…'
				: '正在提取图片中的文字…',
		);
		setCopyButtonState(false);
		updateOutputActionsVisibility();
		setStatus('loading', 'RECOGNIZING…');
		outputMeta.textContent = getOcrModeTag();
		latencyMeta.textContent = 'OCR';

		const startTime = performance.now();

		try {
			const formData = new FormData();
			formData.append('file', image.blob, image.fileName);
			formData.append('purpose', ocrPurpose);

			const response = await fetch('/api/ocr', {
				method: 'POST',
				signal: controller.signal,
				body: formData,
			});

			if (currentId !== requestSeq) return;

			let data: { text?: string; empty?: boolean; error?: string } | null = null;
			try {
				data = (await response.json()) as { text?: string; empty?: boolean; error?: string };
			} catch {
				data = null;
			}

			if (!response.ok) {
				showOutputError(
					data?.error || 'OCR 文字识别失败，请检查网络或重试。',
					response.status !== 400,
				);
				return;
			}

			activeController = null;
			setOcrLoadingVisible(false);

			const text = typeof data?.text === 'string' ? data.text : '';
			const totalSec = ((performance.now() - startTime) / 1000).toFixed(2);

			if (data?.empty || !text.trim()) {
				currentOutput = '';
				lastCompletedKind = null;
				outputEmptyMsg.textContent = '图片中未检测到可识别的文字';
				outputEmpty.classList.remove('hidden');
				outputWrap.classList.add('hidden');
				setStatus('done', getOcrModeTag());
				outputMeta.textContent = '0 chars';
				latencyMeta.textContent = `${totalSec}s`;
				updateOutputActionsVisibility();
				return;
			}

			currentOutput = text;
			lastCompletedKind = 'image-ocr';
			outputTextEl.textContent = currentOutput;
			outputWrap.classList.remove('hidden');
			outputScroll.scrollTop = 0;
			setStatus('done', getOcrModeTag());
			outputMeta.textContent = `${currentOutput.length.toLocaleString()} chars`;
			latencyMeta.textContent = `${totalSec}s`;
			updateOutputActionsVisibility();
		} catch (error) {
			if (currentId !== requestSeq) return;
			if (
				controller.signal.aborted ||
				(error instanceof DOMException && error.name === 'AbortError')
			) {
				return;
			}
			activeController = null;
			showOutputError('OCR 文字识别失败，请检查网络或重试。', true);
		}
	}

	function runCurrentImageAction(): void {
		if (workspaceMode !== 'image' || !currentImage) return;
		if (imageActionMode === 'ocr') {
			void runImageOcr(currentImage);
		} else {
			void runStreamTranslation({
				kind: 'image-translate',
				imageDataUrl: currentImage.dataUrl,
			});
		}
	}

	async function handleImageFile(file: File): Promise<void> {
		const loadId = ++imageLoadSeq;
		abortActiveRequest();

		currentOutput = '';
		lastCompletedKind = null;
		outputTextEl.textContent = '';
		outputEmpty.classList.add('hidden');
		outputError.classList.add('hidden');
		outputWrap.classList.add('hidden');
		streamCaret.classList.add('hidden');
		setOcrLoadingVisible(true, '正在处理图片…');
		setStatus('loading', 'PREPARING…');
		latencyMeta.textContent = 'LOADING';
		updateOutputActionsVisibility();

		try {
			const prepared = await prepareImageForUpload(file);
			if (loadId !== imageLoadSeq) {
				URL.revokeObjectURL(prepared.previewUrl);
				return;
			}

			releaseCurrentImage();
			currentImage = prepared;
			workspaceMode = 'image';
			syncWorkspaceUI();
			runCurrentImageAction();
		} catch (error) {
			if (loadId !== imageLoadSeq) return;
			const message =
				error instanceof Error && error.message
					? error.message
					: '无法处理该图片，请换一张重试。';
			setOcrLoadingVisible(false);
			syncWorkspaceUI();
			showOutputError(message, false);
		}
	}

	function scheduleTextTranslation(immediate: boolean): void {
		if (workspaceMode !== 'text') return;
		const withinLimit = updateSourceMetrics();
		const value = sourceInput.value;

		if (!value.trim()) {
			abortActiveRequest();
			resetOutputToIdle();
			return;
		}

		if (!withinLimit) {
			abortActiveRequest();
			currentOutput = '';
			lastCompletedKind = null;
			outputTextEl.textContent = '';
			showOutputError(
				`超出 ${MAX_CHARS.toLocaleString()} 字符上限（当前 ${value.length.toLocaleString()} 字符），请精简后再试。`,
				false,
			);
			return;
		}

		if (immediate) {
			void startTextTranslation(value);
			return;
		}

		if (debounceTimer !== null) {
			window.clearTimeout(debounceTimer);
		}
		debounceTimer = window.setTimeout(() => {
			debounceTimer = null;
			if (workspaceMode === 'text') {
				void startTextTranslation(sourceInput.value);
			}
		}, DEBOUNCE_MS);
	}

	// ------------------------------------------------------------------------
	// Input Events (Text Paste + 400ms Debounce + IME Safe)
	// ------------------------------------------------------------------------
	sourceInput.addEventListener('compositionstart', () => {
		isComposing = true;
	});

	sourceInput.addEventListener('compositionend', () => {
		isComposing = false;
		scheduleTextTranslation(false);
	});

	sourceInput.addEventListener('paste', (event) => {
		if (extractImageFromClipboard(event.clipboardData)) {
			// Handled by document-level paste listener
			return;
		}
		pastePending = true;
		queueMicrotask(() => {
			if (pastePending) {
				pastePending = false;
				scheduleTextTranslation(true);
			}
		});
	});

	sourceInput.addEventListener('input', () => {
		if (pastePending) {
			pastePending = false;
			scheduleTextTranslation(true);
			return;
		}
		if (isComposing) {
			updateSourceMetrics();
			return;
		}
		scheduleTextTranslation(false);
	});

	// ------------------------------------------------------------------------
	// Global Clipboard Paste (Image Anywhere + Text Return from Image Mode)
	// ------------------------------------------------------------------------
	document.addEventListener('paste', (event) => {
		const imageFile = extractImageFromClipboard(event.clipboardData);
		if (imageFile) {
			event.preventDefault();
			void handleImageFile(imageFile);
			return;
		}

		if (workspaceMode === 'image') {
			const pastedText = event.clipboardData?.getData('text/plain') ?? '';
			if (pastedText.trim()) {
				event.preventDefault();
				imageLoadSeq++;
				abortActiveRequest();
				releaseCurrentImage();
				workspaceMode = 'text';
				sourceInput.value = pastedText;
				syncWorkspaceUI();
				focusSource(false);
				scheduleTextTranslation(true);
			}
		}
	});

	// ------------------------------------------------------------------------
	// File Picker & Drag-and-Drop Image Upload
	// ------------------------------------------------------------------------
	uploadImageBtn.addEventListener('click', () => {
		imageFileInput.click();
	});

	imageFileInput.addEventListener('change', () => {
		const file = imageFileInput.files?.[0];
		imageFileInput.value = '';
		if (file) {
			void handleImageFile(file);
		}
	});

	let dragDepth = 0;

	function setDraggingState(dragging: boolean): void {
		workspaceCard.dataset.dragging = dragging ? 'true' : 'false';
		dropOverlay.classList.toggle('hidden', !dragging);
		dropOverlay.classList.toggle('flex', dragging);
	}

	function hasFilePayload(event: DragEvent): boolean {
		const types = event.dataTransfer?.types;
		if (!types) return false;
		return Array.from(types).includes('Files');
	}

	document.addEventListener('dragenter', (event) => {
		if (!hasFilePayload(event)) return;
		event.preventDefault();
		dragDepth++;
		setDraggingState(true);
	});

	document.addEventListener('dragover', (event) => {
		if (!hasFilePayload(event)) return;
		event.preventDefault();
		if (event.dataTransfer) {
			event.dataTransfer.dropEffect = 'copy';
		}
	});

	document.addEventListener('dragleave', (event) => {
		if (dragDepth <= 0) return;
		event.preventDefault();
		dragDepth = Math.max(0, dragDepth - 1);
		if (dragDepth === 0) {
			setDraggingState(false);
		}
	});

	document.addEventListener('drop', (event) => {
		if (!hasFilePayload(event)) return;
		event.preventDefault();
		dragDepth = 0;
		setDraggingState(false);

		const file = event.dataTransfer?.files?.[0];
		if (file) {
			void handleImageFile(file);
		}
	});

	// ------------------------------------------------------------------------
	// Mode, Language, Style & OCR Layout Switchers
	// ------------------------------------------------------------------------
	imageModeButtons.forEach((btn) => {
		btn.addEventListener('click', () => {
			const mode = normalizeImageActionMode(btn.dataset.imageMode);
			if (mode === imageActionMode) return;
			imageActionMode = mode;
			writeStorage(STORAGE_KEYS.imageMode, imageActionMode);
			syncWorkspaceUI();
			if (workspaceMode === 'image' && currentImage) {
				runCurrentImageAction();
			}
		});
	});

	ocrLayoutToggle.addEventListener('click', () => {
		ocrPurpose =
			ocrPurpose === 'rich_layout_recognition'
				? 'text_recognition'
				: 'rich_layout_recognition';
		writeStorage(STORAGE_KEYS.ocrPurpose, ocrPurpose);
		syncWorkspaceUI();
		if (workspaceMode === 'image' && imageActionMode === 'ocr' && currentImage) {
			void runImageOcr(currentImage);
		}
	});

	langSelect.addEventListener('change', () => {
		targetLang = normalizeTargetLang(langSelect.value);
		writeStorage(STORAGE_KEYS.lang, targetLang);
		if (workspaceMode === 'image') {
			if (imageActionMode === 'translate' && currentImage) {
				runCurrentImageAction();
			}
			return;
		}
		outputMeta.textContent = getTranslateModeTag();
		if (sourceInput.value.trim()) {
			scheduleTextTranslation(true);
		} else {
			setStatus('idle', getTranslateModeTag());
		}
	});

	styleSelect.addEventListener('change', () => {
		translationStyle = normalizeStyle(styleSelect.value);
		writeStorage(STORAGE_KEYS.style, translationStyle);
		if (workspaceMode === 'image') {
			if (imageActionMode === 'translate' && currentImage) {
				runCurrentImageAction();
			}
			return;
		}
		outputMeta.textContent = getTranslateModeTag();
		if (sourceInput.value.trim()) {
			scheduleTextTranslation(true);
		} else {
			setStatus('idle', getTranslateModeTag());
		}
	});

	// ------------------------------------------------------------------------
	// Clear, Copy, Retry & OCR-to-Translate Actions
	// ------------------------------------------------------------------------
	function focusSource(selectAll: boolean): void {
		if (workspaceMode !== 'text') return;
		sourceInput.focus({ preventScroll: true });
		if (selectAll && sourceInput.value.length > 0) {
			sourceInput.select();
		}
	}

	function clearAll(): void {
		imageLoadSeq++;
		abortActiveRequest();
		releaseCurrentImage();
		workspaceMode = 'text';
		sourceInput.value = '';
		syncWorkspaceUI();
		resetOutputToIdle();
		focusSource(false);
	}

	function sendOcrToTranslate(): void {
		const extracted = currentOutput.trim();
		if (!extracted) return;

		imageLoadSeq++;
		abortActiveRequest();
		releaseCurrentImage();
		workspaceMode = 'text';
		sourceInput.value = extracted;
		syncWorkspaceUI();
		focusSource(false);
		scheduleTextTranslation(true);
	}

	async function triggerCopy(): Promise<void> {
		if (!currentOutput) return;
		const ok = await copyText(currentOutput);
		if (!ok) return;

		setCopyButtonState(true);
		if (copyResetTimer !== null) {
			window.clearTimeout(copyResetTimer);
		}
		copyResetTimer = window.setTimeout(() => {
			copyResetTimer = null;
			setCopyButtonState(false);
		}, 1600);
	}

	clearBtn.addEventListener('click', () => {
		clearAll();
	});

	sendToTranslateBtn.addEventListener('click', () => {
		sendOcrToTranslate();
	});

	copyBtn.addEventListener('click', () => {
		void triggerCopy();
	});

	retryBtn.addEventListener('click', () => {
		if (workspaceMode === 'image' && currentImage) {
			runCurrentImageAction();
		} else if (sourceInput.value.trim()) {
			void startTextTranslation(sourceInput.value);
		}
	});

	// ------------------------------------------------------------------------
	// Smart Focus Management (Initial + Window Re-Activation Anti-Disruption)
	// ------------------------------------------------------------------------
	let wasHidden = false;
	let windowBlurred = false;
	let lastNonSourcePointerDown = 0;

	document.addEventListener(
		'pointerdown',
		(event) => {
			const target = event.target as Node | null;
			if (target && !sourcePane.contains(target)) {
				lastNonSourcePointerDown = Date.now();
			}
		},
		true,
	);

	function handleReturnToApp(): void {
		if (workspaceMode !== 'text') return;
		if (Date.now() - lastNonSourcePointerDown < 120) {
			return;
		}
		focusSource(true);
	}

	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'hidden') {
			wasHidden = true;
		} else if (document.visibilityState === 'visible' && wasHidden) {
			wasHidden = false;
			windowBlurred = false;
			window.setTimeout(handleReturnToApp, 0);
		}
	});

	window.addEventListener('blur', () => {
		windowBlurred = true;
	});

	window.addEventListener('focus', () => {
		if (windowBlurred) {
			windowBlurred = false;
			window.setTimeout(handleReturnToApp, 0);
		}
	});

	function updateFocusHint(): void {
		if (!focusHintEl) return;
		const focused = document.activeElement === sourceInput;
		focusHintEl.classList.toggle('opacity-0', focused);
	}

	sourceInput.addEventListener('focus', updateFocusHint);
	sourceInput.addEventListener('blur', updateFocusHint);

	// ------------------------------------------------------------------------
	// Global Keyboard Shortcuts
	// ------------------------------------------------------------------------
	document.addEventListener('keydown', (event) => {
		const mod = event.metaKey || event.ctrlKey;
		const key = event.key;
		const activeEl = document.activeElement as HTMLElement | null;
		const inFormField =
			activeEl instanceof HTMLInputElement ||
			activeEl instanceof HTMLTextAreaElement ||
			activeEl instanceof HTMLSelectElement ||
			Boolean(activeEl?.isContentEditable);

		// 1. Ctrl/Cmd + K -> Quick-focus input box in text mode
		if (mod && !event.shiftKey && !event.altKey && key.toLowerCase() === 'k') {
			if (workspaceMode === 'text') {
				event.preventDefault();
				focusSource(true);
			}
			return;
		}

		// 2. `/` when not typing in a form field -> Quick-focus input box in text mode
		if (!mod && !event.altKey && key === '/' && !inFormField) {
			if (workspaceMode === 'text') {
				event.preventDefault();
				focusSource(true);
			}
			return;
		}

		// 3. Esc -> Clear source/image & output and focus text input
		if (key === 'Escape' && !mod && !event.altKey) {
			event.preventDefault();
			clearAll();
			return;
		}

		// 4. Ctrl/Cmd + Shift + C -> Copy full translation or OCR text
		if (mod && event.shiftKey && !event.altKey && key.toLowerCase() === 'c') {
			if (currentOutput) {
				event.preventDefault();
				void triggerCopy();
			}
			return;
		}

		// 5. Ctrl/Cmd + Enter -> Force immediate re-run (text translate or current image action)
		if (mod && key === 'Enter') {
			if (workspaceMode === 'image' && currentImage) {
				event.preventDefault();
				runCurrentImageAction();
			} else if (sourceInput.value.trim()) {
				event.preventDefault();
				scheduleTextTranslation(true);
			}
		}
	});

	// Online / offline listeners
	window.addEventListener('online', updateNetworkIndicator);
	window.addEventListener('offline', updateNetworkIndicator);

	// Initial bootstrap
	syncWorkspaceUI();
	resetOutputToIdle();
	updateNetworkIndicator();
	updateFocusHint();
}
