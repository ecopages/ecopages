import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import type { BrowserBundleService } from '../assets/browser-bundle.service.ts';
import { removeStaleHmrEntrypointOutput } from './hmr-entrypoint-output.ts';
import { VENDOR_GRAPH_VERSION_META } from '../router/client/vendor-graph-version.ts';

/**
 * One browser script the dev server bundles once, serves at a fixed URL and loads from every HTML page.
 *
 * @remarks
 * The HMR client and the Dev Toolbar client are both runtimes. Each keeps its own `onFailure` policy, so a
 * toolbar that cannot be bundled is logged without taking the HMR client down with it.
 */
export type DevClientRuntime = {
	/** Name used in log lines and in the module a failed bundle reports. */
	name: string;
	/** URL the bundle is served at, and the module specifier injected into HTML. */
	url: string;
	/** Directory the bundle is emitted into. */
	workDir: string;
	/** Returns the browser entry to bundle, and throws when it cannot be resolved. */
	resolveEntry: () => string;
	/** Reports a bundle failure of this runtime. */
	onFailure: (error: unknown) => void;
};

/** Absolute path of the bundle a runtime emits. */
export function getDevClientRuntimePath(runtime: DevClientRuntime): string {
	return path.join(runtime.workDir, path.basename(runtime.url));
}

/**
 * Bundles a runtime into its work directory and reports whether the bundle exists.
 *
 * @remarks
 * Resolution, bundling and a missing output all end in `runtime.onFailure` and `false`; nothing throws.
 */
export async function bundleDevClientRuntime(
	runtime: DevClientRuntime,
	browserBundleService: Pick<BrowserBundleService, 'bundle'>,
): Promise<boolean> {
	const runtimePath = getDevClientRuntimePath(runtime);

	try {
		removeStaleHmrEntrypointOutput(runtimePath, runtime.name);

		const result = await browserBundleService.bundle({
			lane: 'hmr',
			entrypoints: [runtime.resolveEntry()],
			outdir: runtime.workDir,
			naming: path.basename(runtime.url),
			minify: false,
		});

		if (!result.success) {
			runtime.onFailure(result.logs);
			return false;
		}

		const emittedRuntime = result.outputs.find((output) => path.resolve(output.path) === path.resolve(runtimePath));
		if (!emittedRuntime || !fileSystem.exists(runtimePath)) {
			runtime.onFailure(new Error(`[${runtime.name}] Runtime bundle missing expected output at ${runtimePath}`));
			return false;
		}

		return true;
	} catch (error) {
		runtime.onFailure(error);
		return false;
	}
}

/** Serves the bundle of a runtime, or returns `null` when it was not emitted. */
export function readDevClientRuntime(runtime: DevClientRuntime): Response | null {
	const runtimePath = getDevClientRuntimePath(runtime);
	if (!fileSystem.exists(runtimePath)) {
		return null;
	}

	return new Response(fileSystem.readFileAsBuffer(runtimePath) as BodyInit, {
		headers: {
			'Content-Type': 'application/javascript',
			'Cache-Control': 'no-store, must-revalidate',
		},
	});
}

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
 * development layer before it reaches the client. `vendorGraphVersion` is stamped in a `<meta>` element first, once,
 * so the HMR client and the routers know which vendor build the page was rendered against. Module scripts run in
 * document order, so in a document with a `<head>`, as every Page's Html shell has, the runtimes run before the
 * page's scripts: the HMR client asks the navigation runtime to preserve reload state before a page script changes
 * the markup the router records. In a document without one they come last, after the page's scripts.
 */
export async function injectDevClientRuntimes(
	response: Response,
	runtimeUrls: readonly string[],
	options: { vendorGraphVersion?: string } = {},
): Promise<Response> {
	if ((runtimeUrls.length === 0 && options.vendorGraphVersion === undefined) || response.body === null) {
		return response;
	}

	const html = await response.text();
	const headers = new Headers(response.headers);
	headers.delete('Content-Length');

	const versionTag =
		options.vendorGraphVersion === undefined || html.includes(`<meta name="${VENDOR_GRAPH_VERSION_META}"`)
			? ''
			: `<meta name="${VENDOR_GRAPH_VERSION_META}" content="${options.vendorGraphVersion}">`;
	const scripts =
		versionTag +
		runtimeUrls
			.map((url) => `<script type="module" src="${url}"></script>`)
			.filter((script) => !html.includes(script))
			.join('');

	return new Response(scripts ? insertDevClientScripts(html, scripts) : html, {
		status: response.status,
		statusText: response.statusText,
		headers,
	});
}
