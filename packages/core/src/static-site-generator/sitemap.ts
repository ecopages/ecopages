import { escapeXmlText } from '../utils/html-escaping.ts';
import { joinBasePath } from '../utils/base-path.ts';
import { normalizePathname } from '../utils/path-pattern.ts';

const ABSOLUTE_HTTP_URL = /^https?:\/\//iu;

/**
 * Joins a base origin, the Base Path and a Site Path, or takes an absolute URL, into a sitemap `<loc>` value.
 *
 * @remarks
 * A Site Path is used as given, so a Page's path keeps the trailing slash of its page format; an `extraUrls` entry
 * goes through {@link buildExtraUrlLocation}. An absolute `http(s)` URL has its trailing slashes stripped, except at
 * the origin root, which is `${origin}/`.
 */
export function buildSitemapLocation(baseUrl: string, basePath: string, pathnameOrUrl: string): string {
	const trimmed = pathnameOrUrl.trim();
	if (ABSOLUTE_HTTP_URL.test(trimmed)) {
		return normalizeAbsoluteLocation(trimmed);
	}

	const origin = baseUrl.replace(/\/+$/, '');
	return `${origin}${joinBasePath(basePath, trimmed.startsWith('/') ? trimmed : `/${trimmed}`)}`;
}

/**
 * The sitemap `<loc>` of a `sitemap.extraUrls` entry: like {@link buildSitemapLocation}, with the trailing slashes of a
 * relative entry stripped too.
 *
 * @remarks
 * `extraUrls` list files and endpoints, such as `/feed.xml` or `/api/feed`, whose URLs have no trailing slash; Pages
 * are listed on their own, in the page format.
 */
export function buildExtraUrlLocation(baseUrl: string, basePath: string, extraUrl: string): string {
	const trimmed = extraUrl.trim();
	return buildSitemapLocation(
		baseUrl,
		basePath,
		ABSOLUTE_HTTP_URL.test(trimmed) ? trimmed : normalizePathname(trimmed),
	);
}

/**
 * Renders a sitemap.org 0.9 urlset document from absolute location URLs.
 *
 * @remarks
 * Callers are responsible for deduplication; this serializer preserves input order.
 */
export function renderSitemap(locations: readonly string[]): string {
	const urls = locations.map((loc) => `  <url>\n    <loc>${escapeXmlText(loc)}</loc>\n  </url>`).join('\n');

	return [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
		urls,
		'</urlset>',
		'',
	].join('\n');
}

function normalizeAbsoluteLocation(location: string): string {
	if (/^https?:\/\/[^/]+\/?$/i.test(location)) {
		return `${location.replace(/\/+$/, '')}/`;
	}

	return location.replace(/\/+$/, '');
}
