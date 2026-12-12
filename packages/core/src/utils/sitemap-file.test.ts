import { describe, expect, test } from 'vitest';
import { resolveSitemapFile, sitemapSitePath } from './sitemap-file.ts';

describe('resolveSitemapFile and sitemapSitePath', () => {
	test('write the raw file name and link it as an encoded Site Path', () => {
		expect(resolveSitemapFile({})).toBe('sitemap.xml');
		expect(resolveSitemapFile({ fileName: '/maps/map#1.xml' })).toBe('maps/map#1.xml');
		expect(sitemapSitePath('maps/map#1.xml')).toBe('/maps/map%231.xml');
	});
});
