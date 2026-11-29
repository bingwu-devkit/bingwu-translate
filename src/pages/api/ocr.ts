import type { APIRoute } from 'astro';
import { getDeepSeekConfig, jsonResponse } from '../../lib/deepseek-server';
import {
	MAX_UPLOAD_IMAGE_BYTES,
	isSupportedImageMime,
	normalizeOcrPurpose,
} from '../../lib/translate-config';

export const prerender = false;

interface DeepSeekOcrPage {
	index?: number;
	text?: string;
	finish_reason?: string;
}

interface DeepSeekOcrResponse {
	id?: string;
	purpose?: string;
	page_count?: number;
	pages?: DeepSeekOcrPage[];
	error?: { message?: string };
}

const OCR_GROUNDING_TAG_PATTERN =
	/<[|｜]ref[|｜]>[\s\S]*?<[|｜]\/ref[|｜]>\s*<[|｜]box[|｜]>[\s\S]*?<[|｜]\/box[|｜]>[ \t]*/g;
const OCR_STRAY_TAG_PATTERN =
	/<[|｜]\/?(?:ref|box|det|grounding)[|｜]>/g;

function cleanOcrPageText(raw: string): string {
	return raw
		.replace(OCR_GROUNDING_TAG_PATTERN, '')
		.replace(OCR_STRAY_TAG_PATTERN, '')
		.replace(/[ \t]+\n/g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

export const POST: APIRoute = async ({ request }) => {
	let formData: FormData;
	try {
		formData = await request.formData();
	} catch {
		return jsonResponse({ error: '请求格式无效，需要 multipart/form-data 图片数据。' }, 400);
	}

	const rawFile = formData.get('file');
	if (!(rawFile instanceof File)) {
		return jsonResponse({ error: '缺少待识别的图片文件。' }, 400);
	}

	if (rawFile.size <= 0) {
		return jsonResponse({ error: '图片文件为空，请重新选择。' }, 400);
	}

	if (rawFile.size > MAX_UPLOAD_IMAGE_BYTES + 512 * 1024) {
		return jsonResponse({ error: '图片体积过大，请压缩或裁剪后重试。' }, 400);
	}

	if (rawFile.type && !isSupportedImageMime(rawFile.type)) {
		return jsonResponse(
			{ error: '暂不支持该图片格式，请上传 PNG、JPEG、WebP 或 GIF 图片。' },
			400,
		);
	}

	const purpose = normalizeOcrPurpose(formData.get('purpose'));

	const { apiKey, baseUrl } = getDeepSeekConfig();
	if (!apiKey) {
		return jsonResponse(
			{ error: '服务端尚未配置 DEEPSEEK_API_KEY，请在环境变量中配置后重试。' },
			503,
		);
	}

	const upstreamForm = new FormData();
	upstreamForm.append('purpose', purpose);
	upstreamForm.append('file', rawFile, rawFile.name || 'image.png');

	let upstream: Response;
	try {
		upstream = await fetch(`${baseUrl}/v1/tools/ocr`, {
			method: 'POST',
			signal: request.signal,
			headers: {
				Authorization: `Bearer ${apiKey}`,
			},
			body: upstreamForm,
		});
	} catch (error) {
		if (request.signal.aborted) {
			return new Response(null, { status: 499 });
		}
		const message =
			error instanceof Error && error.name === 'AbortError'
				? '识别请求已取消。'
				: '无法连接 OCR 服务，请检查网络后重试。';
		return jsonResponse({ error: message }, 502);
	}

	const rawBody = await upstream.text();
	const trimmedBody = rawBody.trim();

	if (!upstream.ok) {
		let detail = `OCR 服务返回异常（HTTP ${upstream.status}）`;
		if (upstream.status === 404) {
			detail = '当前接口地址不支持 /v1/tools/ocr，请确认使用 DeepSeek 官方 API。';
		} else {
			try {
				const parsedErr = JSON.parse(trimmedBody) as DeepSeekOcrResponse;
				if (parsedErr?.error?.message) {
					detail = `OCR 服务错误：${parsedErr.error.message}`;
				}
			} catch {
				// Ignore non-JSON error body
			}
		}
		const status = upstream.status === 401 || upstream.status === 429 ? upstream.status : 502;
		return jsonResponse({ error: detail }, status);
	}

	let parsed: DeepSeekOcrResponse;
	try {
		parsed = JSON.parse(trimmedBody) as DeepSeekOcrResponse;
	} catch {
		return jsonResponse({ error: 'OCR 服务返回了无法解析的数据，请重试。' }, 502);
	}

	if (parsed.error?.message) {
		return jsonResponse({ error: `OCR 服务错误：${parsed.error.message}` }, 502);
	}

	const pages = Array.isArray(parsed.pages) ? [...parsed.pages] : [];
	pages.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));

	const text = pages
		.map((page) => (typeof page.text === 'string' ? cleanOcrPageText(page.text) : ''))
		.filter((segment) => segment.length > 0)
		.join('\n\n');

	return jsonResponse(
		{
			text,
			purpose,
			pageCount: parsed.page_count ?? pages.length,
			empty: text.length === 0,
		},
		200,
	);
};
