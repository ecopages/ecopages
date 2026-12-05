import { findElements, parseHtml, type HtmlElementNode } from '../html/html-source-parser.ts';
import { GRAPH_VERSION_PARAM, VENDOR_URL_PREFIX, DEV_TRANSFORM_URL_PREFIX } from './hmr-asset-paths.ts';

const QUOTED_MODULE_URL = new RegExp(
	`(["'])((?:${DEV_TRANSFORM_URL_PREFIX}|${VENDOR_URL_PREFIX})/[^"'?#\\s<>]+\\.[A-Za-z0-9]+)((?:\\?[^"'#\\s<>]*)?)\\1`,
	'gu',
);

/** Splits a query on its separators and keeps them: an attribute escapes `&` as `&amp;`, and a URL can mix both. */
const QUERY_SEPARATOR = /(&amp;|&)/u;

/** The id of the script that carries the Page data envelope; see `EcoPropsScript`. */
const PAGE_DATA_SCRIPT_ID = '__ECO_PAGE_DATA__';

/** The key of the envelope that names the Page module. */
const PAGE_DATA_MODULE_URL_KEY = 'moduleUrl';

/** The vendor URLs of a document that no vendor build holds any more, as {@link stampGraphVersionUrls} found them. */
export type StampedDocument = {
	html: string;
	/** Vendor URLs a `script` or `link` of the document loads that `isVendorOutput` does not accept. */
	retiredVendorUrls: readonly string[];
};

type Edit = { start: number; end: number; replacement: string };

/** What the stamper asks of the dev server about the URLs of a document. */
export type StampOptions = {
	/** Whether `pathname` is a vendor entry or chunk a build holds now. */
	isVendorOutput: (pathname: string) => boolean;
	/** Whether `pathname` was a vendor entry the server served and no longer holds. */
	isRetiredVendorOutput: (pathname: string) => boolean;
	/** The URL a dev module is imported at now. */
	moduleUrl?: (url: string) => string | undefined;
};

type UrlContext = StampOptions & { graphVersion: string };

/**
 * Names the vendor graph version on every dev module and vendor entry URL of an HTML document, and the current version
 * of each dev module a URL position replaces.
 *
 * @remarks
 * A render resolves its URLs one after another while the vendor graph can still move, so the URLs it wrote can name
 * versions of different moments, and cached ones name older versions. The document is the one place that holds them
 * all, so the version it is sent at replaces whatever each URL named.
 *
 * The document is read with the HTML tokenizer, so only markup is changed: the attribute values of elements, and
 * the text of scripts, where a quoted URL is a module the browser loads. Text, comments, `<style>` and `<title>` are
 * left as they are, whatever they quote. A dev module URL is replaced by `moduleUrl`'s answer, the URL the importers of
 * the module name now, in exactly two places: an attribute value that is the URL, and the top-level `moduleUrl` of
 * the Page data envelope, which is how the Page a document names is the one instance its modules import, however old
 * the render or the cache that wrote it. A `moduleUrl` nested in the envelope's props is data of the Page and only
 * gets the version. A query separator is `&` or, in an attribute, `&amp;`; a URL may mix both, so each is split and
 * the version is appended with the escaped one when the query uses it.
 *
 * Only the vendor files `isVendorOutput` accepts, entries and chunks, are stamped, so a path that merely looks like
 * one stays as it is, which a script an Integration bundled in the `dist` output is. A `script` or `link` that loads a
 * vendor entry the server served and no longer holds, such as an entry an install moved after the render resolved it, is reported in `retiredVendorUrls`: the document names a file the server will
 * not serve, and the caller renders it again. A chunk's own imports of its siblings carry the version as well: the
 * vendor registry stamps each output once, when the build that holds it commits.
 */
export function stampGraphVersionUrls(html: string, graphVersion: string, options: StampOptions): StampedDocument {
	const context: UrlContext = { ...options, graphVersion };
	const nodes = parseHtml(html);
	const edits: Edit[] = [];
	const retiredVendorUrls: string[] = [];

	for (const element of findElements(nodes, () => true)) {
		for (const attribute of element.attributes) {
			if (attribute.valueEnd === attribute.valueStart) continue;
			const raw = html.slice(attribute.valueStart, attribute.valueEnd);
			const quoted = raw.startsWith('"') || raw.startsWith("'");
			const literal = quoted ? raw : `"${raw}"`;
			const stamped = stampLiteral(
				literal,
				context,
				(offset, length) => offset === 0 && length === literal.length,
			);
			if (stamped !== literal) {
				edits.push({
					start: attribute.valueStart,
					end: attribute.valueEnd,
					replacement: quoted ? stamped : stamped.slice(1, -1),
				});
			}
			const loaded = loadedVendorUrl(element, attribute.name, attribute.rawValue);
			if (loaded !== undefined && options.isRetiredVendorOutput(loaded)) retiredVendorUrls.push(loaded);
		}
		if (element.tagName === 'script') stampScript(html, element, context, edits);
	}

	return { html: applyEdits(html, edits), retiredVendorUrls };
}

