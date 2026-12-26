import { randomBytes } from 'node:crypto';
import { createMiddleware } from '@ecopages/core';

export const strictPolicy = createMiddleware(async (context, next) => {
	const nonce = randomBytes(16).toString('base64');
	context.nonce = nonce;
	const response = await next();
	const headers = new Headers(response.headers);
	headers.set('Content-Security-Policy', `script-src 'nonce-${nonce}' 'strict-dynamic'; object-src 'none'`);
	return new Response(response.body, { status: response.status, headers });
});
