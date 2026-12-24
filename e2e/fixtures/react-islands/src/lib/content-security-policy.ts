import { randomBytes } from 'node:crypto';
import { createMiddleware } from '@ecopages/core';

/** The policies the tests ask for with `?policy=`. None allows `'self'`, so each tag needs the nonce. */
const policies: Record<string, (nonce: string) => string> = {
	'strict-dynamic': (nonce) => `script-src 'nonce-${nonce}' 'strict-dynamic'; object-src 'none'; base-uri 'self'`,
	nonce: (nonce) => `script-src 'nonce-${nonce}'`,
	'report-only': (nonce) => `script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'`,
	style: (nonce) => `script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'`,
};

export const contentSecurityPolicy = createMiddleware(async (ctx, next) => {
	const { request } = ctx;
	const name = new URL(request.url).searchParams.get('policy') ?? 'strict-dynamic';
	const policy = policies[name];
	if (!policy) return new Response('No such policy', { status: 400 });
	const nonce = randomBytes(16).toString('base64');
	ctx.nonce = nonce;
	const response = await next();
	const headers = new Headers(response.headers);
	const header = name === 'report-only' ? 'Content-Security-Policy-Report-Only' : 'Content-Security-Policy';
	headers.set(header, policy(nonce));
	return new Response(response.body, { status: response.status, headers });
});
