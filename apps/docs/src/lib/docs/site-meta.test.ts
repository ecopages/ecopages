import { expect, test } from 'vitest';
import {
	DEFAULT_OG_IMAGE_PATH,
	absoluteImageUrl,
	docsPageHeadLinks,
	homepageSoftwareApplicationJsonLd,
	ogTypeForPathname,
} from './site-meta';
import { ECOPAGES_GITHUB, SITE_NAME } from '@/site';

const origin = 'http://localhost:3000';

test('absoluteImageUrl strips public/ and falls back to the default OG path', () => {
	expect(absoluteImageUrl(undefined, origin)).toBe(`http://localhost:3000${DEFAULT_OG_IMAGE_PATH}`);
	expect(absoluteImageUrl('public/assets/images/default-og.png', origin)).toBe(
		`http://localhost:3000${DEFAULT_OG_IMAGE_PATH}`,
	);
	expect(absoluteImageUrl('/assets/images/default-og.png', origin)).toBe(
		`http://localhost:3000${DEFAULT_OG_IMAGE_PATH}`,
	);
	expect(absoluteImageUrl('https://your-domain.com/og-image.png', origin)).toBe(
		'https://your-domain.com/og-image.png',
	);
	expect(absoluteImageUrl('http://cdn.example.com/share.png', origin)).toBe('http://cdn.example.com/share.png');
});

test('ogTypeForPathname uses website on home and article on docs', () => {
	expect(ogTypeForPathname(undefined)).toBe('website');
	expect(ogTypeForPathname('/')).toBe('website');
	expect(ogTypeForPathname('/docs/getting-started/introduction')).toBe('article');
});

test('homepageSoftwareApplicationJsonLd names GitHub as sameAs', () => {
	const jsonLd = homepageSoftwareApplicationJsonLd('A static site generator.', origin);
	expect(jsonLd['@type']).toBe('SoftwareApplication');
	expect(jsonLd.name).toBe(SITE_NAME);
	expect(jsonLd.url).toBe('http://localhost:3000/');
	expect(jsonLd.sameAs).toEqual([ECOPAGES_GITHUB]);
});

test('docsPageHeadLinks emits the canonical URL and, for a page with a twin, its absolute Markdown alternate', () => {
	expect(docsPageHeadLinks(undefined, null, origin)).toEqual({ canonical: null, markdownAlternate: null });
	expect(docsPageHeadLinks('/', null, origin)).toEqual({
		canonical: 'http://localhost:3000/',
		markdownAlternate: null,
	});
	expect(
		docsPageHeadLinks('/docs/getting-started/introduction', '/docs/getting-started/introduction.md', origin),
	).toEqual({
		canonical: 'http://localhost:3000/docs/getting-started/introduction',
		markdownAlternate: 'http://localhost:3000/docs/getting-started/introduction.md',
	});
});
