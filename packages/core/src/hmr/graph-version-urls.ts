import { GRAPH_VERSION_PARAM, VENDOR_URL_PREFIX, DEV_TRANSFORM_URL_PREFIX } from './hmr-asset-paths.ts';

const QUOTED_MODULE_URL = new RegExp(
	`(["'])((?:${DEV_TRANSFORM_URL_PREFIX}|${VENDOR_URL_PREFIX})/[^"'?#\\s<>]+\\.[A-Za-z0-9]+)((?:\\?[^"'#\\s<>]*)?)\\1`,
	'gu',
);

/** What precedes a module URL that names a Page: an attribute value, or the `moduleUrl` of the page data envelope. */
const MODULE_URL_POSITION = /(?:=|"moduleUrl":)\s*$/u;

/** Splits a query on its separators and keeps them: an attribute escapes `&` as `&amp;`, and a URL can mix both. */
const QUERY_SEPARATOR = /(&amp;|&)/u;

/**
 * Names the vendor graph version on every dev module and vendor entry URL of an HTML document, and the current version
 * of each dev module.
 *
 * @remarks
 * A render resolves its URLs one after another while the vendor graph can still move, so the URLs it wrote can name
 * versions of different moments, and cached ones name older versions. The document is the one place that holds them
 * all, so the version it is sent at replaces whatever each URL named. A dev module URL is replaced by `moduleUrl`'s
 * answer, the URL the importers of the module name now, so a Page the document names is the one instance its modules
 * import, however old the render or the cache that wrote it. A query separator is `&` or, in an attribute,
 * `&amp;`; a URL may mix both, so each is split and the version is appended with the escaped one when the query uses it.
 * A quoted URL is stamped wherever it sits, in an attribute or in the JSON of the page data, but only a dev module
 * URL of an attribute value or of the page data's `moduleUrl` is replaced, not one a paragraph quotes. Only the vendor files
 * `isVendorOutput` accepts, entries and chunks, are stamped, so a path that merely looks like one stays as it is. A
 * chunk's own imports of its siblings carry the version as well: the vendor registry stamps each output once, when the
 * build that holds it commits.
 */
export function stampGraphVersionUrls(
	html: string,
	graphVersion: string,
	isVendorOutput: (pathname: string) => boolean,
	moduleUrl?: (url: string) => string | undefined,
): string {
	return html.replace(QUOTED_MODULE_URL, (match, quote: string, pathname: string, query: string, offset: number) => {
		if (pathname.startsWith(`${VENDOR_URL_PREFIX}/`) && !isVendorOutput(pathname)) return match;
		const separator = query.includes('&amp;') ? '&amp;' : '&';
		const isModuleUrl =
			pathname.startsWith(`${DEV_TRANSFORM_URL_PREFIX}/`) &&
			MODULE_URL_POSITION.test(html.slice(Math.max(0, offset - 16), offset));
		const current = isModuleUrl ? moduleUrl?.(`${pathname}${query.replaceAll('&amp;', '&')}`) : undefined;
		if (current !== undefined) {
			return `${quote}${current.replaceAll('&', separator)}${separator}${GRAPH_VERSION_PARAM}=${graphVersion}${quote}`;
		}
		const tokens = query.slice(1).split(QUERY_SEPARATOR);
		let kept = '';
		for (let index = 0; index < tokens.length; index += 2) {
			const param = tokens[index]!;
			if (param === '' || param.startsWith(`${GRAPH_VERSION_PARAM}=`)) continue;
			kept = kept === '' ? param : `${kept}${tokens[index - 1]}${param}`;
		}
		return `${quote}${pathname}?${kept === '' ? '' : `${kept}${separator}`}${GRAPH_VERSION_PARAM}=${graphVersion}${quote}`;
	});
}
