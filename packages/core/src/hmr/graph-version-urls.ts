import { GRAPH_VERSION_PARAM, VENDOR_URL_PREFIX, DEV_TRANSFORM_URL_PREFIX } from './hmr-asset-paths.ts';

const QUOTED_MODULE_URL = new RegExp(
	`(["'])((?:${DEV_TRANSFORM_URL_PREFIX}|${VENDOR_URL_PREFIX})/[^"'?#\\s<>]+\\.js)((?:\\?[^"'#\\s<>]*)?)\\1`,
	'gu',
);

/**
 * Names the vendor graph version on every dev module and vendor entry URL of an HTML document.
 *
 * @remarks
 * A render resolves its URLs one after another while the vendor graph can still move, so the URLs it wrote can name
 * versions of different moments, and cached ones name older versions. The document is the one place that holds them
 * all, so the version it is sent at replaces whatever each URL named. An attribute separates query parameters with
 * `&amp;`, which the replacement keeps. A quoted URL is stamped wherever it sits, in an
 * attribute or in the JSON of the page data. A vendor chunk is named by its content and is imported without a
 * version, so only the entry URLs `isVendorEntry` accepts are stamped.
 */
export function stampGraphVersionUrls(
	html: string,
	graphVersion: string,
	isVendorEntry: (pathname: string) => boolean,
): string {
	return html.replace(QUOTED_MODULE_URL, (match, quote: string, pathname: string, query: string) => {
		if (pathname.startsWith(`${VENDOR_URL_PREFIX}/`) && !isVendorEntry(pathname)) return match;
		const separator = query.includes('&amp;') ? '&amp;' : '&';
		const kept = query
			.slice(1)
			.split(separator)
			.filter((param) => param !== '' && !param.startsWith(`${GRAPH_VERSION_PARAM}=`));
		return `${quote}${pathname}?${[...kept, `${GRAPH_VERSION_PARAM}=${graphVersion}`].join(separator)}${quote}`;
	});
}
