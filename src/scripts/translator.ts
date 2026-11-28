import {
	MAX_CHARS,
	TARGET_LANGUAGES,
	TRANSLATION_STYLES,
	normalizeStyle,
	normalizeTargetLang,
	type TargetLangId,
	type TranslationStyleId,
} from '../lib/translate-config';

type ThemePref = 'system' | 'light' | 'dark';

const STORAGE_KEYS = {
	theme: 'bw-theme',
	lang: 'bw-target-lang',
	style: 'bw-style',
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

function queryElements() {
	const sourcePane = document.getElementById('source-pane');
	const sourceInput = document.getElementById('source-input') as HTMLTextAreaElement | null;
	const clearBtn = document.getElementById('clear-btn') as HTMLButtonElement | null;
	const charCountEl = document.getElementById('char-count');
	const focusHintEl = document.getElementById('focus-hint');

	const outputPane = document.getElementById('output-pane');
	const outputScroll = document.getElementById('output-scroll');
	const outputEmpty = document.getElementById('output-empty');
	const outputWrap = document.getElementById('output-wrap');
	const outputTextEl = document.getElementById('output-text');
	const streamCaret = document.getElementById('stream-caret');
	const outputError = document.getElementById('output-error');
	const outputErrorMsg = document.getElementById('output-error-msg');
	const retryBtn = document.getElementById('retry-btn') as HTMLButtonElement | null;
	const copyBtn = document.getElementById('copy-btn') as HTMLButtonElement | null;
	const copyLabel = document.getElementById('copy-label');
	const copyIconDefault = document.getElementById('copy-icon-default');
	const copyIconDone = document.getElementById('copy-icon-done');
	const statusDot = document.getElementById('status-dot');
	const statusBadge = document.getElementById('status-badge');
	const outputMeta = document.getElementById('output-meta');
	const latencyMeta = document.getElementById('latency-meta');
	const networkStatus = document.getElementById('network-status');

	const langSelect = document.getElementById('target-lang') as HTMLSelectElement | null;
	const styleSelect = document.getElementById('translation-style') as HTMLSelectElement | null;
	const themeButtons = Array.from(
		document.querySelectorAll<HTMLButtonElement>('[data-theme-choice]'),
	);

	if (
		!sourceInput ||
		!sourcePane ||
		!clearBtn ||
		!charCountEl ||
		!outputPane ||
		!outputScroll ||
		!outputEmpty ||
		!outputWrap ||
		!outputTextEl ||
		!streamCaret ||
		!outputError ||
		!outputErrorMsg ||
		!retryBtn ||
		!copyBtn ||
		!copyLabel ||
		!copyIconDefault ||
		!copyIconDone ||
		!statusDot ||
		!statusBadge ||
		!outputMeta ||
		!latencyMeta ||
		!langSelect ||
		!styleSelect
	) {
		return null;
	}

	return {
		sourcePane,
		sourceInput,
		clearBtn,
		charCountEl,
		focusHintEl,
		outputPane,
		outputScroll,
		outputEmpty,
		outputWrap,
		outputTextEl,
		streamCaret,
		outputError,
		outputErrorMsg,
		retryBtn,
		copyBtn,
		copyLabel,
		copyIconDefault,
		copyIconDone,
		statusDot,
		statusBadge,
		outputMeta,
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
		sourcePane,
		sourceInput,
		clearBtn,
		charCountEl,
		focusHintEl,
		outputScroll,
		outputEmpty,
		outputWrap,
		outputTextEl,
		streamCaret,
		outputError,
		outputErrorMsg,
		retryBtn,
		copyBtn,
		copyLabel,
		copyIconDefault,
		copyIconDone,
		statusDot,
		statusBadge,
		outputMeta,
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
	// Language & Style Preferences
	// ------------------------------------------------------------------------
	let targetLang: TargetLangId = normalizeTargetLang(readStorage(STORAGE_KEYS.lang));
	let translationStyle: TranslationStyleId = normalizeStyle(readStorage(STORAGE_KEYS.style));

	langSelect.value = targetLang;
	styleSelect.value = translationStyle;

	function getModeTag(): string {
		const langShort =
			TARGET_LANGUAGES.find((item) => item.id === targetLang)?.short ?? 'AUTO';
		const styleShort =
			TRANSLATION_STYLES.find((item) => item.id === translationStyle)?.short ?? 'STD';
		return `${langShort} · ${styleShort}`;
	}

	// ------------------------------------------------------------------------
	// Translation State & UI Helpers
	// ------------------------------------------------------------------------
	let activeController: AbortController | null = null;
	let debounceTimer: number | null = null;
	let copyResetTimer: number | null = null;
	let requestSeq = 0;
	let currentTranslation = '';
	let isComposing = false;
	let pastePending = false;

	function setStatus(
		state: 'idle' | 'loading' | 'streaming' | 'done' | 'error',
		badgeText?: string,
	): void {
		statusDot.className = 'inline-block w-1.5 h-1.5 rounded-full transition-colors';
		if (state === 'loading' || state === 'streaming') {
			statusDot.classList.add('geist-dot-active');
			statusBadge.textContent = badgeText || 'TRANSLATING…';
			statusBadge.className = 'font-mono text-[11px] text-accent';
		} else if (state === 'error') {
			statusDot.classList.add('bg-error');
			statusBadge.textContent = badgeText || 'ERROR';
			statusBadge.className = 'font-mono text-[11px] text-error';
		} else if (state === 'done') {
			statusDot.classList.add('bg-ink');
			statusBadge.textContent = badgeText || getModeTag();
			statusBadge.className = 'font-mono text-[11px] text-mute';
		} else {
			statusDot.classList.add('bg-hairline-strong');
			statusBadge.textContent = badgeText || getModeTag();
			statusBadge.className = 'font-mono text-[11px] text-mute';
		}
	}

	function setCopyButtonState(copied: boolean): void {
		if (copied) {
			copyLabel.textContent = '已复制';
			copyIconDefault.classList.add('hidden');
			copyIconDone.classList.remove('hidden');
			copyBtn!.classList.add('text-ink', 'border-hairline-strong');
		} else {
			copyLabel.textContent = '复制';
			copyIconDefault.classList.remove('hidden');
			copyIconDone.classList.add('hidden');
			copyBtn!.classList.remove('text-ink', 'border-hairline-strong');
		}
	}

	function updateCopyVisibility(): void {
		const hasTranslation = currentTranslation.length > 0;
		copyBtn!.classList.toggle('hidden', !hasTranslation);
	}

	function resetOutputToIdle(): void {
		currentTranslation = '';
		outputTextEl!.textContent = '';
		streamCaret!.classList.add('hidden');
		outputWrap!.classList.add('hidden');
		outputError!.classList.add('hidden');
		outputEmpty!.classList.remove('hidden');
		outputMeta!.textContent = getModeTag();
		latencyMeta!.textContent = 'READY';
		setStatus('idle', getModeTag());
		setCopyButtonState(false);
		updateCopyVisibility();
	}

	function showOutputError(message: string, canRetry: boolean): void {
		streamCaret!.classList.add('hidden');
		outputEmpty!.classList.add('hidden');
		outputWrap!.classList.toggle('hidden', currentTranslation.length === 0);
		outputErrorMsg!.textContent = message;
		retryBtn!.classList.toggle('hidden', !canRetry);
		outputError!.classList.remove('hidden');
		setStatus('error', 'ERROR');
		latencyMeta!.textContent = canRetry ? 'FAILED' : 'LIMIT EXCEEDED';
		updateCopyVisibility();
	}

	function updateSourceMetrics(): boolean {
		const len = sourceInput!.value.length;
		const overLimit = len > MAX_CHARS;
		charCountEl!.textContent = `${len.toLocaleString()} / ${MAX_CHARS.toLocaleString()}`;
		charCountEl!.classList.toggle('text-error', overLimit);
		charCountEl!.classList.toggle('font-medium', overLimit);
		sourcePane!.dataset.invalid = overLimit ? 'true' : 'false';
		clearBtn!.classList.toggle('hidden', len === 0);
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

	function updateNetworkIndicator(): void {
		if (!networkStatus) return;
		const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
		networkStatus.classList.toggle('hidden', !offline);
	}

	// ------------------------------------------------------------------------
	// Core Streaming Translation
	// ------------------------------------------------------------------------
	async function startTranslation(rawText: string): Promise<void> {
		const trimmed = rawText.trim();
		abortActiveRequest();

		if (!trimmed) {
			resetOutputToIdle();
			return;
		}

		if (rawText.length > MAX_CHARS) {
			currentTranslation = '';
			outputTextEl!.textContent = '';
			showOutputError(
				`超出 ${MAX_CHARS.toLocaleString()} 字符上限（当前 ${rawText.length.toLocaleString()} 字符），请精简后再试。`,
				false,
			);
			return;
		}

		if (typeof navigator !== 'undefined' && navigator.onLine === false) {
			currentTranslation = '';
			outputTextEl!.textContent = '';
			showOutputError('当前网络已断开，请检查网络连接后重试。', true);
			return;
		}

		const currentId = ++requestSeq;
		const controller = new AbortController();
		activeController = controller;

		currentTranslation = '';
		outputTextEl!.textContent = '';
		outputEmpty!.classList.add('hidden');
		outputError!.classList.add('hidden');
		outputWrap!.classList.remove('hidden');
		streamCaret!.classList.remove('hidden');
		setCopyButtonState(false);
		updateCopyVisibility();
		setStatus('loading', 'CONNECTING…');
		outputMeta!.textContent = getModeTag();
		latencyMeta!.textContent = 'STREAMING';

		const startTime = performance.now();
		let ttftMs: number | null = null;

		try {
			const response = await fetch('/api/translate', {
				method: 'POST',
				signal: controller.signal,
				headers: {
					'Content-Type': 'application/json',
				},
				body: JSON.stringify({
					text: rawText,
					targetLang,
					style: translationStyle,
				}),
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

					const payload = line.slice(5).trim();
					if (payload === '[DONE]') continue;

					try {
						const parsed = JSON.parse(payload) as {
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
								outputScroll!.scrollHeight -
									outputScroll!.scrollTop -
									outputScroll!.clientHeight <
								48;

							currentTranslation += chunk;
							outputTextEl!.textContent = currentTranslation;
							updateCopyVisibility();

							if (nearBottom) {
								outputScroll!.scrollTop = outputScroll!.scrollHeight;
							}
						}
					} catch {
						// Ignore incomplete JSON fragments
					}
				}
			}

			// Flush trailing decoder bytes
			const tail = decoder.decode();
			if (tail) {
				buffer += tail;
			}

			if (currentId !== requestSeq) return;

			streamCaret!.classList.add('hidden');
			activeController = null;

			if (!currentTranslation) {
				showOutputError('翻译服务未返回有效内容，请重试。', true);
				return;
			}

			const totalSec = ((performance.now() - startTime) / 1000).toFixed(2);
			setStatus('done', getModeTag());
			outputMeta!.textContent = `${currentTranslation.length.toLocaleString()} chars`;
			latencyMeta!.textContent =
				ttftMs !== null ? `TTFT ${ttftMs}ms · ${totalSec}s` : `${totalSec}s`;
			updateCopyVisibility();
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

	function scheduleTranslation(immediate: boolean): void {
		const withinLimit = updateSourceMetrics();
		const value = sourceInput!.value;

		if (!value.trim()) {
			abortActiveRequest();
			resetOutputToIdle();
			return;
		}

		if (!withinLimit) {
			abortActiveRequest();
			currentTranslation = '';
			outputTextEl!.textContent = '';
			showOutputError(
				`超出 ${MAX_CHARS.toLocaleString()} 字符上限（当前 ${value.length.toLocaleString()} 字符），请精简后再试。`,
				false,
			);
			return;
		}

		if (immediate) {
			void startTranslation(value);
			return;
		}

		if (debounceTimer !== null) {
			window.clearTimeout(debounceTimer);
		}
		debounceTimer = window.setTimeout(() => {
			debounceTimer = null;
			void startTranslation(sourceInput!.value);
		}, DEBOUNCE_MS);
	}

	// ------------------------------------------------------------------------
	// Input Events (Paste Immediate + 400ms Debounce + IME Safe)
	// ------------------------------------------------------------------------
	sourceInput.addEventListener('compositionstart', () => {
		isComposing = true;
	});

	sourceInput.addEventListener('compositionend', () => {
		isComposing = false;
		scheduleTranslation(false);
	});

	sourceInput.addEventListener('paste', () => {
		pastePending = true;
		queueMicrotask(() => {
			if (pastePending) {
				pastePending = false;
				scheduleTranslation(true);
			}
		});
	});

	sourceInput.addEventListener('input', () => {
		if (pastePending) {
			pastePending = false;
			scheduleTranslation(true);
			return;
		}
		if (isComposing) {
			updateSourceMetrics();
			return;
		}
		scheduleTranslation(false);
	});

	// Language & style switchers immediately re-translate existing text
	langSelect.addEventListener('change', () => {
		targetLang = normalizeTargetLang(langSelect.value);
		writeStorage(STORAGE_KEYS.lang, targetLang);
		outputMeta.textContent = getModeTag();
		if (sourceInput.value.trim()) {
			scheduleTranslation(true);
		} else {
			setStatus('idle', getModeTag());
		}
	});

	styleSelect.addEventListener('change', () => {
		translationStyle = normalizeStyle(styleSelect.value);
		writeStorage(STORAGE_KEYS.style, translationStyle);
		outputMeta.textContent = getModeTag();
		if (sourceInput.value.trim()) {
			scheduleTranslation(true);
		} else {
			setStatus('idle', getModeTag());
		}
	});

	// ------------------------------------------------------------------------
	// Clear, Copy & Retry Actions
	// ------------------------------------------------------------------------
	function focusSource(selectAll: boolean): void {
		sourceInput!.focus({ preventScroll: true });
		if (selectAll && sourceInput!.value.length > 0) {
			sourceInput!.select();
		}
	}

	function clearAll(): void {
		abortActiveRequest();
		sourceInput!.value = '';
		updateSourceMetrics();
		resetOutputToIdle();
		focusSource(false);
	}

	async function triggerCopy(): Promise<void> {
		if (!currentTranslation) return;
		const ok = await copyText(currentTranslation);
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

	copyBtn.addEventListener('click', () => {
		void triggerCopy();
	});

	retryBtn.addEventListener('click', () => {
		if (sourceInput.value.trim()) {
			void startTranslation(sourceInput.value);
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
		// If the user re-entered the window by directly clicking the output pane or header controls, don't steal focus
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

		// 1. Ctrl/Cmd + K -> Quick-focus input box from anywhere
		if (mod && !event.shiftKey && !event.altKey && key.toLowerCase() === 'k') {
			event.preventDefault();
			focusSource(true);
			return;
		}

		// 2. `/` when not typing in a form field -> Quick-focus input box
		if (!mod && !event.altKey && key === '/' && !inFormField) {
			event.preventDefault();
			focusSource(true);
			return;
		}

		// 3. Esc -> Clear source & output and focus input
		if (key === 'Escape' && !mod && !event.altKey) {
			event.preventDefault();
			clearAll();
			return;
		}

		// 4. Ctrl/Cmd + Shift + C -> Copy full translation
		if (mod && event.shiftKey && !event.altKey && key.toLowerCase() === 'c') {
			if (currentTranslation) {
				event.preventDefault();
				void triggerCopy();
			}
			return;
		}

		// 5. Ctrl/Cmd + Enter -> Force immediate re-translate
		if (mod && key === 'Enter') {
			if (sourceInput.value.trim()) {
				event.preventDefault();
				scheduleTranslation(true);
			}
		}
	});

	// Online / offline listeners
	window.addEventListener('online', updateNetworkIndicator);
	window.addEventListener('offline', updateNetworkIndicator);

	// Initial bootstrap
	updateSourceMetrics();
	resetOutputToIdle();
	updateNetworkIndicator();

	if (document.activeElement === document.body) {
		focusSource(false);
	}
	updateFocusHint();
}
