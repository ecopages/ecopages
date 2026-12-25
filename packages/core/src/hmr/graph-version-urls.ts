import { findElements, parseHtml, type HtmlElementNode, type HtmlNode } from '../html/html-source-parser.ts';
import { parseModuleSource } from '../cache/module-parse-cache.ts';
import { collectImportSites } from '../dev/transform-server/dev-transform-import-rewriter.ts';
import { GRAPH_VERSION_PARAM, VENDOR_URL_PREFIX, DEV_TRANSFORM_URL_PREFIX } from './hmr-asset-paths.ts';

const QUOTED_MODULE_URL = new RegExp(
	`(["'])((?:${DEV_TRANSFORM_URL_PREFIX}|${VENDOR_URL_PREFIX})/[^"'?#\\s<>]+\\.[A-Za-z0-9]+)((?:\\?[^"'#\\s<>]*)?)\\1`,
	'u',
);

/** Splits a query on its separators and keeps them: an attribute escapes `&` as `&amp;`, and a URL can mix both. */
const QUERY_SEPARATOR = /(&amp;|&)/u;

/** The id of the script that carries the Page data envelope the React renderer writes. */
const PAGE_DATA_SCRIPT_ID = '__ECO_PAGE_DATA__';

/** The key of the envelope that names the Page module. */
const PAGE_DATA_MODULE_URL_KEY = 'moduleUrl';

/** The `type` values of a script whose text is JavaScript. */
const JAVASCRIPT_SCRIPT_TYPES: ReadonlySet<string> = new Set([
	'',
	'module',
	'text/javascript',
	'application/javascript',
]);

