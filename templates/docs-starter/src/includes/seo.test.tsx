import { expect, test } from 'vitest';
import { renderToString } from '@ecopages/jsx/server';
import { Seo } from './seo';
import { docsUrls } from '@/docs.site';
import { docsPageHeadLinks } from '@/lib/docs/site-meta';

const origin = 'http://localhost:3002';

test('Seo emits canonical and markdown alternate tags for docs pages', () => {
	const pathname = '/docs/getting-started/introduction';
	const markdownTwin = docsUrls.markdownTwin({ slug: 'getting-started/introduction' });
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
