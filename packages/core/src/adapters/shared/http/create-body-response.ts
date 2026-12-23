export type BodyResponseKind = 'json' | 'html' | 'text';

export type CreateBodyResponseInit = {
	status?: Response['status'];
	headers?: HeadersInit;
};

/** The statuses HTTP and the Fetch standard allow no body for. */
const BODILESS_STATUSES: ReadonlySet<number> = new Set([204, 205, 304]);

/**
 * Builds a typed HTTP response body for JSON, HTML, or plain text.
 *
 * @remarks
 * Sole internal emission path for adapter response helpers. Not exported from `@ecopages/core`.
 *
 * @throws When the status forbids a body, so content is never dropped without a sign. Node throws there too, without
 * saying what to use, and Bun does not.
 */
export function createBodyResponse(kind: BodyResponseKind, data: unknown, init?: CreateBodyResponseInit): Response {
	const headers = new Headers(init?.headers);
	const status = init?.status ?? 200;
	if (BODILESS_STATUSES.has(status)) {
		throw new TypeError(
			`[ecopages] A ${status} response cannot have a body, so it cannot send ${kind} content. Use response.status(${status}).empty() instead.`,
		);
	}

	if (kind === 'json') {
		if (!headers.has('Content-Type')) {
			headers.set('Content-Type', 'application/json; charset=utf-8');
		}
		return new Response(JSON.stringify(data), { status, headers });
	}

	if (kind === 'html') {
		if (!headers.has('Content-Type')) {
			headers.set('Content-Type', 'text/html; charset=utf-8');
		}
		return new Response(String(data), { status, headers });
	}

	if (!headers.has('Content-Type')) {
		headers.set('Content-Type', 'text/plain; charset=utf-8');
	}
	return new Response(String(data), { status, headers });
}
