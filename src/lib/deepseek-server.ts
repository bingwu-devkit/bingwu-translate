export function jsonResponse(payload: Record<string, unknown>, status: number): Response {
	return new Response(JSON.stringify(payload), {
		status,
		headers: {
			'Content-Type': 'application/json; charset=utf-8',
			'Cache-Control': 'no-store',
		},
	});
}

export function readEnv(key: string): string | undefined {
	const metaEnv = (import.meta.env as Record<string, string | undefined>)[key];
	const procEnv = (
		globalThis as { process?: { env?: Record<string, string | undefined> } }
	).process?.env?.[key];
	return (metaEnv || procEnv)?.trim() || undefined;
}

export function getDeepSeekConfig(): { apiKey?: string; baseUrl: string; model: string } {
	const apiKey = readEnv('DEEPSEEK_API_KEY');
	const baseUrl = (readEnv('DEEPSEEK_BASE_URL') || 'https://api.deepseek.com').replace(/\/+$/, '');
	const model = readEnv('DEEPSEEK_MODEL') || 'deepseek-flash';
	return { apiKey, baseUrl, model };
}
