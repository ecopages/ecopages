import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { requireAppRuntime } from '../utils/app-runtime.ts';
import type { BrowserImport } from './asset-processing-service/processed-asset-ledger.ts';

const IMPORT_QUERY = '?import=';

/**
 * Names the `import(specifier)` of the module at `importer`, as {@link resolveBrowserImport} takes it.
 *
 * @remarks
 * It holds the importer's source key, so a key compiled into a server module still resolves after the build moved.
 */
export function toBrowserImportKey(app: EcoPagesAppConfig, importer: string, specifier: string): string {
	const file = importer.replace(/[?#].*$/u, '');
	return `${requireAppRuntime(app).sourceKeys.key(file)}${IMPORT_QUERY}${specifier}`;
}

/**
 * The browser file of an import that a plugin of the browser build exposed with `build.exposeImport`.
 *
 * @returns The answer at once from the record of the production build; a promise in the dev server, which has a URL
 * for every module.
 * @throws When `key` is none of {@link toBrowserImportKey}, or the production build exposed no such import. The
 * promise rejects when the dev server cannot resolve it.
 */
export function resolveBrowserImport(app: EcoPagesAppConfig, key: string): BrowserImport | Promise<BrowserImport> {
	const { sourceKeys, processedAssets, build } = requireAppRuntime(app);
	const at = key.indexOf(IMPORT_QUERY);
	if (at === -1) {
		throw new Error(
			`[ecopages] "${key}" names no import. Ecopages gives each import its id: do not pass one of your own.`,
		);
	}
	const importer = key.slice(0, at);
	const specifier = key.slice(at + IMPORT_QUERY.length);
	const hmr = build?.hmr;
	if (hmr?.isEnabled()) {
		return hmr.resolveModuleUrl(specifier, sourceKeys.resolve(importer)).then((url) => ({ url, imports: [] }));
	}
	const recorded = processedAssets.lookupBrowserImport(key);
	if (recorded) return recorded;
	throw new Error(
		`[ecopages] The browser build has no file for ${specifier}, which ${importer} imports. Only a module in the browser graph of a hydrated Page or island has one.`,
	);
}