/** The vendor URLs of a document that no vendor build holds any more, as {@link stampGraphVersionUrls} found them. */
export type StampedDocument = {
	html: string;
	/** Vendor URLs of a position the stamper reads that `isRetiredVendorOutput` accepts. */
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

/** Markup the stamper adds to the document in the same pass: `html` goes in at the offset `at` of the source. */
export type DocumentInsertion = { at: number; html: string };

type UrlContext = StampOptions & { graphVersion: string; retired: string[] };

/**
 * Names the vendor graph version on the dev module and vendor entry URLs of an HTML document that load code, and the
 * current version of each dev module a position replaces.
 *
 * @remarks
 * A render resolves its URLs one after another while the vendor graph can still move, so the URLs it wrote can name
 * versions of different moments, and cached ones name older versions. The document is the one place that holds them
 * all, so the version it is sent at replaces whatever each URL named.
 *
 * The stamper reads the positions where a URL loads a module, and no others: the `src` of a `<script>` and the `href`
 * of a `<link>`, the import specifiers of an inline script, the entries of an import map, and the top-level `moduleUrl`
 * of the Page data envelope, which is how the Page a document names is the one instance its modules import, however
 * old the render or the cache that wrote it. Every other attribute, the text of the page, comments, `<style>`,
 * `<title>`, other script data and a `moduleUrl` nested in the envelope's props are data of the application and are
 * not changed, whatever URL they spell. At each position a dev module URL is replaced by `moduleUrl`'s answer, the
 * URL the importers of the module name now. A query separator is `&` or, in an attribute, `&amp;`; a URL may mix
 * both, so each is split and the version is appended with the escaped one when the query uses it.
 *
 * Only the vendor files `isVendorOutput` accepts, entries and chunks, are stamped, so a path that merely looks like
 * one stays as it is, which a script an Integration bundled in the `dist` output is. A position that loads a vendor
 * entry the server served and no longer holds, such as an entry an install moved after the render resolved it, is
 * reported in `retiredVendorUrls`: the document names a file the server will not serve. A chunk's own imports of
 * its siblings carry the version as well: the vendor registry stamps each output once, when the build that holds it
 * commits.
 *
 * The edits and the `insertion` are applied in one pass over `html`, with the `nodes` the caller parsed.
 */
export function stampGraphVersionUrls(
	html: string,
	graphVersion: string,
	options: StampOptions,
	parsed: { nodes?: readonly HtmlNode[]; insertion?: DocumentInsertion } = {},
): StampedDocument {
	const context: UrlContext = { ...options, graphVersion, retired: [] };
	const edits: Edit[] = [];
	if (parsed.insertion)
		edits.push({ start: parsed.insertion.at, end: parsed.insertion.at, replacement: parsed.insertion.html });

	for (const element of findElements(parsed.nodes ?? parseHtml(html), () => true)) {
		for (const attribute of element.attributes) {
			if (attribute.valueEnd === attribute.valueStart || !isLoaderAttribute(element, attribute.name)) continue;
			const raw = html.slice(attribute.valueStart, attribute.valueEnd);
			const quoted = raw.startsWith('"') || raw.startsWith("'");
			const literal = quoted ? raw : `"${raw}"`;
			const stamped = stampLiteral(literal, context, true);
			if (stamped !== literal) {
				edits.push({
					start: attribute.valueStart,
					end: attribute.valueEnd,
					replacement: quoted ? stamped : stamped.slice(1, -1),
				});
			}
		}
		if (element.tagName === 'script') stampScript(html, element, context, edits);
	}

	return { html: applyEdits(html, edits), retiredVendorUrls: context.retired };
}

/** `url` with the version `graphVersion` in place of the one it names, for a URL the server resolved itself. */
export function withCurrentGraphVersion(url: string, graphVersion: string): string {
	const [pathname = url, ...rest] = url.split('?');
	return stampQuery(pathname, rest.length === 0 ? '' : `?${rest.join('?')}`, '&', graphVersion);
}

/** Whether `attribute` of `element` is one the browser loads code or a stylesheet from. */
function isLoaderAttribute(element: HtmlElementNode, attribute: string): boolean {
	return (
		(element.tagName === 'script' && attribute === 'src') || (element.tagName === 'link' && attribute === 'href')
	);
}

/**
 * Stamps the module URLs of a script's text: the import sites of JavaScript, the entries of an import map and the
 * module of the Page data envelope.
 *
 * @remarks
 * A script whose text does not parse is left as it is: it is data, or code the browser will report.
 */
function stampScript(html: string, script: HtmlElementNode, context: UrlContext, edits: Edit[]): void {
	if (script.contentEnd <= script.startTagEnd) return;
	const text = html.slice(script.startTagEnd, script.contentEnd);
	const attribute = (name: string) => script.attributes.find((candidate) => candidate.name === name)?.value;
	const literals: { start: number; end: number }[] = [];

	if (attribute('id') === PAGE_DATA_SCRIPT_ID) {
		const start = findTopLevelString(text, PAGE_DATA_MODULE_URL_KEY);
		if (start !== undefined) literals.push({ start, end: findStringEnd(text, start) + 1 });
	} else if (attribute('type')?.trim().toLowerCase() === 'importmap') {
		forEachJsonValueString(text, (start, end) => void literals.push({ start, end }));
	} else if (
		attribute('src') === undefined &&
		JAVASCRIPT_SCRIPT_TYPES.has(attribute('type')?.trim().toLowerCase() ?? '')
	) {
		const result = parseModuleSource('inline-script.js', text, { lang: 'js' });
		if (result.errors.length === 0) {
			for (const site of collectImportSites(result.program)) literals.push(site.literal);
		}
	}

	for (const { start, end } of literals) {
		const literal = text.slice(start, end);
		const stamped = stampLiteral(literal, context, true);
		if (stamped !== literal) {
			edits.push({ start: script.startTagEnd + start, end: script.startTagEnd + end, replacement: stamped });
		}
	}
}

/**
 * Stamps `literal`, a quoted string that is a module URL or not, and records the retired vendor entry it names.
 *
 * @remarks
 * `replace` says whether a dev module URL takes the module's current URL, or only the version.
 */
function stampLiteral(literal: string, context: UrlContext, replace: boolean): string {
	const match = QUOTED_MODULE_URL.exec(literal);
	if (match === null || match.index !== 0 || match[0].length !== literal.length) return literal;
	const [whole, quote = '"', pathname = '', query = ''] = match;
	if (pathname.startsWith(`${VENDOR_URL_PREFIX}/`)) {
		if (context.isRetiredVendorOutput(pathname)) context.retired.push(pathname);
		if (!context.isVendorOutput(pathname)) return whole;
	}
	const separator = query.includes('&amp;') ? '&amp;' : '&';
	const current =
		replace && pathname.startsWith(`${DEV_TRANSFORM_URL_PREFIX}/`)
			? context.moduleUrl?.(`${pathname}${query.replaceAll('&amp;', '&')}`)
			: undefined;
	if (current !== undefined) {
		return `${quote}${current.replaceAll('&', separator)}${separator}${GRAPH_VERSION_PARAM}=${context.graphVersion}${quote}`;
	}
	return `${quote}${stampQuery(pathname, query, separator, context.graphVersion)}${quote}`;
}

/** `pathname` and `query` with the graph version `graphVersion` in place of any the query names. */
function stampQuery(pathname: string, query: string, separator: string, graphVersion: string): string {
	const tokens = query.slice(1).split(QUERY_SEPARATOR);
	let kept = '';
	for (let index = 0; index < tokens.length; index += 2) {
		const param = tokens[index]!;
		if (param === '' || param.startsWith(`${GRAPH_VERSION_PARAM}=`)) continue;
		kept = kept === '' ? param : `${kept}${tokens[index - 1]}${param}`;
	}
	return `${pathname}?${kept === '' ? '' : `${kept}${separator}`}${GRAPH_VERSION_PARAM}=${graphVersion}`;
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

/** Calls `visit` with the bounds of each string of `json` that is a value, and not an object key. */
function forEachJsonValueString(json: string, visit: (start: number, end: number) => void): void {
	for (let index = 0; index < json.length; index += 1) {
		if (json[index] !== '"') continue;
		const end = findStringEnd(json, index);
		if (end === -1) return;
		if (!isKey(json, end)) visit(index, end + 1);
		index = end;
	}
}

/** Applies non-overlapping edits to `html` in one pass. */
function applyEdits(html: string, edits: readonly Edit[]): string {
	if (edits.length === 0) return html;
	const chunks: string[] = [];
	let position = 0;
	for (const { start, end, replacement } of [...edits].sort((left, right) => left.start - right.start)) {
		chunks.push(html.slice(position, start), replacement);
		position = end;
	}
	chunks.push(html.slice(position));
	return chunks.join('');
}
