export const MAX_CHARS = 5000;

export const SUPPORTED_IMAGE_TYPES = [
	'image/png',
	'image/jpeg',
	'image/webp',
	'image/gif',
] as const;

export type SupportedImageMime = (typeof SUPPORTED_IMAGE_TYPES)[number];

export const MAX_RAW_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB raw file limit
export const IMAGE_COMPRESS_THRESHOLD_BYTES = Math.floor(2.5 * 1024 * 1024); // 2.5 MB passthrough threshold
export const MAX_UPLOAD_IMAGE_BYTES = 3 * 1024 * 1024; // 3 MB upload binary budget (safe under Vercel 4.5 MB limit)
export const MAX_IMAGE_DATA_URL_LENGTH = 4_300_000; // ~3.1 MB binary as base64 data URL
export const IMAGE_MAX_DIMENSION = 2400;

export type ImageActionMode = 'translate' | 'ocr';
export type OcrPurpose = 'text_recognition' | 'rich_layout_recognition';

export function normalizeImageActionMode(value: unknown): ImageActionMode {
	return value === 'ocr' ? 'ocr' : 'translate';
}

export function normalizeOcrPurpose(value: unknown): OcrPurpose {
	return value === 'rich_layout_recognition' ? 'rich_layout_recognition' : 'text_recognition';
}

export function isSupportedImageMime(mime: string): boolean {
	const normalized = mime.toLowerCase().trim();
	if (normalized === 'image/jpg') return true;
	return (SUPPORTED_IMAGE_TYPES as readonly string[]).includes(normalized);
}

export const TARGET_LANGUAGES = [
	{ id: 'auto', label: '自动（中 ↔ 英）', short: 'AUTO' },
	{ id: 'zh-CN', label: '简体中文', short: 'ZH' },
	{ id: 'en', label: '英文', short: 'EN' },
	{ id: 'ja', label: '日语', short: 'JA' },
	{ id: 'ko', label: '韩语', short: 'KO' },
	{ id: 'fr', label: '法语', short: 'FR' },
	{ id: 'de', label: '德语', short: 'DE' },
	{ id: 'es', label: '西班牙语', short: 'ES' },
] as const;

export type TargetLangId = (typeof TARGET_LANGUAGES)[number]['id'];

export const TRANSLATION_STYLES = [
	{ id: 'standard', label: '标准', short: 'STD' },
	{ id: 'technical', label: '学术/技术', short: 'TECH' },
	{ id: 'colloquial', label: '口语化', short: 'CASUAL' },
	{ id: 'polished', label: '精炼润色', short: 'POLISH' },
] as const;

export type TranslationStyleId = (typeof TRANSLATION_STYLES)[number]['id'];

const VALID_LANGS = new Set<string>(TARGET_LANGUAGES.map((item) => item.id));
const VALID_STYLES = new Set<string>(TRANSLATION_STYLES.map((item) => item.id));

export function normalizeTargetLang(value: unknown): TargetLangId {
	return typeof value === 'string' && VALID_LANGS.has(value) ? (value as TargetLangId) : 'auto';
}

export function normalizeStyle(value: unknown): TranslationStyleId {
	return typeof value === 'string' && VALID_STYLES.has(value)
		? (value as TranslationStyleId)
		: 'standard';
}

const TARGET_LANG_DIRECTIVES: Record<TargetLangId, string> = {
	auto: '如果输入文本以中文为主，将其翻译为地道、自然的英文；如果输入文本为其他语言（包括英文、日文、韩文、法文等），一律翻译为地道、流畅的简体中文。',
	'zh-CN': '将输入文本翻译为地道、流畅的简体中文。',
	en: 'Translate the input text into natural, idiomatic English.',
	ja: '将输入文本翻译为自然、地道的日语。',
	ko: '将输入文本翻译为自然、地道的韩语。',
	fr: '将输入文本翻译为自然、地道的法语。',
	de: '将输入文本翻译为自然、地道的德语。',
	es: '将输入文本翻译为自然、地道的西班牙语。',
};

const STYLE_DIRECTIVES: Record<TranslationStyleId, string> = {
	standard: '风格要求：准确、自然、流畅，贴合原文语气与专业度。',
	technical: '风格要求：严谨的学术/技术文档风格，专业术语准确统一，表达克制清晰，保留常见技术缩写或专有名词。',
	colloquial: '风格要求：日常口语化表达，轻松自然、地道顺口，避免书面腔与生硬直译。',
	polished: '风格要求：在忠实原意的前提下进行精炼与润色，使行文更凝练、优雅、富有表达力。',
};

export function buildSystemPrompt(targetLang: TargetLangId, style: TranslationStyleId): string {
	return [
		'你是一个极致专业、零废话的翻译引擎。',
		TARGET_LANG_DIRECTIVES[targetLang],
		STYLE_DIRECTIVES[style],
		'格式与输出约束：',
		'1. 严格保留原文的段落换行、缩进、列表符号、Markdown 标记及代码块结构；代码标识符、命令行与变量名保持原样，仅翻译自然语言部分。',
		'2. 仅输出译文内容本身，严禁添加任何开场白、解释、注释、标题或多余的引号。',
	].join('\n');
}

export function buildImageTranslateSystemPrompt(
	targetLang: TargetLangId,
	style: TranslationStyleId,
): string {
	return [
		'你是一个极致专业、零废话的图片文字翻译引擎。',
		'请准确识别图片中的全部可见文字，并按自然的视觉阅读顺序完整翻译。',
		TARGET_LANG_DIRECTIVES[targetLang],
		STYLE_DIRECTIVES[style],
		'格式与输出约束：',
		'1. 严格保留原文的段落换行、列表符号、表格内容及代码块结构；代码标识符、命令行、网址与变量名保持原样，仅翻译自然语言部分。',
		'2. 仅输出译文内容本身，严禁描述图片画面，严禁添加“图片内容如下”“这是一张……”等任何开场白、解释、注释或多余引号。',
		'3. 如果图片中完全没有可识别的文字，仅输出：图片中未检测到可翻译的文字。',
	].join('\n');
}
