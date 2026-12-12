import { parseSegmentPath, type ParsedSegmentPath } from './segment-path-matcher.ts';

/**
 * The Site Path of a request: its pathname below the Base Path, raw as the URL spells it, and its decoded segments.
 *
 * @remarks
 * The request pipeline builds it once and every matcher takes it, so routes, explicit routes, API handlers, the
 * static output and header rules all match the site, never the public URL. The `Request` itself is never rewritten:
 * a handler that reads `request.url` sees the URL the browser used.
 */
export type RequestPath = {
	readonly pathname: string;
	readonly segments: ParsedSegmentPath;
};

/**
 * @throws An HTTP 400 `HttpError` for a malformed percent-escape.
 */
export function createRequestPath(pathname: string): RequestPath {
	return { pathname, segments: parseSegmentPath(pathname) };
}
