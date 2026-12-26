import { requireAppRuntime, requireBuildRuntime } from '../../utils/app-runtime.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import type { EcoBuildPlugin } from '../contracts/build-types.ts';
import type { BuildEnvironment, BuildOptions, BuildStylesheets } from '../contracts/build-contracts.ts';
import { appliesToBuildEnvironment } from '../contracts/build-manifest.ts';
import { createAliasResolverPlugin } from '../../plugins/alias-resolver-plugin.ts';
import { resolveBuildEnvironmentOptions } from './build-environment-options.ts';
import { getJsxOwnershipPlugins } from '../browser/jsx-ownership-plugins.ts';
import {
	createEcoComponentMetaPlugin,
	type EcoComponentDirPluginOptions,
} from '../../plugins/eco-component-meta-plugin.ts';
import { getStylesheetKinds } from '../../plugins/stylesheet-kinds.ts';
import { resolveAppAssets } from '../../plugins/app-assets.ts';
import { isProductionRuntime } from '../../environment.ts';
import { appLogger } from '../../global/app-logger.ts';
import { createPreserveImportMetaPlugin } from '../preserve-import-meta-transform.ts';
import { keepsLastGoodOutput, reportAssetFailure } from '../../assets/asset-processing-service/last-good-output.ts';
import { emptyStylesheetModule } from '../../assets/asset-processing-service/processors/stylesheet/stylesheet-failure.ts';
import { compileStylesheetModule } from '../../assets/asset-processing-service/processors/stylesheet/stylesheet-module.ts';

/**
 * App-owned plugins of one environment, in the order their hooks run.
 *
 * @remarks
 * Rolldown asks plugins in this order and the first one that returns a result for a resolve or load wins, so
 * position is priority: the plugins with `runsFirst`, the alias resolver, then the sealed manifest's plugins for the environment (for the browser,
 * the plugins that also apply to the server, then the browser-only ones), then the JSX ownership plugins.
 * {@link resolveBuildPluginOrder} puts caller plugins before them and core's own transforms after. The unified pages
 * graph keys its cache by their names.
 */
export function resolveAppBuildPlugins(appConfig: EcoPagesAppConfig, environment: BuildEnvironment): EcoBuildPlugin[] {
	const projectDir = appConfig.absolutePaths?.projectDir;
	const contributed = requireBuildRuntime(appConfig).buildManifest[environment];
	return [
		...contributed.filter(({ runsFirst }) => runsFirst),
		...(projectDir ? [createAliasResolverPlugin(projectDir)] : []),
		...contributed.filter(({ runsFirst }) => !runsFirst),
		...getJsxOwnershipPlugins(appConfig),
	];
}

/**
 * Merges caller plugins with app-owned manifest plugins.
 *
 * @remarks
 * App-manifest plugins cannot be silently replaced by same-name caller plugins.
 * Unique caller plugins are prepended so first-wins Rolldown hooks still run
 * before general app loaders. Use `excludeAppBuildPlugins` on browser requests
 * to omit app-owned plugins.
 */
export function mergeCallerBuildPlugins(
	appPlugins: EcoBuildPlugin[],
	callerPlugins?: EcoBuildPlugin[],
	environment?: BuildEnvironment,
): EcoBuildPlugin[] {
	if (!callerPlugins || callerPlugins.length === 0) {
		return appPlugins;
	}

	const appByName = new Map(appPlugins.map((plugin) => [plugin.name, plugin]));
	const uniqueCallerPlugins = callerPlugins.filter(
		(plugin) => (!environment || appliesToBuildEnvironment(plugin, environment)) && !appByName.has(plugin.name),
	);
	return [...uniqueCallerPlugins, ...appPlugins];
}

