import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { requireAppRuntime } from '../utils/app-runtime.ts';

/** One build of every HTML Page module script, or the URLs a build recorded, by source key. */
export type ModuleScriptBuild = {
	fingerprint: string;
	files: string[];
	urls: Promise<ReadonlyMap<string, string>>;
};

export type StylesheetImport = { importer: string; stylesheet: string };

export type ModuleScriptScan = { files: string[]; stylesheetImport?: StylesheetImport; fingerprint: string };

/**
 * Per-app HTML Page module-script build and scan state owned by {@link AppRuntime}.
 */
export type HtmlPageModuleScriptState = {
	build: ModuleScriptBuild | null;
	scans: Map<string, ModuleScriptScan>;
	/**
	 * The HTML files this runtime compiled, among them the views outside the pages directory.
	 *
	 * @remarks
	 * Append-only: a view whose import was removed stays in the module script build until the process ends. The dev
	 * server graph cannot replace it, since `.html` views compile outside that graph, and it keeps the views of
	 * `app.ts`'s graph as it was at start, not those a later Endpoint build imports. A deleted file is left out.
	 */
	compiledFiles: Set<string>;
};

export function createHtmlPageModuleScriptState(): HtmlPageModuleScriptState {
	return {
		build: null,
		scans: new Map(),
		compiledFiles: new Set(),
	};
}

export function installPrebuiltUrls(
	appConfig: EcoPagesAppConfig,
	inputs: Pick<ModuleScriptBuild, 'fingerprint' | 'files'>,
	urlsByKey: ReadonlyMap<string, string>,
): void {
	requireAppRuntime(appConfig).htmlPageModuleScripts.build = {
		...inputs,
		urls: Promise.resolve(new Map(urlsByKey)),
	};
}

/**
 * Reuses the URLs a build recorded by source key.
 *
 * @remarks
 * A built HTML Page names each of its module scripts by key, so `ecopages start` reads no HTML file and no script.
 */
export function restorePrebuiltHtmlPageModuleScriptUrls(
	appConfig: EcoPagesAppConfig,
	urlsByKey: ReadonlyMap<string, string>,
): void {
	installPrebuiltUrls(appConfig, { fingerprint: '', files: [] }, urlsByKey);
}

/** Returns the URLs installed by the app-wide browser build, if it has run. */
export async function getPrebuiltHtmlPageModuleScriptUrls(
	appConfig: EcoPagesAppConfig,
): Promise<ReadonlyMap<string, string>> {
	const build = requireAppRuntime(appConfig).htmlPageModuleScripts.build;
	return build ? await build.urls : new Map();
}
