import { escapeXmlText } from '../utils/html-escaping.ts';
import { joinBasePath } from '../utils/base-path.ts';

const ABSOLUTE_HTTP_URL = /^https?:\/\//iu;

/**
 * Joins a base origin, the Base Path and a Site Path, or takes an absolute URL, into a sitemap `<loc>` value.
 *
 * @remarks
 * Either is used as given, so its trailing slash stays or stays away: a Page answers at one of the two and redirects the
 * other. An origin root is `${origin}/`.
 */
export function buildSitemapLocation(baseUrl: string, basePath: string, pathnameOrUrl: string): string {
	const trimmed = pathnameOrUrl.trim();
	if (ABSOLUTE_HTTP_URL.test(trimmed)) {
		return /^https?:\/\/[^/?#]+$/iu.test(trimmed) ? `${trimmed}/` : trimmed;
	}

	const origin = baseUrl.replace(/\/+$/, '');
	return `${origin}${joinBasePath(basePath, trimmed.startsWith('/') ? trimmed : `/${trimmed}`)}`;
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
