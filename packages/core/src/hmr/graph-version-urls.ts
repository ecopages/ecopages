import { GRAPH_VERSION_PARAM, VENDOR_URL_PREFIX, DEV_TRANSFORM_URL_PREFIX } from './hmr-asset-paths.ts';

const QUOTED_MODULE_URL = new RegExp(
	`(["'])((?:${DEV_TRANSFORM_URL_PREFIX}|${VENDOR_URL_PREFIX})/[^"'?#\\s<>]+\\.[A-Za-z0-9]+)((?:\\?[^"'#\\s<>]*)?)\\1`,
	'gu',
);

/** Splits a query on its separators and keeps them: an attribute escapes `&` as `&amp;`, and a URL can mix both. */
const QUERY_SEPARATOR = /(&amp;|&)/u;

/**
 * Names the vendor graph version on every dev module and vendor entry URL of an HTML document.
 *
 * @remarks
 * A render resolves its URLs one after another while the vendor graph can still move, so the URLs it wrote can name
 * versions of different moments, and cached ones name older versions. The document is the one place that holds them
 * all, so the version it is sent at replaces whatever each URL named. A query separator is `&` or, in an attribute,
 * `&amp;`; a URL may mix both, so each is split and the version is appended with the escaped one when the query uses it. A quoted URL is stamped wherever it sits, in an
 * attribute or in the JSON of the page data. A vendor chunk is named by its content and is imported without a
 * version, so only the vendor files `isVendorOutput` accepts, entries and chunks, are stamped, and a chunk's own imports
 * of its siblings carry the version the server names when it serves the chunk.
 */
export function stampGraphVersionUrls(
	html: string,
	graphVersion: string,
	isVendorOutput: (pathname: string) => boolean,
): string {
	return html.replace(QUOTED_MODULE_URL, (match, quote: string, pathname: string, query: string) => {
		if (pathname.startsWith(`${VENDOR_URL_PREFIX}/`) && !isVendorOutput(pathname)) return match;
		const tokens = query.slice(1).split(QUERY_SEPARATOR);
		let kept = '';
		for (let index = 0; index < tokens.length; index += 2) {
			const param = tokens[index]!;
			if (param === '' || param.startsWith(`${GRAPH_VERSION_PARAM}=`)) continue;
			kept = kept === '' ? param : `${kept}${tokens[index - 1]}${param}`;
		}
		const separator = query.includes('&amp;') ? '&amp;' : '&';
		return `${quote}${pathname}?${kept === '' ? '' : `${kept}${separator}`}${GRAPH_VERSION_PARAM}=${graphVersion}${quote}`;
	});
}