/**
 * The complete plugin list of one build request, in the order its hooks run.
 *
 * @remarks
 * Rolldown asks plugins in list order and the first result of a resolve or load hook wins, so this is the one place
 * that decides priority:
 *
 * 1. Caller plugins that apply to the environment and do not share a name with an app plugin, so a caller's
 *    alias rewrite runs before the general app loaders. A caller plugin cannot replace an app plugin of
 *    the same name.
 * 2. {@link resolveAppBuildPlugins}, less the names in `excludeAppBuildPlugins`. Use it to omit app plugins that a
 *    request replaces; an environment cannot express that.
 * 3. Core's own `transform` plugins: the component identity attribution, then the ones the request passes in
 *    `coreTransforms`. No contributed plugin runs after them, and one with their name throws instead of running
 *    next to a twin.
 */
export function resolveBuildPluginOrder(
	appConfig: EcoPagesAppConfig,
	environment: BuildEnvironment,
	options: {
		callerPlugins?: EcoBuildPlugin[];
		excludeAppBuildPlugins?: readonly string[];
		coreTransforms?: readonly EcoBuildPlugin[];
		readSource?: EcoComponentDirPluginOptions['readSource'];
	},
): EcoBuildPlugin[] {
	const excluded = new Set(options.excludeAppBuildPlugins);
	const appPlugins = resolveAppBuildPlugins(appConfig, environment).filter((plugin) => !excluded.has(plugin.name));
	const plugins = mergeCallerBuildPlugins(appPlugins, options.callerPlugins, environment);
	const coreTransforms = [
		createEcoComponentMetaPlugin({ config: appConfig, environment, readSource: options.readSource }),
		...(options.coreTransforms ?? []),
	];

	const names = new Set(plugins.map((plugin) => plugin.name));
	for (const transform of coreTransforms) {
		if (names.has(transform.name)) {
			throw new Error(`Core transform "${transform.name}" has the name of a build plugin of the same request.`);
		}
	}
	return [...plugins, ...coreTransforms];
}

/** Messages of undeliverable stylesheet imports already warned about, by app. */
const warnedUndeliverableStylesheets = new WeakMap<EcoPagesAppConfig, Set<string>>();

/** Warns about a stylesheet import that no Page delivers, once per import for the app. */
export function warnUndeliverableStylesheet(appConfig: EcoPagesAppConfig, error: Error): void {
	let warned = warnedUndeliverableStylesheets.get(appConfig);
	if (!warned) warnedUndeliverableStylesheets.set(appConfig, (warned = new Set()));
	if (warned.has(error.message)) return;
	warned.add(error.message);
	appLogger.warn(error.message);
}

/**
 * The app's stylesheets, which every build request compiles with {@link compileStylesheetModule}.
 *
 * @remarks
 * In `ecopages dev` (see {@link keepsLastGoodOutput}), a stylesheet that fails compiles to its last good module,
 * so a Page that imports it still renders while the error shows.
 *
 * Outside production, a stylesheet import no Page delivers warns once instead of failing the build, so `ecopages dev`
 * keeps running; `ecopages build` fails on it.
 *
 * @param report - Takes the imports no Page delivers: outside production in place of that warning, and in production in
 * place of the failure.
 */
function resolveBuildStylesheets(
	appConfig: EcoPagesAppConfig,
	report?: BuildStylesheets['reportUndeliverable'],
): BuildStylesheets {
	const kinds = getStylesheetKinds(appConfig);
	return {
		extensions: kinds.extensions,
		isCssModule: kinds.isCssModule,
		compileModule: async (file) => {
			try {
				return await compileStylesheetModule(appConfig, file);
			} catch (error) {
				if (!keepsLastGoodOutput(appConfig)) throw error;
				reportAssetFailure(appConfig, 'stylesheet', file, error);
				return (
					requireBuildRuntime(appConfig).developmentStylesheets?.lastGoodModule(file) ?? {
						code: emptyStylesheetModule(kinds.isCssModule(file)),
						dependencies: [],
					}
				);
			}
		},
		reportUndeliverable:
			report ?? (isProductionRuntime() ? undefined : (error) => warnUndeliverableStylesheet(appConfig, error)),
	};
}

