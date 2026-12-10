/**
 * SEO helpers for the docs site. Absolute URLs go through `docs.urls.absolute()` on the app's `baseUrl`.
 */
import type { PageMetadataProps } from '@ecopages/core';
import type { DocsCrumb } from '@ecopages/docs-kit/components';
import { docs } from '@/docs.config';
import { ECOPAGES_GITHUB, SITE_NAME } from '@/site';

export const DEFAULT_SITE_ORIGIN = 'https://ecopages.app';
export const DEFAULT_OG_IMAGE_PATH = '/assets/images/default-og.png';

/** The site origin, the app config's `baseUrl`: `ECOPAGES_BASE_URL`, or the production origin. */
export function configuredSiteOrigin(): string {
	return process.env.ECOPAGES_BASE_URL ?? DEFAULT_SITE_ORIGIN;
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
	return docs.urls.absolute(path, origin);
}

export function ogTypeForPathname(pathname: string | undefined): 'website' | 'article' {
	if (!pathname || pathname === '/') {
		return 'website';
	}

	return pathname.startsWith('/docs/') ? 'article' : 'website';
}

/**
 * Page metadata with the path of the page's Markdown twin, from `docs.urls.markdownTwin()`, or `null` when it has
 * none, the page's breadcrumb trail, which the head lists as JSON-LD, and the origin absolute URLs use: the app's
 * `baseUrl`, which a Page's `metadata` hook reads from `appConfig`. A page without one gets no absolute links.
 */
export type DocsPageMetadata = PageMetadataProps & {
	markdownTwin?: string | null;
	breadcrumbs?: readonly DocsCrumb[];
	origin?: string;
};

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
		canonical: docs.urls.absolute(pathname, origin),
		markdownAlternate: markdownTwin ? docs.urls.absolute(markdownTwin, origin) : null,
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
		url: docs.urls.absolute('/', origin),
		applicationCategory: 'DeveloperApplication',
		operatingSystem: 'Any',
		license: 'https://opensource.org/licenses/MIT',
		sameAs: [ECOPAGES_GITHUB],
	};
}
