import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import { hasKnownStaticExtension } from './static-file-extensions.ts';

const ContentTypeMap = new Map<string, string>([
	['jpg', 'image/jpeg'],
	['jpeg', 'image/jpeg'],
	['png', 'image/png'],
	['gif', 'image/gif'],
	['bmp', 'image/bmp'],
	['svg', 'image/svg+xml'],
	['tiff', 'image/tiff'],
	['webp', 'image/webp'],
	['avif', 'image/avif'],
	['ico', 'image/x-icon'],
	['mp3', 'audio/mpeg'],
	['ogg', 'audio/ogg'],
	['wav', 'audio/wav'],
	['mp4', 'video/mp4'],
	['webm', 'video/webm'],
	['ogv', 'video/ogg'],
	['mov', 'video/quicktime'],
	['txt', 'text/plain'],
	['md', 'text/markdown'],
	['html', 'text/html'],
	['css', 'text/css'],
	['js', 'text/javascript'],
	['mjs', 'text/javascript'],
	['json', 'application/json'],
	['map', 'application/json'],
	['xml', 'application/xml'],
	['webmanifest', 'application/manifest+json'],
	['wasm', 'application/wasm'],
	['csv', 'text/csv'],
	['ttf', 'font/ttf'],
	['woff', 'font/woff'],
	['woff2', 'font/woff2'],
	['otf', 'font/otf'],
	['eot', 'application/vnd.ms-fontobject'],
	['gz', 'application/x-gzip'],
	['zip', 'application/zip'],
	['pdf', 'application/pdf'],
	['doc', 'application/msword'],
]);

/**
 * The content type of a file's extension, matched without regard to case, or `undefined` for an extension with none.
 *
 * @remarks
 * A Generated File needs a known extension, since a static host serves it by that extension alone; serving any other
 * file falls back to `text/plain` ({@link getContentType}).
 */
export function findContentType(file: string): string | undefined {
	const name = file.slice(file.lastIndexOf('/') + 1);
	const dot = name.lastIndexOf('.');
	return dot === -1 ? undefined : ContentTypeMap.get(name.slice(dot + 1).toLowerCase());
}

/** The content type of a file's extension ({@link findContentType}), or `text/plain` for an unknown one. */
export const getContentType = (file: string): string => findContentType(file) ?? 'text/plain';

/**
 * Check if a file path has a known static file extension.
 * @param file - The file name or path.
 * @returns true if the extension is recognized.
 */
export { hasKnownStaticExtension } from './static-file-extensions.ts';

/**
 * Returns the file a static server sends for `basePath`: the file itself, else `<basePath>/index.html`, else
 * `<basePath>.html`.
 *
 * @remarks
 * A dot in the path does not make it a file request, so `/v1.2` still finds the exported
 * `v1.2/index.html` or `v1.2.html`. The directory index goes first because it is where the build writes a Page, so a
 * flat `guide.html` copied from the public folder answers `/guide.html` and never takes `/guide` from the Page, as
 * `ecopages dev` and `ecopages start` answer it.
 */
export function resolveStaticFilePath(basePath: string): string | undefined {
	return [basePath, path.join(basePath, 'index.html'), `${basePath}.html`].find(
		(candidate) => fileSystem.exists(candidate) && !fileSystem.isDirectory(candidate),
	);
}

/**
 * A module for server utilities.
 */
export const ServerUtils = {
	getContentType,
	hasKnownStaticExtension,
	resolveStaticFilePath,
};