/** The pathname of a vendor file an element loads through `attribute`, or `undefined` for any other value. */
function loadedVendorUrl(element: HtmlElementNode, attribute: string, value: string): string | undefined {
	const loads =
		(element.tagName === 'script' && attribute === 'src') || (element.tagName === 'link' && attribute === 'href');
	if (!loads) return undefined;
	const pathname = value.split(/[?#]/u, 1)[0]!;
	return pathname.startsWith(`${VENDOR_URL_PREFIX}/`) ? pathname : undefined;
}

/**
 * Stamps the quoted URLs of a script's text.
 *
 * @remarks
 * The text of a script is a module's code, an import map or data. The Page data envelope is the one whose top-level
 * `moduleUrl` is replaced.
 */
function stampScript(html: string, script: HtmlElementNode, context: UrlContext, edits: Edit[]): void {
	if (script.contentEnd <= script.startTagEnd) return;
	const text = html.slice(script.startTagEnd, script.contentEnd);
	const isPageData = script.attributes.some(
		(attribute) => attribute.name === 'id' && attribute.value === PAGE_DATA_SCRIPT_ID,
	);
	const envelopeUrl = isPageData ? findTopLevelString(text, PAGE_DATA_MODULE_URL_KEY) : undefined;
	const stamped = stampLiteral(text, context, (offset) => offset === envelopeUrl);
	if (stamped !== text) edits.push({ start: script.startTagEnd, end: script.contentEnd, replacement: stamped });
}

/**
 * Stamps each quoted URL of `text`; `isReplaced` says whether the URL at an offset, with its length, is a position
 * that takes the module's current URL, or only the version.
 */
function stampLiteral(
	text: string,
	context: UrlContext,
	isReplaced: (offset: number, length: number) => boolean,
): string {
	return text.replace(QUOTED_MODULE_URL, (match, quote: string, pathname: string, query: string, offset: number) => {
		if (pathname.startsWith(`${VENDOR_URL_PREFIX}/`) && !context.isVendorOutput(pathname)) return match;
		const separator = query.includes('&amp;') ? '&amp;' : '&';
		const current =
			pathname.startsWith(`${DEV_TRANSFORM_URL_PREFIX}/`) && isReplaced(offset, match.length)
				? context.moduleUrl?.(`${pathname}${query.replaceAll('&amp;', '&')}`)
				: undefined;
		if (current !== undefined) {
			return `${quote}${current.replaceAll('&', separator)}${separator}${GRAPH_VERSION_PARAM}=${context.graphVersion}${quote}`;
		}
		const tokens = query.slice(1).split(QUERY_SEPARATOR);
		let kept = '';
		for (let index = 0; index < tokens.length; index += 2) {
			const param = tokens[index]!;
			if (param === '' || param.startsWith(`${GRAPH_VERSION_PARAM}=`)) continue;
			kept = kept === '' ? param : `${kept}${tokens[index - 1]}${param}`;
		}
		return `${quote}${pathname}?${kept === '' ? '' : `${kept}${separator}`}${GRAPH_VERSION_PARAM}=${context.graphVersion}${quote}`;
	});
}

/**
 * The offset of the opening quote of the string value of `key` in the top-level object of `json`, or `undefined`
 * when the document has no such key at the top level.
 *
 * @remarks
 * It follows strings and nesting, so a key of a nested object, or a string that merely contains `"moduleUrl":`, is
 * not the key.
 */
function findTopLevelString(json: string, key: string): number | undefined {
	let depth = 0;
	for (let index = 0; index < json.length; index += 1) {
		const char = json[index]!;
		if (char === '{' || char === '[') depth += 1;
		else if (char === '}' || char === ']') depth -= 1;
		else if (char === '"') {
			const end = findStringEnd(json, index);
			if (end === -1) return undefined;
			if (depth === 1 && isKey(json, end) && readString(json, index, end) === key) {
				const value = skipSpace(json, skipSpace(json, end + 1) + 1);
				return json[value] === '"' ? value : undefined;
			}
			index = end;
		}
	}
	return undefined;
}

function findStringEnd(json: string, start: number): number {
	for (let index = start + 1; index < json.length; index += 1) {
		if (json[index] === '\\') index += 1;
		else if (json[index] === '"') return index;
	}
	return -1;
}

function isKey(json: string, stringEnd: number): boolean {
	return json[skipSpace(json, stringEnd + 1)] === ':';
}

function skipSpace(json: string, index: number): number {
	let next = index;
	while (next < json.length && /\s/u.test(json[next]!)) next += 1;
	return next;
}

function readString(json: string, start: number, end: number): string | undefined {
	try {
		const value: unknown = JSON.parse(json.slice(start, end + 1));
		return typeof value === 'string' ? value : undefined;
	} catch {
		return undefined;
	}
}

function applyEdits(html: string, edits: readonly Edit[]): string {
	return [...edits]
		.sort((left, right) => right.start - left.start)
		.reduce(
			(output, { start, end, replacement }) => `${output.slice(0, start)}${replacement}${output.slice(end)}`,
			html,
		);
}
