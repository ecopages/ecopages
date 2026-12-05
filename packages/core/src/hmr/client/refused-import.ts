import { DEV_RECOVER_EVENT } from '../dev-recovery-events.ts';
import { GRAPH_VERSION_PARAM } from '../hmr-asset-paths.ts';

/**
 * Recovers the page when the dev server refused a module a dynamic import asked for.
 *
 * @remarks
 * A refused module script fires `error` on its element, which the recovery script hears, but a rejected `import()`
 * carries no status and reaches nobody but its caller, such as the initial import of the Page module. The caller
 * passes the URL that failed, and a URL that names a vendor graph version is asked for again: a `409` means the
 * server holds another version, so the page is asked to reload through the recovery script's shared budget, and
 * any other answer is a failure of its own, which is left to the caller.
 *
 * @returns Whether the page was asked to reload.
 */
export async function recoverRefusedImport(url: string): Promise<boolean> {
	const parsed = URL.parse(url, location.href);
	if (parsed === null || !parsed.searchParams.has(GRAPH_VERSION_PARAM)) return false;
	try {
		const response = await fetch(parsed, { cache: 'no-store' });
		if (response.status !== 409) return false;
		window.dispatchEvent(new Event(DEV_RECOVER_EVENT));
		return true;
	} catch {
		return false;
	}
}

/**
 * Whether the dev server answers `url` with the build error of its module.
 *
 * @remarks
 * A failed `import()` carries no status, so the URL is asked for again. The server answers a module it cannot build
 * with `500` and reports the error to the page, so the failure is already shown and the page has nothing to recover.
 */
export async function isBuildErrorImport(url: string): Promise<boolean> {
	try {
		return (await fetch(url, { cache: 'no-store' })).status === 500;
	} catch {
		return false;
	}
}
