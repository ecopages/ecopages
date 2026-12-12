import { AssetProcessingService } from '../../assets/asset-processing-service/asset-processing.service.ts';
import { ProcessedStylesheetCache } from '../../assets/asset-processing-service/processors/stylesheet/processed-stylesheet-cache.ts';
import { SessionPageBrowserGraphCache } from '../../route-renderer/orchestration/page-browser-graph/page-browser-graph-session.ts';
import { StaticComponentRenders } from '../../route-renderer/orchestration/static-component-renders.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import { sealAppBuildManifest } from '../../build/app-build-manifest-runtime.ts';
import { createBuildAdapter, type BuildAdapter } from '../../build/build-adapter.ts';
import { BuildInputDependencyIndex, seedProcessorWatchPaths } from '../../build/cache/build-input-dependency-index.ts';
import { createAppBuildManifest, type AppBuildManifest } from '../../build/contracts/build-manifest.ts';
import { BuildQueue } from '../../build/runtime/build-queue.ts';
import { createHtmlPageBuild, type HtmlPageBuild } from '../../html-pages/html-page-build.ts';
import { resolveScriptPackageSpecifier } from '../../build/resolve-script-package-specifier.ts';
import { assertClassicInlineScript } from '../../route-renderer/page-loading/inline-script-check.ts';
import type { EcoPagesAppConfig } from '../internal-types.ts';
import type { DevelopmentInvalidationService } from '../../dev/invalidation/development-invalidation.service.ts';
import type { DevelopmentStylesheetService } from '../../dev/stylesheets/development-stylesheet.service.ts';
import type { IHmrManager } from '../../types/contracts.ts';

/**
 * The build and dev state of an app, kept apart from its serve state so an app can serve without it.
 *
 * @remarks
 * `ecopages build` and `ecopages dev` attach it to the app runtime ({@link attachBuildRuntime}); build code reads it
 * with `requireBuildRuntime`. `hmr` stays `null` until a watch-mode dev session creates an HMR manager, and resets to
 * `null` when dev resources are disposed. `developmentInvalidation` stays `null` until development services need it,
 * then the watcher and HMR manager share that instance. `developmentStylesheets` stays `null` until the watcher or
 * the dev transform server needs it.
 */
export interface BuildRuntime {
	buildAdapter: BuildAdapter;
	buildManifest: AppBuildManifest;
	/** Kept for the runtime's lifetime, so identical builds share one in-flight result from config setup onwards. */
	buildQueue: BuildQueue;
	buildInputIndex: BuildInputDependencyIndex;
	/** The stylesheets the app's Processor produced, shared by every path that processes one. */
	processedStylesheets: ProcessedStylesheetCache;
	developmentInvalidation: DevelopmentInvalidationService | null;
	developmentStylesheets: DevelopmentStylesheetService | null;
	hmr: IHmrManager | null;
	/** The Integrations each route rendered a Component of as static HTML, outside an Island Host, in development. */
	staticComponentRenders: StaticComponentRenders;
	/**
	 * Creates an asset-processing service with the default Processors, the asset resolver of each Integration's
	 * `setup()` outside a sealed start.
	 *
	 * @remarks
	 * It lives here so only build and dev code loads the Processors and the bundler.
	 */
	createAssetProcessingService(): AssetProcessingService;
	/** The HTML Page compile, module-script build and checks, which parse or bundle source. */
	htmlPages: HtmlPageBuild;
	/**
	 * Rejects an authored inline script (`dependencies.scripts` with `content`) that is not a classic script, naming
	 * `componentFile`.
	 *
	 * @remarks
	 * It parses the script, so route preparation in the build and dev runs it on each declaration it collects; a
	 * sealed start, which has no build runtime, writes the script as the build checked it.
	 */
	checkInlineScript(componentFile: string, content: string): void;
	/**
	 * Each path, relative to the server graph, that named the source config only by its real path, as a second link
	 * to it does, which the deploy manifest records so a start accepts it as written (`namesGraphConfig`).
	 */
	acceptedConfigSpellings: Set<string>;
}

/**
 * Creates the {@link BuildRuntime} of a finalized config, seals its build manifest and attaches it to the app runtime.
 *
 * @remarks
 * A second call returns the attached one. It binds the app runtime's Page browser graph session to the build-input
 * index, so the development invalidation that reads the index evicts the graphs the session records. The manifest reads each loader's, Processor's and Integration's
 * `plugins(app)` once, so the Processors must be on the config first.
 *
 * @throws When a build plugin registration is invalid; nothing is attached then.
 */
export function attachBuildRuntime(appConfig: EcoPagesAppConfig): BuildRuntime {
	const runtime = requireAppRuntime(appConfig);
	if (runtime.build) {
		return runtime.build;
	}

	const buildAdapter = createBuildAdapter();
	const buildInputIndex = new BuildInputDependencyIndex();
	seedProcessorWatchPaths(appConfig, buildInputIndex);
	const build: BuildRuntime = {
		buildAdapter,
		buildManifest: createAppBuildManifest([]),
		buildQueue: new BuildQueue(buildAdapter),
		buildInputIndex,
		processedStylesheets: new ProcessedStylesheetCache(),
		developmentInvalidation: null,
		developmentStylesheets: null,
		hmr: null,
		staticComponentRenders: new StaticComponentRenders(),
		createAssetProcessingService: () => AssetProcessingService.createWithDefaultProcessors(appConfig),
		htmlPages: createHtmlPageBuild(appConfig),
		checkInlineScript: assertClassicInlineScript,
		acceptedConfigSpellings: new Set(),
	};
	runtime.build = build;
	runtime.sourceKeys.useSpecifierResolver(resolveScriptPackageSpecifier);
	runtime.pageBrowserGraphSession = new SessionPageBrowserGraphCache(buildInputIndex);
	try {
		build.buildManifest = sealAppBuildManifest(appConfig);
	} catch (error) {
		runtime.build = null;
		throw error;
	}
	return build;
}
