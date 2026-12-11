import { isFileResponse, markFileResponse } from './dist-file-handler.ts';

const QUALITY = /^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/u;
const MEDIA_RANGES = /(?:[^",]|"(?:[^"\\]|\\.)*")+/gu;

/** The highest quality the header gives one media type, or `undefined` when the header does not name it. */
function qualityOf(accept: string, mediaType: string): number | undefined {
	let quality: number | undefined;
	for (const range of accept.match(MEDIA_RANGES) ?? []) {
		const [candidate = '', ...parameters] = range
			.toLowerCase()
			.split(';')
			.map((part) => part.trim());
		if (candidate !== mediaType) continue;
		const qualityParameter = parameters
			.map((parameter) => /^q\s*=\s*(.*)$/u.exec(parameter)?.[1])
			.find((value) => value !== undefined);
		if (qualityParameter !== undefined && !QUALITY.test(qualityParameter)) continue;
		quality = Math.max(quality ?? 0, qualityParameter === undefined ? 1 : Number(qualityParameter));
	}
	return quality;
}

/**
 * Whether an `Accept` header prefers `text/markdown` over `text/html`.
 *
 * @remarks
 * Quality values decide: an exact media range overrides the `text/*` and any-type wildcards even at quality zero, and a tie
 * keeps HTML.
 */
export function prefersMarkdown(accept: string | null): boolean {
	if (!accept) return false;
	const markdown = qualityOf(accept, 'text/markdown');
	const html = qualityOf(accept, 'text/html');
	const wildcard = qualityOf(accept, 'text/*') ?? qualityOf(accept, '*/*') ?? 0;
	return (markdown ?? wildcard) > (html ?? wildcard);
}

export function withVaryAccept(response: Response): Response {
	const headers = new Headers(response.headers);
	const vary = headers
		.get('Vary')
		?.split(',')
		.map((field) => field.trim().toLowerCase());
	if (vary?.includes('*') || vary?.includes('accept')) return response;
	headers.append('Vary', 'Accept');
	const varied = new Response(response.body, { status: response.status, statusText: response.statusText, headers });
	return isFileResponse(response) ? markFileResponse(varied) : varied;
}
