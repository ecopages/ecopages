import { describe, expect, test } from 'vitest';
import { buildSitemapLocation, renderSitemap } from '../../../static-site-generator/sitemap.ts';
import { rebaseSitemap } from './runtime-base-url-files.ts';

describe('rebaseSitemap', () => {
	test('moves the locations on the build origin to the runtime origin, as a build for that origin writes them', () => {
		const built = renderSitemap([
			buildSitemapLocation('http://localhost:3000', '/sub', '/'),
			buildSitemapLocation('http://localhost:3000', '/sub', '/a?b=1&c=2'),
			buildSitemapLocation('http://localhost:3000', '/sub', 'https://cdn.example.com/rss.xml'),
			buildSitemapLocation('http://localhost:3000', '/sub', 'http://localhost:30001/other'),
		]);
		const expected = renderSitemap([
			buildSitemapLocation('https://wiki.example.test', '/sub', '/'),
			buildSitemapLocation('https://wiki.example.test', '/sub', '/a?b=1&c=2'),
			'https://cdn.example.com/rss.xml',
			'http://localhost:30001/other',
		]);

		expect(rebaseSitemap(built, 'http://localhost:3000/', 'https://wiki.example.test/')).toBe(expected);
	});

	test('moves a root location without a Base Path', () => {
		const built = renderSitemap([buildSitemapLocation('http://build.test', '', '/')]);

		expect(rebaseSitemap(built, 'http://build.test', 'https://run.test')).toContain('<loc>https://run.test/</loc>');
	});

	test.each(['?x=1', '#top'])('moves an entry on the build origin that goes on with %s and no slash', (rest) => {
		const built = renderSitemap([buildSitemapLocation('http://build.test', '', `http://build.test${rest}`)]);

		expect(rebaseSitemap(built, 'http://build.test', 'https://run.test')).toContain(
			`<loc>https://run.test${rest}</loc>`,
		);
	});
});
