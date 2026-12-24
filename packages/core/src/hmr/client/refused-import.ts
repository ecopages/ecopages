import {
	DEV_BUILD_URL_PARAM,
	DEV_BUILD_VERSION_URL,
	DEV_CURRENT_MODULE_HEADER,
	DEV_RECOVER_EVENT,
} from '../dev-recovery-events.ts';
import { GRAPH_VERSION_PARAM } from '../hmr-asset-paths.ts';

/**
 * Recovers the page when the dev server refused a module a dynamic import asked for.
 *
 * @remarks
 * A refused module script fires `error` on its element, which the recovery script hears, but a rejected `import()`
 * carries no status and reaches nobody but its caller, such as the initial import of the Page module. The caller
 * passes the URL that failed. When it names a vendor graph version, {@link DEV_BUILD_VERSION_URL} says whether it is
 * outdated, as it does for an `import()` in a served module: a `409` asks the page to reload through the recovery
 * script's shared budget, and any other answer means the import failed for a reason of its own, which is left to the
 * caller. The module is not requested again.
 *
 * @returns Whether the page was asked to reload.
 */
export async function recoverRefusedImport(url: string): Promise<boolean> {
	if ((await askWhetherOutdated(url)) === undefined) return false;
	window.dispatchEvent(new Event(DEV_RECOVER_EVENT));
	return true;
}

/** The URL the module of `url` has now, when the server refuses `url` for a version the module no longer has. */
export async function findCurrentUrl(url: string): Promise<string | undefined> {
	return (await askWhetherOutdated(url))?.headers.get(DEV_CURRENT_MODULE_HEADER) ?? undefined;
}

/** The server's `409` for an outdated `url`, or `undefined` for one it serves or when it does not answer. */
async function askWhetherOutdated(url: string): Promise<Response | undefined> {
	const parsed = URL.parse(url, location.href);
	if (parsed === null || !parsed.searchParams.has(GRAPH_VERSION_PARAM)) return undefined;
	try {
		const asked = `${DEV_BUILD_VERSION_URL}?${DEV_BUILD_URL_PARAM}=${encodeURIComponent(parsed.href)}`;
		const response = await fetch(asked, { cache: 'no-store' });
		await response.text();
		return response.status === 409 ? response : undefined;
	} catch {
		return undefined;
	}
}
