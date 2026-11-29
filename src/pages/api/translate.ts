import type { APIRoute } from 'astro';
import { getDeepSeekConfig, jsonResponse } from '../../lib/deepseek-server';
import {
	MAX_CHARS,
	MAX_IMAGE_DATA_URL_LENGTH,
	buildImageTranslateSystemPrompt,
	buildSystemPrompt,
	normalizeStyle,
	normalizeTargetLang,
} from '../../lib/translate-config';

export const prerender = false;

interface TranslateRequestBody {
	text?: unknown;
	imageDataUrl?: unknown;
	targetLang?: unknown;
	style?: unknown;
}

const IMAGE_DATA_URL_PATTERN = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;

export const POST: APIRoute = async ({ request }) => {
	let body: TranslateRequestBody;
	try {
		body = (await request.json()) as TranslateRequestBody;
	} catch {
		return jsonResponse({ error: '请求格式无效，需要 JSON 数据。' }, 400);
	}

	const hasImage = typeof body.imageDataUrl === 'string' && body.imageDataUrl.trim().length > 0;
	const targetLang = normalizeTargetLang(body.targetLang);
	const style = normalizeStyle(body.style);

	let messages: Array<{
		role: 'system' | 'user';
		content:
			| string
			| Array<
					| { type: 'text'; text: string }
					| { type: 'image_url'; image_url: { url: string } }
			  >;
	}>;

	if (hasImage) {
		const imageDataUrl = (body.imageDataUrl as string).trim();
		if (!IMAGE_DATA_URL_PATTERN.test(imageDataUrl)) {
			return jsonResponse(
				{ error: '图片格式不受支持，请上传 PNG、JPEG、WebP 或 GIF 图片。' },
				400,
			);
		}
		if (imageDataUrl.length > MAX_IMAGE_DATA_URL_LENGTH) {
			return jsonResponse({ error: '图片体积过大，请压缩或裁剪后重试。' }, 400);
		}

		const systemPrompt = buildImageTranslateSystemPrompt(targetLang, style);
		messages = [
			{ role: 'system', content: systemPrompt },
			{
				role: 'user',
				content: [
					{ type: 'image_url', image_url: { url: imageDataUrl } },
					{ type: 'text', text: '请翻译这张图片中的全部可见文字。' },
				],
			},
		];
	} else {
		if (typeof body.text !== 'string') {
			return jsonResponse({ error: '缺少待翻译文本或图片。' }, 400);
		}

		const text = body.text;
		if (!text.trim()) {
			return jsonResponse({ error: '输入文本不能为空。' }, 400);
		}

		if (text.length > MAX_CHARS) {
			return jsonResponse(
				{ error: `超出 ${MAX_CHARS} 字符上限（当前 ${text.length} 字符），请精简后再试。` },
				400,
			);
		}

		const systemPrompt = buildSystemPrompt(targetLang, style);
		messages = [
			{ role: 'system', content: systemPrompt },
			{ role: 'user', content: text },
		];
	}

	const { apiKey, baseUrl, model } = getDeepSeekConfig();
	if (!apiKey) {
		return jsonResponse(
			{ error: '服务端尚未配置 DEEPSEEK_API_KEY，请在环境变量中配置后重试。' },
			503,
		);
	}

	let upstream: Response;
	try {
		upstream = await fetch(`${baseUrl}/chat/completions`, {
			method: 'POST',
			signal: request.signal,
			headers: {
				'Content-Type': 'application/json',
				Authorization: `Bearer ${apiKey}`,
			},
			body: JSON.stringify({
				model,
				messages,
				temperature: 0.3,
				stream: true,
				thinking: { type: 'disabled' },
			}),
		});
	} catch (error) {
		if (request.signal.aborted) {
			return new Response(null, { status: 499 });
		}
		const message =
			error instanceof Error && error.name === 'AbortError'
				? '请求已取消。'
				: '无法连接翻译服务，请检查网络后重试。';
		return jsonResponse({ error: message }, 502);
	}

	if (!upstream.ok || !upstream.body) {
		let detail = `上游服务返回异常（HTTP ${upstream.status}）`;
		try {
			const raw = await upstream.text();
			const parsed = JSON.parse(raw) as { error?: { message?: string } };
			if (parsed?.error?.message) {
				detail = `翻译服务错误：${parsed.error.message}`;
			}
		} catch {
			// Ignore malformed error body
		}
		const status = upstream.status === 401 || upstream.status === 429 ? upstream.status : 502;
		return jsonResponse({ error: detail }, status);
	}

	return new Response(upstream.body, {
		status: 200,
		headers: {
			'Content-Type': 'text/event-stream; charset=utf-8',
			'Cache-Control': 'no-cache, no-transform',
			Connection: 'keep-alive',
			'X-Accel-Buffering': 'no',
		},
	});
};
