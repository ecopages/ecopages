import { BROWSER_BUILD_META } from '../client/navigation-attributes.ts';
import { DEV_INJECTED_ATTRIBUTE, DEV_RECOVERY_SCRIPT_URL } from './dev-recovery-script.ts';
import { stampGraphVersionUrls } from './graph-version-urls.ts';

/** The Browser Runtimes a document loads and the vendor graph version they are served at, taken together. */
export type DevRuntimes = {
	/** The vendor graph version the document is rendered at. */
	version: string;
	/** The URLs of the HMR client and of the other dev runtimes, in the order the document loads them. */
	urls: readonly string[];
};

/** The meta element the injector writes, as an element: text that only names the attribute does not match. */
const INJECTED_META = new RegExp(`<meta\\b[^>]*\\s${DEV_INJECTED_ATTRIBUTE}(?=[\\s/>=])[^>]*>`, 'iu');

function insertDevClientScripts(html: string, scripts: string): string {
	const headStart = /<head(?:\s[^>]*)?>/i;
	if (headStart.test(html)) {
		return html.replace(headStart, (head) => `${head}${scripts}`);
	}
	return html.replace(/<\/html>/i, `${scripts}</html>`);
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
		isVendorOutput: (pathname: string) => boolean;
		/** The URL a dev module is imported at now; see {@link stampGraphVersionUrls}. */
		moduleUrl?: (url: string) => string | undefined;
	},
): Promise<Response> {
	if (response.body === null) return response;

	const body = await response.text();
	const headers = new Headers(response.headers);
	headers.delete('Content-Length');
	const init = { status: response.status, statusText: response.statusText, headers };
	if (INJECTED_META.test(body)) return new Response(body, init);

	const runtimes = await options.resolveRuntimes();
	if (runtimes === undefined) return new Response(body, init);

	const scripts = [
		`<meta name="${BROWSER_BUILD_META}" content="${runtimes.version}" ${DEV_INJECTED_ATTRIBUTE}>`,
		`<script src="${DEV_RECOVERY_SCRIPT_URL}" ${DEV_INJECTED_ATTRIBUTE}></script>`,
		...runtimes.urls.map((url) => `<script type="module" src="${url}" ${DEV_INJECTED_ATTRIBUTE}></script>`),
	].join('');
	return new Response(
		stampGraphVersionUrls(
			insertDevClientScripts(body, scripts),
			runtimes.version,
			options.isVendorOutput,
			options.moduleUrl,
		),
		init,
	);
}
