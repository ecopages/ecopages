import '@ecopages/radiant/server/install-ssr-runtime';
import { renderToString } from '@ecopages/jsx/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineDocs, type DefineDocsOptions } from '@ecopages/docs-kit/config';
import { DocsHtml, DocsSeo, type DocsPageMetadata } from '@ecopages/docs-kit/layouts';

const origin = 'http://localhost:3002';

const options = {
	site: {
		title: 'Example',
		description: 'An example product.',
		favicon: { light: '/favicon/dark.svg', dark: '/favicon/light.svg' },
		appleTouchIcon: '/favicon/apple-touch-icon.png',
		manifest: '/favicon/site.webmanifest',
		image: '/assets/og.png',
	},
	sections: { guides: { title: 'Guides' } },
} satisfies DefineDocsOptions;
const docs = defineDocs(options);

const seo = (metadata: DocsPageMetadata) => renderToString(DocsSeo({ docs, metadata }));

function jsonLdBlocks(html: string): { '@type': string; itemListElement?: { position: number; item: string }[] }[] {
	return [...html.matchAll(/<script type="application\/ld\+json">([^<]+)<\/script>/gu)].map((match) =>
		JSON.parse(match[1]!),
	);
}

beforeEach(() => {
	vi.stubEnv('__ECOPAGES_BASE_PATH__', '');
	vi.stubEnv('__ECOPAGES_BASE_URL__', origin);
});
afterEach(() => vi.unstubAllEnvs());

describe('DocsSeo', () => {
	it('emits the canonical URL and the Markdown alternate of a docs page, on the app baseUrl', () => {
		const html = seo({
			title: 'Introduction | Example',
			description: 'Getting started.',
			url: '/docs/guides/intro',
			markdownTwin: '/docs/guides/intro.md',
			ogType: 'article',
		});

		expect(html).toContain(`<link rel="canonical" href="${origin}/docs/guides/intro/"`);
		expect(html).toContain(`<link rel="alternate" type="text/markdown" href="${origin}/docs/guides/intro.md"`);
		expect(html).toContain('<meta property="og:type" content="article"');
	});

	it('gives a page without a url no canonical link, and the site image as og:image', () => {
		const html = seo({ title: 'Not found', description: 'Missing.' });

		expect(html).not.toContain('rel="canonical"');
		expect(html).not.toContain('type="text/markdown"');
		expect(html).toContain(`<meta property="og:image" content="${origin}/assets/og.png"`);
		expect(html).toContain('<meta property="og:type" content="website"');
	});

	it('prefers the page image, and keeps an absolute one', () => {
		expect(seo({ title: 'T', description: 'D', image: 'https://cdn.test/a.png' })).toContain(
			'<meta property="og:image" content="https://cdn.test/a.png"',
		);
	});

	it('renders the favicons for each colour scheme, the touch icon and the manifest', () => {
		const html = seo({ title: 'T', description: 'D' });

		expect(html).toMatch(
			/<link rel="icon" type="image\/svg\+xml" href="\/favicon\/dark.svg" media="\(prefers-color-scheme: light\)"/u,
		);
		expect(html).toMatch(
			/<link rel="icon" type="image\/svg\+xml" href="\/favicon\/light.svg" media="\(prefers-color-scheme: dark\)"/u,
		);
		expect(html).toContain('<link rel="apple-touch-icon" sizes="180x180" href="/favicon/apple-touch-icon.png"');
		expect(html).toContain('<link rel="manifest" href="/favicon/site.webmanifest"');
	});

	it('lists the breadcrumb trail as a BreadcrumbList with absolute URLs, then the page JSON-LD', () => {
		const html = seo({
			title: 'Writing',
			description: 'Writing pages.',
			url: '/docs/guides/writing',
			breadcrumbs: [
				{ label: 'Docs', href: '/docs/guides/intro' },
				{ label: 'Writing', href: '/docs/guides/writing' },
			],
			jsonLd: [{ '@context': 'https://schema.org', '@type': 'SoftwareApplication' }],
		});
		const blocks = jsonLdBlocks(html);

		expect(blocks.map((block) => block['@type'])).toEqual(['BreadcrumbList', 'SoftwareApplication']);
		expect(blocks[0]!.itemListElement?.map(({ position, item }) => [position, item])).toEqual([
			[1, `${origin}/docs/guides/intro`],
			[2, `${origin}/docs/guides/writing`],
		]);
	});
});

