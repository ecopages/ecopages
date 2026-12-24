import { describe, expect, test } from 'vitest';
import { resolveSitemapLocations } from './sitemap-routes.ts';

describe('resolveSitemapLocations', () => {
	test('keeps eligible pathnames and appends extraUrls', () => {
		const locations = resolveSitemapLocations({
			baseUrl: 'https://example.com',
			basePath: '',
			eligiblePathnames: ['/', '/blog'],
			sitemap: { enabled: true, extraUrls: ['/rss.xml'] },
		});

		expect(locations).toEqual(['https://example.com/', 'https://example.com/blog', 'https://example.com/rss.xml']);
	});

	test('drops exclude matches and always includes extraUrls', () => {
		const locations = resolveSitemapLocations({
			baseUrl: 'https://example.com',
			basePath: '',
			eligiblePathnames: ['/', '/admin', '/admin/users', '/about'],
			sitemap: { enabled: true, exclude: ['/admin/**'], extraUrls: ['/admin/manifest.json'] },
		});

		expect(locations).toEqual([
			'https://example.com/',
			'https://example.com/about',
			'https://example.com/admin/manifest.json',
		]);
	});

	test('puts the Base Path in page locations and in relative extraUrls', () => {
		expect(
			resolveSitemapLocations({
				baseUrl: 'https://example.com',
				basePath: '/sub',
				eligiblePathnames: ['/', '/blog/'],
				sitemap: {
					enabled: true,
					exclude: ['/blog'],
					extraUrls: ['/feed.xml', 'https://cdn.example.com/a.xml'],
				},
			}),
		).toEqual(['https://example.com/sub/', 'https://example.com/sub/feed.xml', 'https://cdn.example.com/a.xml']);
	});

	test('lists each Page as spelled, matches exclude without the slash, and keeps extraUrls as written', () => {
		expect(
			resolveSitemapLocations({
				baseUrl: 'https://example.com',
				basePath: '',
				eligiblePathnames: ['/', '/docs/intro/', '/admin/'],
				sitemap: {
					enabled: true,
					exclude: ['/admin'],
					extraUrls: ['/llms.txt', '/posts/one/', 'https://example.com/posts/two/', 'https://example.org'],
				},
			}),
		).toEqual([
			'https://example.com/',
			'https://example.com/docs/intro/',
			'https://example.com/llms.txt',
			'https://example.com/posts/one/',
			'https://example.com/posts/two/',
			'https://example.org/',
		]);
	});

	test('deduplicates an extraUrl that a Page with a literal extension already lists', () => {
		const locations = resolveSitemapLocations({
			baseUrl: 'https://example.com',
			basePath: '',
			eligiblePathnames: ['/', '/feed.xml'],
			sitemap: { enabled: true, extraUrls: ['/feed.xml', '/rss.xml'] },
		});

		expect(locations).toEqual([
			'https://example.com/',
			'https://example.com/feed.xml',
			'https://example.com/rss.xml',
		]);
	});
});
