import { BROWSER_BUILD_META } from '../client/navigation-attributes.ts';
import { DEV_INJECTED_ATTRIBUTE, DEV_RECOVERY_SCRIPT_URL } from './dev-recovery-script.ts';
import { findElements, parseHtml, type HtmlNode } from '../html/html-source-parser.ts';
import { stampGraphVersionUrls, type StampOptions } from './graph-version-urls.ts';

/** How many times the runtimes are resolved again while the vendor graph moves under them. */
const SNAPSHOT_ROUNDS = 4;

/** The Browser Runtimes a document loads and the vendor graph version they are served at, taken together. */
export type DevRuntimes = {
	/** The vendor graph version the document is rendered at. */
	version: string;
	/** The URLs of the HMR client and of the other dev runtimes, in the order the document loads them. */
	urls: readonly string[];
};

/**
 * The error of a document that names a vendor file no vendor build holds, which the render that wrote the document
 * has to be run again to replace.
 *
 * @remarks
 * A render resolves the vendor URLs of its scripts, and an install between that and the injection can move an entry
 * to a URL the document does not name. The injector stamps the version the runtimes were resolved at, so a document
 * that kept the old URL would carry the current version beside a script the server refuses.
 */
export class RetiredVendorUrlError extends Error {
	readonly urls: readonly string[];

	constructor(urls: readonly string[]) {
		super(
			`The document loads ${[...new Set(urls)].join(', ')} from the vendor graph, which no longer holds ${urls.length === 1 ? 'it' : 'them'}.`,
		);
		this.name = 'RetiredVendorUrlError';
		this.urls = urls;
	}
}

/** The dev document marker: a `<meta>` element that carries the attribute, not text that names it. */
function isDevDocument(nodes: readonly HtmlNode[]): boolean {
	return (
		findElements(
			nodes,
			(element) =>
				element.tagName === 'meta' &&
				element.attributes.some((attribute) => attribute.name === DEV_INJECTED_ATTRIBUTE),
		).length > 0
	);
}

function insertDevClientScripts(html: string, nodes: readonly HtmlNode[], scripts: string): string {
	const [head] = findElements(nodes, (element) => element.tagName === 'head');
	const [root] = findElements(nodes, (element) => element.tagName === 'html');
	const at = head?.startTagEnd ?? (root && root.contentEnd < root.end ? root.contentEnd : undefined);
	return at === undefined ? html : `${html.slice(0, at)}${scripts}${html.slice(at)}`;
}

/**
 * Makes an HTML response a dev document: names the vendor graph version in it, loads the recovery script and each
 * runtime with a script at the start of `<head>`, or before `</html>` when the document has no head.
 *
 * @remarks
 * The injector owns the dev document: it buffers the body, asks `resolveRuntimes` for the runtimes and the version
 * once, as one snapshot, and writes both, so a document never holds a version and URLs of two moments. The version is
 * the `<meta>` the HMR client and the routers read, and it is stamped on every dev module and vendor URL of the
 * document, each dev module named by the version its importers name now; see {@link stampGraphVersionUrls}. What the injector adds carries {@link DEV_INJECTED_ATTRIBUTE}, and a `<meta>` element that carries it marks a
 * document as done, not text that names it, so a
 * response that passes through more than one development layer is changed once, and the renderer writes no meta in
 * dev. A response without a body, such as a `304` or the answer to HEAD, is returned as it is, and so is a document
 * when `resolveRuntimes` has no runtimes to give.
 *
 * Each script names its runtime in `src`, so a Content Security Policy that allows `'self'` scripts allows it,
 * whatever URL the vendor graph gives the runtime. The recovery script is a classic script and comes first, and the
 * module scripts run in document order, so in a document with a `<head>`, as every Page's Html shell has, the
 * runtimes run before the page's scripts: the HMR client asks the navigation runtime to preserve reload state before
 * a page script changes the markup the router records. In a document without one they come last, after the page's
 * scripts.
 */
export async function injectDevClientRuntimes(
	response: Response,
	options: {
		resolveRuntimes: () => Promise<DevRuntimes | undefined>;
		/** The vendor graph version now, read synchronously; the runtimes are resolved again while it moved since. */
		currentVersion: () => string;
	} & StampOptions,
): Promise<Response> {
	if (response.body === null) return response;

	const body = await response.text();
	const headers = new Headers(response.headers);
	headers.delete('Content-Length');
	const init = { status: response.status, statusText: response.statusText, headers };
	const nodes = parseHtml(body);
	if (isDevDocument(nodes)) return new Response(body, init);

	let runtimes = await options.resolveRuntimes();
	for (let round = 1; runtimes !== undefined && options.currentVersion() !== runtimes.version; round += 1) {
		if (round >= SNAPSHOT_ROUNDS) break;
		runtimes = await options.resolveRuntimes();
	}
	if (runtimes === undefined) return new Response(body, init);

	const scripts = [
		`<meta name="${BROWSER_BUILD_META}" content="${runtimes.version}" ${DEV_INJECTED_ATTRIBUTE}>`,
		`<script src="${DEV_RECOVERY_SCRIPT_URL}" ${DEV_INJECTED_ATTRIBUTE}></script>`,
		...runtimes.urls.map((url) => `<script type="module" src="${url}" ${DEV_INJECTED_ATTRIBUTE}></script>`),
	].join('');
	const { html, retiredVendorUrls } = stampGraphVersionUrls(
		insertDevClientScripts(body, nodes, scripts),
		runtimes.version,
		options,
	);
	if (retiredVendorUrls.length > 0) throw new RetiredVendorUrlError(retiredVendorUrls);
	return new Response(html, init);
}
