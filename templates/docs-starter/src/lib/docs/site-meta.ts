/**
 * SEO and site-origin helpers for the docs starter.
 *
 * @remarks
 * Mirrored from `apps/docs/src/lib/docs/site-meta.ts` on purpose:
 * the starter must stay self-contained, so this module is kept in sync rather than shared.
 */
import type { PageMetadataProps } from '@ecopages/core';

export const ECOPAGES_GITHUB = 'https://github.com/ecopages/ecopages';
export const DEFAULT_OG_IMAGE_PATH = '/assets/images/default-og.png';
/** The site's name: the default page title, the `llms.txt` heading and the JSON-LD name. */
export const SITE_NAME = 'Docs starter';
/** What the site is, in one sentence: the default page description and the `llms.txt` summary. */
export const SITE_DESCRIPTION = 'An Ecopages docs template with MDX pages, sidebar navigation, and a theme toggle.';

/**
 * Strips trailing slashes from a site origin so URL interpolation cannot produce `//`.
 */
export function normalizeSiteOrigin(origin: string): string {
	return origin.replace(/\/+$/, '');
}

/**
 * Joins a site origin, the app's `baseUrl`, with a pathname into an absolute URL.
 */
export function absoluteUrl(pathname: string, origin: string): string {
	const base = normalizeSiteOrigin(origin);
	if (!pathname || pathname === '/') {
		return `${base}/`;
	}

	const path = pathname.startsWith('/') ? pathname : `/${pathname}`;
	return `${base}${path}`;
}

function isAbsoluteHttpUrl(value: string): boolean {
	try {
		const parsed = new URL(value);
		return parsed.protocol === 'http:' || parsed.protocol === 'https:';
	} catch {
		return false;
	}
}

/**
 * Resolves `metadata.image` (public path, `public/...`, or absolute `http(s)` URL) to an absolute URL.
 */
export function absoluteImageUrl(image: string | undefined, origin: string): string {
	const raw = image?.trim() || DEFAULT_OG_IMAGE_PATH;
	if (isAbsoluteHttpUrl(raw)) {
		return raw;
	}

	const withoutPublic = raw.replace(/^public\//, '/');
	const path = withoutPublic.startsWith('/') ? withoutPublic : `/${withoutPublic}`;
	return absoluteUrl(path, origin);
}

export function ogTypeForPathname(pathname: string | undefined): 'website' | 'article' {
	if (!pathname || pathname === '/') {
		return 'website';
	}

	return pathname.startsWith('/docs/') ? 'article' : 'website';
}

/**
 * Page metadata with the path of the page's Markdown twin, from `docs.urls.markdownTwin()`, or `null` when it has
 * none, and the origin absolute URLs use: the app's `baseUrl`, which a Page's `metadata` hook reads from
 * `appConfig`. A page without one, such as an error page, gets no absolute links.
 */
export type DocsPageMetadata = PageMetadataProps & { markdownTwin?: string | null; origin?: string };

export type DocsPageHeadLinks = {
	canonical: string | null;
	markdownAlternate: string | null;
};

/**
 * Canonical and Markdown alternate URLs emitted in docs HTML `<head>`.
 *
 * @remarks
 * The twin's path comes from the docs kit (`docs.urls.markdownTwin()`), which knows whether a page has one; this
 * only makes it absolute.
 */
export function docsPageHeadLinks(
	pathname: string | undefined,
	markdownTwin: string | null | undefined,
	origin: string,
): DocsPageHeadLinks {
	if (!pathname) {
		return { canonical: null, markdownAlternate: null };
	}

	return {
		canonical: absoluteUrl(pathname, origin),
		markdownAlternate: markdownTwin ? absoluteUrl(markdownTwin, origin) : null,
	};
}

export type SoftwareApplicationJsonLd = {
	'@context': 'https://schema.org';
	'@type': 'SoftwareApplication';
	name: string;
	description: string;
	url: string;
	applicationCategory: string;
	operatingSystem: string;
	license: string;
	sameAs: string[];
};

/**
 * Homepage identity for agents that parse JSON-LD.
 */
export function homepageSoftwareApplicationJsonLd(description: string, origin: string): SoftwareApplicationJsonLd {
	return {
		'@context': 'https://schema.org',
		'@type': 'SoftwareApplication',
		name: SITE_NAME,
		description,
		url: absoluteUrl('/', origin),
		applicationCategory: 'DeveloperApplication',
		operatingSystem: 'Any',
		license: 'https://opensource.org/licenses/MIT',
		sameAs: [ECOPAGES_GITHUB],
	};
}
