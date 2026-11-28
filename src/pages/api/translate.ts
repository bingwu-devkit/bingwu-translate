import type { APIRoute } from 'astro';
import {
	MAX_CHARS,
	buildSystemPrompt,
	normalizeStyle,
	normalizeTargetLang,
} from '../../lib/translate-config';

export const prerender = false;

interface TranslateRequestBody {
	text?: unknown;
	targetLang?: unknown;
	style?: unknown;
}

function jsonResponse(payload: Record<string, unknown>, status: number): Response {
	return new Response(JSON.stringify(payload), {
		status,
		headers: {
			'Content-Type': 'application/json; charset=utf-8',
			'Cache-Control': 'no-store',
		},
	});
}

function readEnv(key: string): string | undefined {
	const metaEnv = (import.meta.env as Record<string, string | undefined>)[key];
	const procEnv = (
		globalThis as { process?: { env?: Record<string, string | undefined> } }
	).process?.env?.[key];
	return (metaEnv || procEnv)?.trim() || undefined;
}

export const POST: APIRoute = async ({ request }) => {
	let body: TranslateRequestBody;
	try {
		body = (await request.json()) as TranslateRequestBody;
	} catch {
		return jsonResponse({ error: '请求格式无效，需要 JSON 数据。' }, 400);
	}

	if (typeof body.text !== 'string') {
		return jsonResponse({ error: '缺少待翻译文本。' }, 400);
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

	const apiKey = readEnv('DEEPSEEK_API_KEY');
	if (!apiKey) {
		return jsonResponse(
			{ error: '服务端尚未配置 DEEPSEEK_API_KEY，请在环境变量中配置后重试。' },
			503,
		);
	}

	const baseUrl = (readEnv('DEEPSEEK_BASE_URL') || 'https://api.deepseek.com').replace(/\/+$/, '');
	const model = readEnv('DEEPSEEK_MODEL') || 'deepseek-flash';
	const targetLang = normalizeTargetLang(body.targetLang);
	const style = normalizeStyle(body.style);
	const systemPrompt = buildSystemPrompt(targetLang, style);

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
				messages: [
					{ role: 'system', content: systemPrompt },
					{ role: 'user', content: text },
				],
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
