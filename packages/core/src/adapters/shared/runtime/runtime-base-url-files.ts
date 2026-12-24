import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../../../config/internal-types.ts';
import type { RouteRegistry } from '../../../router/server/route-registry.ts';
import { escapeRegExp } from '../../../utils/regex-escaping.ts';
import type { GeneratedFileRouteHandler } from '../http/generated-file-route-handler.ts';

/**
 * The build files that embed the build's `baseUrl`, rendered again for the `baseUrl` of a production start, by path
 * relative to the output directory; empty when the start serves the origin the build recorded.
 *
 * @remarks
 * `ECOPAGES_BASE_URL` can give a start another origin than the build's (`recordedBaseUrl`), as when one image serves
 * several environments. Pages render at request time with the start's origin, but the sitemap and Generated Files
 * were written once, at build, so they would link the build's origin. They are rendered once here, at startup, and
 * served from memory in place of the written files: a start never writes into `dist/`, which may be read-only or
 * shared by several replicas. The sitemap's locations move to the start's origin ({@link rebaseSitemap}), and each
 * Generated File whose written bytes hold the recorded origin runs again
 * ({@link GeneratedFileRouteHandler.renderFilesForBaseUrl}). A static host or `ecopages preview` serves the written
 * files, whose only origin is the build's.
 */
export async function renderRuntimeBaseUrlFiles(input: {
	appConfig: EcoPagesAppConfig;
	router: RouteRegistry;
	generatedFiles: GeneratedFileRouteHandler;
}): Promise<Map<string, Buffer>> {
	const { appConfig, router, generatedFiles } = input;
	const recordedBaseUrl = appConfig.recordedBaseUrl?.replace(/\/+$/, '');
	if (recordedBaseUrl === undefined || recordedBaseUrl === appConfig.baseUrl.replace(/\/+$/, '')) return new Map();

	const files = await generatedFiles.renderFilesForBaseUrl(router, recordedBaseUrl);
	if (appConfig.sitemapPath !== null) {
		const file = appConfig.sitemapPath.slice(1).split('/').map(decodeURIComponent).join('/');
		const output = path.join(appConfig.absolutePaths.distDir, file);
		if (fileSystem.exists(output)) {
			const sitemap = rebaseSitemap(fileSystem.readFileSync(output), recordedBaseUrl, appConfig.baseUrl);
			files.set(file, Buffer.from(sitemap, 'utf8'));
		}
	}
	return files;
}

/**
 * Moves every `<loc>` of the sitemap the build wrote from the origin `fromBaseUrl` to `toBaseUrl`.
 *
 * @remarks
 * The build lists each Page and relative `extraUrls` entry as `fromBaseUrl` joined with its path
 * (`buildSitemapLocation`), so moving that prefix gives what the build would write for `toBaseUrl`, without the page
 * metadata it read to choose the Pages. An absolute `extraUrls` entry on another origin is kept as written. An origin
 * holds no character `escapeXmlText` escapes, so the prefix matches the escaped text.
 */
export function rebaseSitemap(sitemap: string, fromBaseUrl: string, toBaseUrl: string): string {
	const from = fromBaseUrl.replace(/\/+$/, '');
	const to = toBaseUrl.replace(/\/+$/, '');
	return sitemap.replace(new RegExp(`<loc>${escapeRegExp(from)}(?=[/?#<])`, 'g'), () => `<loc>${to}`);
}
