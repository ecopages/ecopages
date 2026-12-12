import { path } from '@ecopages/file-system/path';
import type { SitemapConfig } from '../types/contracts.ts';

/**
 * The file the build writes the sitemap to, relative to the export directory: `sitemap.fileName` (`sitemap.xml` by
 * default) with forward slashes and without leading slashes.
 *
 * @remarks
 * The one place the name is resolved, shared by build and serve code: the static generator writes this file, and {@link sitemapSitePath} turns it
 * into the `appConfig.sitemapPath` links use.
 */
export function resolveSitemapFile(sitemap: Pick<SitemapConfig, 'fileName'>): string {
	return path.fromNative(sitemap.fileName ?? 'sitemap.xml').replace(/^\/+/u, '');
}

/**
 * The Site Path of the sitemap file `file`, from {@link resolveSitemapFile}, with each segment percent-encoded, so a
 * name such as `map#1.xml` is requested as the file and not as `/map` with a fragment.
 */
export function sitemapSitePath(file: string): string {
	return `/${file.split('/').map(encodeURIComponent).join('/')}`;
}
