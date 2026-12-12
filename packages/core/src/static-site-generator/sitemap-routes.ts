import type { SitemapConfig } from '../types/contracts.ts';
import { matchesAnyPathPattern, normalizePathname } from '../utils/path-pattern.ts';
import { buildSitemapLocation } from './sitemap.ts';

/**
 * Builds the ordered absolute locations for sitemap.xml.
 *
 * @remarks
 * `eligiblePathnames` must already be successfully exported and robots-indexable, each spelled as its Page is
 * addressed, in the app's page format (`/docs/intro/` under `'directory'`); `sitemap.exclude` matches them without
 * the trailing slash. Filtering here is only `sitemap.exclude`, then `extraUrls` are appended, with trailing slashes
 * stripped.
 * `extraUrls` always include (deduped) and are not subject to `exclude` or page robots.
 */
export function resolveSitemapLocations(input: {
	eligiblePathnames: readonly string[];
	sitemap: SitemapConfig;
	baseUrl: string;
	basePath: string;
}): string[] {
	const exclude = input.sitemap.exclude ?? [];
	const locations: string[] = [];
	const seen = new Set<string>();

	for (const pathname of input.eligiblePathnames) {
		if (matchesAnyPathPattern(normalizePathname(pathname), exclude)) {
			continue;
		}

		const location = buildSitemapLocation(input.baseUrl, input.basePath, pathname);
		if (seen.has(location)) {
			continue;
		}
		seen.add(location);
		locations.push(location);
	}

	for (const extraUrl of input.sitemap.extraUrls ?? []) {
		const location = buildSitemapLocation(
			input.baseUrl,
			input.basePath,
			/^https?:\/\//iu.test(extraUrl.trim()) ? extraUrl : normalizePathname(extraUrl.trim()),
		);
		if (seen.has(location)) {
			continue;
		}
		seen.add(location);
		locations.push(location);
	}

	return locations;
}
