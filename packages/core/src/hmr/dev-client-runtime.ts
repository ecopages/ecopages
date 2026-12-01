import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import type { BrowserBundleService } from '../assets/browser-bundle.service.ts';
import { removeStaleHmrEntrypointOutput } from './hmr-entrypoint-output.ts';
import { VENDOR_GRAPH_VERSION_META } from '../router/client/vendor-graph-version.ts';
import { escapeRegExp } from '../utils/regex-escaping.ts';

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

/** The vendor graph version a page is pinned to: the prefix served modules import vendors under, and its own. */
export type VendorGraphPin = {
	version: string;
	/** The prefix of the vendor URLs served modules and HTML name, such as `/assets/__eco_vendors__/`. */
	from: string;
	/** The prefix the version's files are served under, such as `/assets/__eco_vendors__@<version>/`. */
	to: string;
};

/**
 * Pins a page to one vendor graph version: stamps the version, maps the vendor prefix to the version's files with an
 * import map, and points the page's own vendor `src` and `href` attributes there too.
 *
 * @remarks
 * An import map remaps the imports of every module the page loads, a lazy one included, but not a URL in an
 * attribute, so the attributes are pinned in the same step, with the same version. The page then loads only files of
 * that version, which stay served after later builds.
 */
function pinVendorGraph(html: string, pin: VendorGraphPin): { html: string; head: string } {
	if (html.includes(`<meta name="${VENDOR_GRAPH_VERSION_META}"`)) return { html, head: '' };
	const attribute = new RegExp(`(\\s(?:src|href)=["'])${escapeRegExp(pin.from)}`, 'gu');
	const importMap = JSON.stringify({ imports: { [pin.from]: pin.to } });
	return {
		html: html.replace(attribute, `$1${pin.to}`),
		head: `<meta name="${VENDOR_GRAPH_VERSION_META}" content="${pin.version}"><script type="importmap">${importMap}</script>`,
	};
}

/**
 * Loads each runtime from an HTML response with a module script at the start of `<head>`, or before `</html>`
 * when the document has no head.
 *
 * @remarks
 * A runtime already imported by the document is skipped, and a document already pinned is not pinned again, because
 * a response can pass through more than one development layer before it reaches the client. The vendor graph pin
 * comes first, since an import map must precede every module script. Module scripts run in document order, so the
 * runtimes run before the page's scripts: the HMR client asks the navigation runtime to preserve reload state
 * before a page script changes the markup the router records.
 */
export async function injectDevClientRuntimes(
	response: Response,
	runtimes: readonly DevClientRuntime[],
	options: { vendorGraph?: VendorGraphPin } = {},
): Promise<Response> {
	if (runtimes.length === 0 && options.vendorGraph === undefined) {
		return response;
	}

	const headers = new Headers(response.headers);
	headers.delete('Content-Length');
	const pinned = options.vendorGraph
		? pinVendorGraph(await response.text(), options.vendorGraph)
		: { html: await response.text(), head: '' };
	const html = pinned.html;
	const scripts =
		pinned.head +
		runtimes
			.map((runtime) => `import '${runtime.url}'`)
			.filter((specifier) => !html.includes(specifier))
			.map((specifier) => `<script type="module">${specifier};</script>`)
			.join('');

	return new Response(scripts ? insertDevClientScripts(html, scripts) : html, {
		status: response.status,
		statusText: response.statusText,
		headers,
	});
}
