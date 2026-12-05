import { BROWSER_BUILD_META } from '../client/navigation-attributes.ts';
import { removeBrowserBuildMeta } from '../html/browser-build-meta.ts';
import { stampGraphVersionUrls } from './graph-version-urls.ts';

function insertDevClientScripts(html: string, scripts: string): string {
	const headStart = /<head(?:\s[^>]*)?>/i;
	if (headStart.test(html)) {
		return html.replace(headStart, (head) => `${head}${scripts}`);
	}
	return html.replace(/<\/html>/i, `${scripts}</html>`);
}

/**
 * Loads each runtime URL from an HTML response with a module script at the start of `<head>`, or before `</html>`
 * when the document has no head.
 *
 * @remarks
 * Each script names its runtime in `src`, so a Content Security Policy that allows `'self'` scripts allows it,
 * whatever URL the vendor graph gives the runtime. A response without a body, such as a `304` or the answer to HEAD,
 * is returned as it is. A runtime the document already loads is skipped, because a response can pass through more than one
 * development layer before it reaches the client. The graph version `getBrowserBuildId` returns once the body is read
 * replaces any `<meta>` the document carries, so the HMR client and the routers know which vendor graph its URLs name. Module scripts run in
 * document order, so in a document with a `<head>`, as every Page's Html shell has, the runtimes run before the
 * page's scripts: the HMR client asks the navigation runtime to preserve reload state before a page script changes
 * the markup the router records. In a document without one they come last, after the page's scripts. The version
 * is also named on every dev module and vendor entry URL of the document; see {@link stampGraphVersionUrls}.
 */
export async function injectDevClientRuntimes(
	response: Response,
	runtimeUrls: readonly string[],
	options: { getBrowserBuildId?: () => string | undefined; isVendorOutput?: (pathname: string) => boolean } = {},
): Promise<Response> {
	if ((runtimeUrls.length === 0 && options.getBrowserBuildId === undefined) || response.body === null) {
		return response;
	}

	const body = await response.text();
	const browserBuildId = options.getBrowserBuildId?.();
	const html = browserBuildId === undefined ? body : removeBrowserBuildMeta(body);
	const headers = new Headers(response.headers);
	headers.delete('Content-Length');

	const versionTag =
		browserBuildId === undefined ? '' : `<meta name="${BROWSER_BUILD_META}" content="${browserBuildId}">`;
	const scripts =
		versionTag +
		runtimeUrls
			.map((url) => `<script type="module" src="${url}"></script>`)
			.filter((script) => !html.includes(script))
			.join('');

	const document = scripts ? insertDevClientScripts(html, scripts) : html;
	return new Response(
		browserBuildId === undefined
			? document
			: stampGraphVersionUrls(document, browserBuildId, options.isVendorOutput ?? (() => false)),
		{
			status: response.status,
			statusText: response.statusText,
			headers,
		},
	);
}
