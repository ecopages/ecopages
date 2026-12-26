import { BROWSER_BUILD_META, DEV_CHANGE_META } from '../client/navigation-attributes.ts';
import { createDevRecoveryScript, DEV_INJECTED_ATTRIBUTE, DEV_RECOVERY_SCRIPT_URL } from './dev-recovery-script.ts';
import { findElements, parseHtml, type HtmlNode } from '../html/html-source-parser.ts';
import { stampGraphVersionUrls, withCurrentGraphVersion, type StampOptions } from './graph-version-urls.ts';
import type { VendorSnapshot } from '../types/dev-transform-types.ts';
import { stripModuleUrlQuery } from './hmr-asset-paths.ts';
import { readPolicyNonces } from '../utils/csp-nonce.ts';

/** The Browser Runtimes a document loads and the state of the vendor graph they were resolved at, taken together. */
export type DevRuntimes = {
	/** The state of the vendor graph the runtime URLs were resolved at; its version is the one the document names. */
	snapshot: VendorSnapshot;
	/** The URLs of the HMR client and of the other dev runtimes, in the order the document loads them. */
	urls: readonly string[];
};

/**
 * The error of a document the server cannot send consistent: the vendor graph moved while it was made, or it names a
 * vendor file no build holds.
 *
 * @remarks
 * The server never renders or resolves again to reach consistency. A request that crosses a rebuild is refused, with
 * the uncached error document, and the page recovers within the budget of its recovery script once the graph has
 * settled. Rendering again would run the middleware and the Endpoint handler of a request a second time.
 */