describe('DocsSeo agent and trust metadata', () => {
	it('declares the site type as content by default', () => {
		expect(seo({ title: 'T', description: 'D' })).toContain('<meta name="is-agentic-site-type" content="content"');
	});

	it('takes another site type, and leaves the tag out with false', () => {
		const typed = defineDocs({ ...options, site: { ...options.site, agenticSiteType: 'business' } });
		const off = defineDocs({ ...options, site: { ...options.site, agenticSiteType: false } });

		expect(renderToString(DocsSeo({ docs: typed, metadata: { title: 'T', description: 'D' } }))).toContain(
			'<meta name="is-agentic-site-type" content="business"',
		);
		expect(renderToString(DocsSeo({ docs: off, metadata: { title: 'T', description: 'D' } }))).not.toContain(
			'is-agentic-site-type',
		);
	});

	it('renders the Organization JSON-LD first and the privacy and terms links, absolute on the baseUrl', () => {
		const site = defineDocs({
			...options,
			site: {
				...options.site,
				organization: {
					name: 'Example Inc.',
					url: '/',
					logo: '/logo.png',
					email: 'hello@example.test',
					sameAs: ['https://github.com/example'],
				},
				trust: { about: '/about', privacy: '/privacy', terms: 'https://example.test/terms' },
			},
		});
		const html = renderToString(
			DocsSeo({
				docs: site,
				metadata: {
					title: 'T',
					description: 'D',
					breadcrumbs: [{ label: 'Docs', href: '/docs/guides/intro' }],
				},
			}),
		);

		expect(jsonLdBlocks(html)).toEqual([
			{
				'@context': 'https://schema.org',
				'@type': 'Organization',
				name: 'Example Inc.',
				url: `${origin}/`,
				logo: `${origin}/logo.png`,
				email: 'hello@example.test',
				sameAs: ['https://github.com/example'],
			},
			expect.objectContaining({ '@type': 'BreadcrumbList' }),
		]);
		expect(html).toContain(`<link rel="privacy-policy" href="${origin}/privacy/"`);
		expect(html).toContain('<link rel="terms-of-service" href="https://example.test/terms"');
	});

	it('renders the organization telephone, PostalAddress and ContactPoint when the site gives them', () => {
		const site = defineDocs({
			...options,
			site: {
				...options.site,
				organization: {
					name: 'Example Inc.',
					url: '/',
					telephone: '+1 555 0100',
					address: { streetAddress: '1 Main St', addressLocality: 'Springfield', addressCountry: 'US' },
					contactPoint: { contactType: 'customer support', email: 'support@example.test' },
				},
			},
		});

		const [organization] = jsonLdBlocks(
			renderToString(DocsSeo({ docs: site, metadata: { title: 'T', description: 'D' } })),
		);

		expect(organization).toMatchObject({
			'@type': 'Organization',
			telephone: '+1 555 0100',
			address: {
				'@type': 'PostalAddress',
				streetAddress: '1 Main St',
				addressLocality: 'Springfield',
				addressCountry: 'US',
			},
			contactPoint: { '@type': 'ContactPoint', contactType: 'customer support', email: 'support@example.test' },
		});
	});

	it('with homeTwin on, advertises /index.md as the Markdown alternate of the home page and of no other', () => {
		const withTwin = defineDocs({ ...options, features: { homeTwin: true } });
		const head = (metadata: { url: string; markdownTwin?: string }) =>
			renderToString(DocsSeo({ docs: withTwin, metadata: { title: 'T', description: 'D', ...metadata } }));

		expect(head({ url: '/' })).toContain(`<link rel="alternate" type="text/markdown" href="${origin}/index.md"`);
		expect(head({ url: '/about' })).not.toContain('text/markdown');
		expect(head({ url: '/', markdownTwin: '/start.md' })).toContain(`href="${origin}/start.md"`);
		expect(seo({ title: 'T', description: 'D', url: '/' })).not.toContain('text/markdown');
	});

	it('renders no organization or trust links when the site gives none', () => {
		const html = seo({ title: 'T', description: 'D' });

		expect(html).not.toContain('Organization');
		expect(html).not.toContain('privacy-policy');
	});
});

describe('DocsHtml', () => {
	it('renders the document in the language given, with the head before the page', () => {
		const html = renderToString(
			DocsHtml({
				docs,
				metadata: { title: 'Home', description: 'D' },
				language: 'fr',
				pageProps: {},
				children: 'Page',
			}),
		);

		expect(html).toMatch(/^<html lang="fr"><head><meta charset="UTF-8">/u);
		expect(html).toMatch(/<title>Home<\/title>[\s\S]*<\/head>Page<\/html>$/u);
	});
});