export type ServerBuildRequestInput = Partial<BuildOptions> & {
	entrypoints: BuildOptions['entrypoints'];
};

export type BrowserBuildRequestInput = Partial<BuildOptions> & {
	entrypoints: BuildOptions['entrypoints'];
	excludeAppBuildPlugins?: string[];
	/** How the component identity attribution reads the modules its discovery indexes; defaults to the disk. */
	readSource?: EcoComponentDirPluginOptions['readSource'];
	/** Takes the stylesheet imports no Page delivers; without it, each fails the build, or warns outside production. */
	reportUndeliverableStylesheet?: BuildStylesheets['reportUndeliverable'];
};

/**
 * Assembles a complete server-oriented {@link BuildOptions} before scheduling.
 *
 * @remarks
 * Environment defaults come from {@link resolveBuildEnvironmentOptions}; the
 * server entry adds `reportPackagesOutsideRoot` itself. Plugins follow {@link resolveBuildPluginOrder}, so server module loading shares browser
 * attribution. Every server request
 * also gets {@link createPreserveImportMetaPlugin} for `runtimeOutdir` (or
 * `outdir`) in development, so modules of the dev server graph in `.eco/server-graph/`
 * keep reading files next to their sources. Production emit leaves app code's
 * `import.meta` on its emitted file in `dist/server/`, where `serverFiles` are
 * copied.
 */
export function createServerBuildRequest(appConfig: EcoPagesAppConfig, input: ServerBuildRequestInput): BuildOptions {
	const importMetaDir = input.runtimeOutdir ?? input.outdir;
	const plugins = resolveBuildPluginOrder(appConfig, 'server', {
		callerPlugins: input.plugins,
		coreTransforms:
			!importMetaDir || isProductionRuntime()
				? []
				: [createPreserveImportMetaPlugin(importMetaDir, appConfig.rootDir)],
	});
	const { plugins: _callerPlugins, ...overrides } = input;

	return {
		...resolveBuildEnvironmentOptions('server', appConfig),
		...overrides,
		environment: 'server',
		entrypoints: input.entrypoints,
		stylesheets: resolveBuildStylesheets(
			appConfig,
			isProductionRuntime()
				? (error, stylesheet) =>
						requireAppRuntime(appConfig).undeliverableStylesheets.set(error.message, { error, stylesheet })
				: undefined,
		),
		assets: resolveAppAssets(appConfig),
		...(plugins.length > 0 ? { plugins } : {}),
	};
}

/**
 * Assembles a complete browser-oriented {@link BuildOptions} before scheduling.
 *
 * @remarks
 * Applies browser environment defaults independently of the executor slot
 * chosen by {@link BrowserBundleService}.
 *
 * Plugins follow {@link resolveBuildPluginOrder}; `excludeAppBuildPlugins` omits app-owned names.
 */
export function createBrowserBuildRequest(appConfig: EcoPagesAppConfig, input: BrowserBuildRequestInput): BuildOptions {
	const {
		excludeAppBuildPlugins,
		plugins: callerPlugins,
		define: callerDefines,
		readSource,
		reportUndeliverableStylesheet,
		...overrides
	} = input;
	const plugins = resolveBuildPluginOrder(appConfig, 'browser', {
		callerPlugins,
		excludeAppBuildPlugins,
		readSource,
	});

	const environmentOptions = resolveBuildEnvironmentOptions('browser', appConfig);

	return {
		...environmentOptions,
		...overrides,
		define: { ...environmentOptions.define, ...callerDefines },
		environment: 'browser',
		entrypoints: input.entrypoints,
		stylesheets: resolveBuildStylesheets(appConfig, reportUndeliverableStylesheet),
		assets: resolveAppAssets(appConfig),
		plugins,
	};
}