export class StaleDocumentError extends Error {
	constructor(reason: string) {
		super(
			`The vendor graph changed while this page was made, so it was not sent: ${reason} The page reloads on its own once the graph has settled.`,
		);
		this.name = 'StaleDocumentError';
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

/** The offset of the start of `<head>`'s content, or of `</html>` for a document without a head. */
function findDevScriptInsertion(nodes: readonly HtmlNode[]): number | undefined {
	const [head] = findElements(nodes, (element) => element.tagName === 'head');
	const [root] = findElements(nodes, (element) => element.tagName === 'html');
	return head?.startTagEnd ?? (root && root.contentEnd < root.end ? root.contentEnd : undefined);
}

/** Names the inline recovery script to the routers, so a client navigation never runs it a second time. */
const DEV_RECOVERY_SCRIPT_ID = 'eco-dev-recovery';

const POLICY_HEADERS = ['Content-Security-Policy', 'Content-Security-Policy-Report-Only'];

/**
 * Whether the recovery script can be written into the document: no policy is known to refuse it.
 *
 * @remarks
 * A policy of a `<meta>` cannot be told the nonce, and a policy the app configures (`hasConfiguredPolicy`) is added
 * after the document is made and replaces the one the response carries. A report-only policy without a nonce would
 * report the tag.
 */
function allowsInlineScript(
	nodes: readonly HtmlNode[],
	headers: Headers,
	nonce: string | undefined,
	hasConfiguredPolicy: boolean,
): boolean {
	if (hasConfiguredPolicy) return false;
	const metaPolicies = findElements(
		nodes,
		(element) =>
			element.tagName === 'meta' &&
			element.attributes.some(
				({ name, value }) => name === 'http-equiv' && value.toLowerCase() === 'content-security-policy',
			),
	);
	if (metaPolicies.length > 0) return false;
	return nonce !== undefined || !POLICY_HEADERS.some((name) => headers.has(name));
}

/**
 * Makes an HTML response a dev document: names the vendor graph version in it, adds the recovery script and loads each
 * runtime with a script at the start of `<head>`, or before `</html>` when the document has no head.
 *
 * @remarks
 * The injector owns the dev document: it buffers the body, asks `resolveRuntimes` for the runtimes once, as one
 * snapshot of the vendor graph, and writes them with the version of that snapshot. The version is the `<meta>` the
 * HMR client and the routers read, and it is stamped on the dev module and vendor URLs that load code; see
 * {@link stampGraphVersionUrls}. What the injector adds carries {@link DEV_INJECTED_ATTRIBUTE}, and a `<meta>` element
 * that carries it marks a document as done, not text that names it, so a response that passes through more than one
 * development layer is changed once, and the renderer writes no meta in dev. A response without a body, such as a
 * `304` or the answer to HEAD, is returned as it is, and so is a document when `resolveRuntimes` has no runtimes to
 * give.
 *
 * It never resolves again to catch up with a graph that moved. Once the document is stamped, the snapshot is checked
 * against the graph in the same step, and a document is refused with a {@link StaleDocumentError} when the graph moved
 * since the snapshot, or when it loads a vendor file the graph no longer holds. The runtime URLs are checked by the
 * same rule as the vendor URLs of the body, since the injector writes them apart from the positions it stamps.
 *
 * Each runtime script names its runtime in `src`, so a Content Security Policy that allows `'self'` scripts allows it,
 * whatever URL the vendor graph gives the runtime. The recovery script is inline where no policy refuses it, so it
 * runs even when the server is gone before the document asks for anything, and is loaded from
 * {@link DEV_RECOVERY_SCRIPT_URL} otherwise. It is a classic script and comes first, and the
 * module scripts run in document order, so in a document with a `<head>`, as every Page's Html shell has, the
 * runtimes run before the page's scripts: the HMR client asks the navigation runtime to preserve reload state before
 * a page script changes the markup the router records. In a document without one they come last, after the page's
 * scripts.
 *
 * The module scripts block rendering, so they do not cost an app its cross-document view transitions. Chrome drops the
 * transition of a navigation, as if the page had not opted in, when it fetches a stylesheet again while a module script
 * in `<head>` still loads, unless that script blocks rendering. In development it fetches them again on every
 * navigation, since the browser revalidates every stylesheet. A module script of the app that is still loading once
 * these are done drops the transition the same way: its attributes are the app's.
 */
export async function injectDevClientRuntimes(
	response: Response,
	options: {
		resolveRuntimes: () => Promise<DevRuntimes | undefined>;
		/** Whether the vendor graph is still in the state of `snapshot`; read synchronously. */
		isCurrentSnapshot: (snapshot: VendorSnapshot) => boolean;
		/**
		 * The newest change of the source when the response was asked for. Taken later, it would hide a change that
		 * came during the render.
		 */
		change: number;
		/** Whether the app configures a Content Security Policy header, which this response does not carry yet. */
		hasConfiguredPolicy?: boolean;
	} & StampOptions,
): Promise<Response> {
	if (response.body === null) return response;

	const body = await response.text();
	const headers = new Headers(response.headers);
	headers.delete('Content-Length');
	const init = { status: response.status, statusText: response.statusText, headers };
	const nodes = parseHtml(body);
	if (isDevDocument(nodes)) return new Response(body, init);

	const runtimes = await options.resolveRuntimes();
	if (runtimes === undefined) return new Response(body, init);

	const { version } = runtimes.snapshot;
	const at = findDevScriptInsertion(nodes);
	const [nonce] = readPolicyNonces(headers);
	const scriptAttributes = nonce ? `${DEV_INJECTED_ATTRIBUTE} nonce="${nonce}"` : DEV_INJECTED_ATTRIBUTE;
	const recovery = allowsInlineScript(nodes, headers, nonce, options.hasConfiguredPolicy === true)
		? `<script data-eco-script-id="${DEV_RECOVERY_SCRIPT_ID}" ${scriptAttributes}>${createDevRecoveryScript()}</script>`
		: `<script src="${withCurrentGraphVersion(DEV_RECOVERY_SCRIPT_URL, version)}" ${scriptAttributes}></script>`;
	const scripts = [
		`<meta name="${BROWSER_BUILD_META}" content="${version}" ${DEV_INJECTED_ATTRIBUTE}>`,
		`<meta name="${DEV_CHANGE_META}" content="${options.change}" ${DEV_INJECTED_ATTRIBUTE}>`,
		recovery,
		...runtimes.urls.map(
			(url) =>
				`<script type="module" src="${withCurrentGraphVersion(url, version)}" blocking="render" ${scriptAttributes}></script>`,
		),
	].join('');
	const { html, retiredVendorUrls } = stampGraphVersionUrls(body, version, options, {
		nodes,
		insertion: at === undefined ? undefined : { at, html: scripts },
	});
	const retired = [
		...retiredVendorUrls,
		...runtimes.urls.map(stripModuleUrlQuery).filter((pathname) => options.isRetiredVendorOutput(pathname)),
	];
	if (retired.length > 0) {
		throw new StaleDocumentError(`It loads ${[...new Set(retired)].join(', ')}, which no build holds now.`);
	}
	if (!options.isCurrentSnapshot(runtimes.snapshot)) {
		throw new StaleDocumentError('A rebuild finished before it was stamped.');
	}
	return new Response(html, init);
}
