import { afterEach, describe, expect, test, vi } from 'vitest';

/**
 * @remarks
 * Loads the module with the Windows flavor of `@ecopages/file-system/path`, so a file name built with
 * `path.join()` on Windows is checked on any OS.
 */
describe('resolveSitemapFile with Windows paths', () => {
	afterEach(() => {
		vi.doUnmock('@ecopages/file-system/path');
		vi.resetModules();
	});

	test('links a nested file name written with Windows separators at its forward-slash Site Path', async () => {
		vi.resetModules();
		vi.doMock('@ecopages/file-system/path', async (importOriginal) => {
			const actual = await importOriginal<typeof import('@ecopages/file-system/path')>();
			return { ...actual, path: actual.createPath('win32') };
		});
		const { resolveSitemapFile, sitemapSitePath } = await import('./sitemap-file.ts');

		const file = resolveSitemapFile({ fileName: 'maps\\map.xml' });

		expect(file).toBe('maps/map.xml');
		expect(sitemapSitePath(file)).toBe('/maps/map.xml');
	});
});
