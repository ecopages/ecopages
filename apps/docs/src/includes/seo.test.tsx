import { expect, test } from 'vitest';
import { renderToString } from '@ecopages/jsx/server';
import { Seo } from './seo';
import { docs } from '@/docs.config';
import { docsPageHeadLinks } from '@/lib/docs/site-meta';

const origin = 'http://localhost:3002';

test('Seo emits canonical and markdown alternate tags for docs pages', () => {
	const pathname = '/docs/getting-started/introduction';
	const markdownTwin = docs.urls.markdownTwin({ slug: 'getting-started/introduction' });
	const { canonical, markdownAlternate } = docsPageHeadLinks(pathname, markdownTwin, origin);
	const html = renderToString(
		Seo({
			title: 'Docs | Introduction',
			description: 'Getting started.',
			url: pathname,
			markdownTwin,
			origin,
		}),
	);

	expect(canonical).toBe('http://localhost:3002/docs/getting-started/introduction');
	expect(markdownAlternate).toBe('http://localhost:3002/docs/getting-started/introduction.md');
	expect(html).toContain(`rel="canonical"`);
	expect(html).toContain(`href="${canonical}"`);
	expect(html).toContain(`rel="alternate"`);
	expect(html).toContain(`type="text/markdown"`);
	expect(html).toContain(`href="${markdownAlternate}"`);
});

test('Seo omits markdown alternate on non-docs pages', () => {
	const html = renderToString(
		Seo({
			title: 'Home',
			description: 'Docs home.',
			url: '/',
			origin,
		}),
	);

	expect(html).toContain(`rel="canonical"`);
	expect(html).not.toContain(`type="text/markdown"`);
});

test('Seo emits no absolute link when the page gives no origin', () => {
	const html = renderToString(Seo({ title: 'Not found', description: 'Missing.', url: '/404' }));

	expect(html).not.toContain('rel="canonical"');
	expect(html).not.toContain('og:image');
});

test('Seo lists the breadcrumb trail as a BreadcrumbList with absolute URLs', () => {
	const html = renderToString(
		Seo({
			title: 'Docs | Writing',
			description: 'Writing pages.',
			url: '/docs/guides/writing',
			breadcrumbs: [
				{ label: 'Docs', href: '/docs/getting-started/introduction' },
				{ label: 'Guides', href: '/docs/guides/writing' },
				{ label: 'Writing', href: '/docs/guides/writing' },
			],
			origin,
		}),
	);
	const jsonLd = [...html.matchAll(/<script type="application\/ld\+json">([^<]+)<\/script>/gu)].map(
		(match) => JSON.parse(match[1]!) as { '@type': string; itemListElement?: { position: number; item: string }[] },
	);
	const trail = jsonLd.find((entry) => entry['@type'] === 'BreadcrumbList');

	expect(trail?.itemListElement?.map(({ position, item }) => [position, item])).toEqual([
		[1, `${origin}/docs/getting-started/introduction`],
		[2, `${origin}/docs/guides/writing`],
		[3, `${origin}/docs/guides/writing`],
	]);
});
