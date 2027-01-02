import type { EcoBuildPlugin } from '../build/contracts/build-types.ts';
import type { ServerRequirement } from '../build/server-requirements.ts';
import type { AppRuntime } from '../config/assembly/app-runtime.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import type { ApiHandler, EcoPageFile, EcoPagesElement } from '../types/contracts.ts';
import type {
	IntegrationRenderer,
	IntegrationRendererOptions,
} from '../route-renderer/orchestration/integration-renderer.ts';
import { LedgerAssetResolver, type AssetResolver } from '../assets/asset-processing-service/asset-resolver.ts';
import { requireBuildRuntime } from '../utils/app-runtime.ts';
import type {
	AssetDefinition,
	BundleProfile,
	ProcessedAsset,
} from '../assets/asset-processing-service/assets.types.ts';
import { deepMerge } from '../utils/deep-merge.ts';
import type { StaticExportContext, StaticExportRelease } from '../static-site-generator/static-export-context.ts';
import type { AppTypes, AppTypesContext } from './app-types.ts';
import { installConfiguredServerDom, type ServerDomInstaller } from './server-dom.ts';
import type { SsrScriptPreload } from '../route-renderer/orchestration/custom-element-scripts/custom-element-script-preloader.ts';

export type { ServerRequirement } from '../build/server-requirements.ts';
export type { ServerDomInstaller, ServerDomSurfaceKind } from './server-dom.ts';

export type {
	EcoBuildFilter,
	EcoBuildLoader,
	EcoBuildOnLoadArgs,
	EcoBuildOnLoadResult,
	EcoBuildOnResolveArgs,
	EcoBuildOnResolveResult,
	EcoBuildPlugin,
	EcoBuildPluginBuilder,
	EcoBuildResolvedId,
	EcoBuildTransformFilter,
} from '../build/contracts/build-types.ts';
export type { PageBrowserGraphContribution, PageBrowserGraphContributionContext } from '../types/contracts.ts';
export type { StaticExportContext, StaticExportRelease } from '../static-site-generator/static-export-context.ts';

export type {
	HtmlDocumentContribution,
	HtmlDocumentContributionContext,
} from '../route-renderer/orchestration/integration-renderer.ts';

/**
 * Type-erased integration plugin stored in app-level registries.
 *
 * Ecopages keeps one heterogeneous integration list, while each plugin and
 * renderer still owns its framework-specific render payload type internally.
 *
 * @remarks
 * The plugin contract currently constructs the Build-layer asset service; #556 tracks moving that
 * implementation behind the plugin contracts layer.
 */
export type AnyIntegrationPlugin = IntegrationPlugin<unknown>;

export const INTEGRATION_PLUGIN_ERRORS = {
	NOT_INITIALIZED_WITH_APP_CONFIG: 'Plugin not initialized with app config',
} as const;

export function mergeIntegrationOptions<TDefaults, TOverrides>(
	defaults: TDefaults,
	overrides: TOverrides,
): TDefaults & TOverrides {
	return deepMerge(defaults, overrides);
}

/** Builds an Integration's renderer from the options core gives every renderer. */
export type IntegrationRendererFactory<C = EcoPagesElement> = (base: IntegrationRendererBase) => IntegrationRenderer<C>;

/**
 * The half of an Integration that renders its Pages: what a production start needs, and all of it.
 *
 * @remarks
 * An Integration's `./serve` entry builds one with `createServeIntegration(options)`, and its build Integration
 * ({@link IntegrationPlugin}) composes the same object, so dev, build and start render through one code path. Its
 * module reaches no bundler, compiler or dev code. Global assets are data: a script names a bundle profile, never
 * plugin objects.
 */
export interface ServeIntegration<C = EcoPagesElement> {
	name: string;
	/** The file extensions whose Pages this Integration renders, such as `['.kita.tsx']`. */
	extensions: string[];
	renderer: IntegrationRendererFactory<C>;
	/**
	 * Server DOM installer this Integration contributes, if any.
	 *
	 * @remarks
	 * Core runs every configured `complete` installer, then every `repair`, before Integration `setup()` continues.
	 * Config order does not change the result.
	 */
	serverDom?: ServerDomInstaller;
	/**
	 * Which `ssr: true` Component scripts this Integration's custom-element preloader evaluates.
	 *
	 * @remarks
	 * Core assigns each `ssr: true` script to exactly one preloader: the preloading Integration that owns the
	 * declaring Component, else the first `'own-and-foreign'` Integration in config order. Omit it when the renderer
	 * builds no custom-element preloader.
	 */
	ssrScriptPreload?: SsrScriptPreload;
	/** Whether core may collapse this Integration's eligible Page assets into page-owned bundles. */
	bundlesPageDependencies: boolean;
	/**
	 * Whether this Integration's Pages can receive Params from `[param]` and `[...param]` filenames.
	 *
	 * @remarks
	 * With `false`, route discovery rejects those filenames instead of failing at render.
	 */
	acceptsParams: boolean;
	/** Global assets added to every Page this Integration takes part in. */
	integrationDependencies: AssetDefinition[];
	/**
	 * Returns the routes this Integration answers itself.
	 *
	 * @remarks
	 * Core calls it once, while it creates the server and before {@link setup}, so read what `setup` prepares inside
	 * the handler: core waits for `setup` before the route's middleware and handler run.
	 *
	 * Each route goes through the pipeline of the app's own, cross-site policy included, but only the middleware on the
	 * route itself runs. All of them come before Pages, `app.static()` views and endpoint files. A `path` has no Base
	 * Path, so browser code that requests it adds it.
	 *
	 * Start the path with a literal segment of your own, such as `/_orders/:id` or `/_orders/*`. Routes are compared
	 * from left to right and a literal comes before a param, so the app's `/:org/:project/:issue` does not answer in
	 * their place. An app route with the same method and pattern does, with a warning, and two Integrations with one
	 * are an error.
	 *
	 * Core limits the size of a body only where `schema.body` reads it. A handler that reads `request` itself sets its
	 * own limit.
	 *
	 * A route does not make the app need a server by itself; `IntegrationPlugin.listServerRequirements()` does.
	 */
	routes?(context: IntegrationRuntimeContext): ApiHandler[];
	/** Runs after core's own Integration setup, once per app runtime activation. */
	setup?(context: IntegrationRuntimeContext): Promise<void> | void;
	/** Releases what {@link setup} started, when the app stops or restarts. */
	teardown?(): Promise<void> | void;
	/**
	 * Restores a Page module the build half compiled and recorded (`IntegrationPlugin.serializeCompiledPageModule`), so
	 * a production start imports it without compiling.
	 */
	reviveCompiledPageModule?(contents: string, context: { rootDir: string; filePath: string }): EcoPageFile;
}

/**
 * Names the module that builds an Integration's serve half, and the options it is called with.
 *
 * @remarks
 * `module` is a package specifier whose `createServeIntegration(options)` returns the {@link ServeIntegration}.
 * `options` must be JSON-serializable, so a production start can build the same serve half without the build half.
 */
export interface ServeIntegrationDescriptor {
	module: string;
	options: unknown;
}

/**
 * What a build Integration is made of.
 *
 * @remarks
 * `serveIntegration` must be what `serve.module`'s `createServeIntegration(serve.options)` returns.
 */
export interface IntegrationPluginConfig<C = EcoPagesElement> {
	serve: ServeIntegrationDescriptor;
	serveIntegration: ServeIntegration<C>;
	/**
	 * JSX import source owned by this integration.
	 *
	 * @remarks
	 * Mixed-JSX flows read it so that host-owned browser bundles keep the JSX runtime of the files this Integration
	 * claims.
	 */
	jsxImportSource?: string;
}

export interface IntegrationRuntimeContext {
	appConfig: EcoPagesAppConfig;
	runtime: AppRuntime;
}

export type IntegrationRendererBase = IntegrationRendererOptions & {
	resolvedIntegrationDependencies: ProcessedAsset[];
};

/**
 * The build half of an Integration: what dev and build add to its {@link ServeIntegration}.
 *
 * @remarks
 * An Integration has two entries. Its `./serve` entry exports `createServeIntegration(options)`, and its main entry
 * exports this build Integration, which declares that module and its JSON options in {@link serve} and composes the
 * serve half it returns. Name, extensions, renderer and global assets all come from the serve half, so dev, build
 * and start render through one code path. This class adds the build side: build plugins, bundle profiles, HMR, dev
 * transform contributors and static export.
 *
 * Core owns lifecycle ordering. Integrations declare contributions through the hooks on this class, while config
 * finalization and app startup decide when those hooks run. For page-browser and document shaping, renderers use
 * `PageBrowserGraphContribution` / `PageBrowserGraphContributionContext` and `HtmlDocumentContribution` /
 * `HtmlDocumentContributionContext`.
 */
export abstract class IntegrationPlugin<C = EcoPagesElement> {
	readonly name: string;
	readonly extensions: string[];
	readonly jsxImportSource?: string;
	/** The module and JSON options that build this Integration's serve half. */
	readonly serve: ServeIntegrationDescriptor;
	/** The serve half this Integration composes. */
	readonly serveIntegration: ServeIntegration<C>;
	readonly acceptsParams: boolean;
	readonly bundlesPageDependencies: boolean;
	readonly serverDom?: ServerDomInstaller;
	readonly ssrScriptPreload?: SsrScriptPreload;

	protected integrationDependencies: AssetDefinition[];
	protected readonly resolvedIntegrationDependencies: ProcessedAsset[] = [];
	protected appConfig?: EcoPagesAppConfig;
	protected runtime?: AppRuntime;
	protected assetResolver?: AssetResolver;
	private rendererInstance?: IntegrationRenderer<C>;

	/**
	 * Declares the build plugins this Integration contributes.
	 *
	 * @remarks
	 * Core reads it once, during config finalization, and it is the only plugin method finalization calls. It must
	 * not do I/O or start work: state a plugin needs belongs in {@link setup} or is created lazily by the plugin's
	 * own callbacks. Plugins declare their environments; omitted environments apply to both server and browser
	 * builds, and browser-only hooks use `['browser']`.
	 *
	 * @param app - The app config being finalized.
	 */
	plugins(_app: EcoPagesAppConfig): EcoBuildPlugin[] {
		return [];
	}

	/**
	 * Declares the types this Integration gives the app, such as those of the modules its loaders compile.
	 *
	 * @remarks
	 * Core writes the result into the app's types entry, before {@link setup} runs.
	 */
	appTypes(_context: AppTypesContext): AppTypes {
		return {};
	}

	/**
	 * The file endings this Integration compiles as content documents, such as `.mdx`.
	 *
	 * @remarks
	 * Content collections read exactly the files these name, so an app declares them once, on the Integration.
	 */
	contentExtensions(): readonly string[] {
		return [];
	}

	/**
	 * Source files this Integration needs in the production server graph besides its routes.
	 *
	 * @remarks
	 * Core includes them in the unified graph after {@link setup}, so a production start imports the emitted modules.
	 * Development never reads this list.
	 */
	listProductionServerModuleEntries(): string[] {
		return [];
	}

	/**
	 * Runs once in a production build, when the app's browser scripts are written and before any Page renders.
	 *
	 * @remarks
	 * Core waits for it, and an error fails the build.
	 *
	 * @param _outputs - The path of each file the browser build wrote.
	 */
	browserBuilt(_outputs: readonly string[]): Promise<void> | void {}

	/**
	 * Lists what the app declares that only a route of this Integration can answer, so the app needs a server.
	 *
	 * @remarks
	 * A production build asks once, after {@link browserBuilt} and the static export, so the answer can go by what the
	 * browser scripts call. While the list is empty, an app of static Pages stays static, whatever
	 * {@link ServeIntegration.routes} returns. With `build.output: 'static'`, the build fails and prints each entry with
	 * the name of the Integration.
	 */
	listServerRequirements(_app: EcoPagesAppConfig): ServerRequirement[] {
		return [];
	}

	/**
	 * Returns the build plugins of a bundle profile that this Integration's scripts name in `bundleOptions.profile`.
	 *
	 * @remarks
	 * The build calls it when it bundles a script that names the profile; serving never does, so the plugins and what
	 * they import stay out of a sealed start. Every call for one profile must give plugins with the same output. The
	 * default knows no profile.
	 *
	 * @throws When the Integration has no such profile.
	 */
	bundleProfiles(profile: BundleProfile): EcoBuildPlugin[] {
		throw new Error(`[ecopages] Integration "${this.name}" has no bundle profile "${profile.id}".`);
	}

	/**
	 * Composes the serve half with the build half.
	 *
	 * @remarks
	 * Constructors are expected to stay side-effect free. Build plugins belong in
	 * `plugins(app)` and runtime setup belongs in `setup()`.
	 */
	constructor(config: IntegrationPluginConfig<C>) {
		const { serveIntegration } = config;
		this.serve = config.serve;
		this.serveIntegration = serveIntegration;
		this.name = serveIntegration.name;
		this.extensions = serveIntegration.extensions;
		this.acceptsParams = serveIntegration.acceptsParams;
		this.bundlesPageDependencies = serveIntegration.bundlesPageDependencies;
		this.serverDom = serveIntegration.serverDom;
		this.ssrScriptPreload = serveIntegration.ssrScriptPreload;
		this.integrationDependencies = serveIntegration.integrationDependencies;
		this.jsxImportSource = config.jsxImportSource;
	}

	/**
	 * Compiles one of this Integration's Page files, or its `html.*` template, in-process instead
	 * of letting core bundle it.
	 *
	 * @remarks
	 * For Integrations whose files are not JavaScript modules, such as core's HTML Pages. Core
	 * calls it for every file of the Integration that it loads as a module, and never bundles
	 * those files itself.
	 *
	 * Production emit records the compiled module through {@link serializeCompiledPageModule}.
	 * Development caches the result by the file's content hash, so editing another file it
	 * reads does not invalidate it.
	 */
	compilePageModule?(filePath: string, appConfig: EcoPagesAppConfig): EcoPageFile | Promise<EcoPageFile>;

	/**
	 * The query the build loads the imports of `file` under. `query` is the one `file` itself is loaded under: return it
	 * to change nothing, another to give the imports a variant this Integration builds, or an empty string to leave one.
	 *
	 * @remarks
	 * A Page names the Components its plain modules import, to collect their Dependencies. Those must be the ones that
	 * render, and a variant is a module of its own.
	 */
	importQuery(_file: string, _source: string, query: string): string {
		return query;
	}

	/**
	 * Records a {@link compilePageModule} result so production can import it without compiling: the serve half
	 * restores it ({@link ServeIntegration.reviveCompiledPageModule}).
	 */
	serializeCompiledPageModule?(
		module: EcoPageFile,
		context: { rootDir: string; filePath: string },
	): { contents: string };

	/**
	 * Returns this Integration's processed global assets.
	 *
	 * @remarks
	 * The list is one array for the plugin's lifetime. {@link refreshResolvedIntegrationDependencies} updates it in
	 * place, so a renderer that holds it, across a teardown and a later setup too, sees each new resolution. Each
	 * `setup()` empties it; it stays empty until the Integration's activation, or the browser build of a
	 * `'browser-build'` runtime, resolves it. A subclass updates it in place or calls
	 * {@link refreshResolvedIntegrationDependencies}; it never replaces it.
	 */
	getResolvedIntegrationDependencies(): ProcessedAsset[] {
		return this.resolvedIntegrationDependencies;
	}

	/** Returns the global assets this Integration adds to every Page it takes part in, before processing. */
	getIntegrationDependencies(): readonly AssetDefinition[] {
		return this.integrationDependencies;
	}

	/**
	 * Processes the global assets and replaces the resolved list in place.
	 *
	 * @remarks
	 * `setup()` does not call it. Core's activation calls it right after a successful `setup()` when the runtime's
	 * `globalScriptResolution` is `'activation'`: in dev and in `ecopages start` (whose ledger is restored before any
	 * activation). A production build and the Lit static-render worker run a `'browser-build'` runtime: the build
	 * calls it after the app-wide browser build (or when it plans no route), the worker after restoring the asset
	 * ledger. A global script then resolves to that build's output instead of being bundled on its own. Does nothing
	 * before `setup()`.
	 */
	async refreshResolvedIntegrationDependencies(): Promise<void> {
		if (!this.assetResolver) return;
		const resolved = await this.assetResolver.processDependencies(this.integrationDependencies, this);
		this.resolvedIntegrationDependencies.splice(0, this.resolvedIntegrationDependencies.length, ...resolved);
	}

	/**
	 * Creates the common renderer options from runtime setup state.
	 *
	 * @remarks
	 * `getRenderer()` caches one renderer for this Integration. The renderer and
	 * this Integration share its asset resolver (see {@link setup}).
	 */
	private createRendererBase(): IntegrationRendererBase {
		if (!this.appConfig || !this.assetResolver) {
			throw new Error(INTEGRATION_PLUGIN_ERRORS.NOT_INITIALIZED_WITH_APP_CONFIG);
		}

		return {
			appConfig: this.appConfig,
			assetResolver: this.assetResolver,
			assetProcessingIntegration: this,
			resolvedIntegrationDependencies: this.resolvedIntegrationDependencies,
		};
	}

	/**
	 * Creates the serve half's renderer with the common options from runtime setup.
	 *
	 * @remarks
	 * Core calls this once per Integration runtime.
	 */
	createRenderer(base: IntegrationRendererBase): IntegrationRenderer<C> {
		const renderer = this.serveIntegration.renderer(base);
		renderer.name ||= this.name;
		return renderer;
	}

	/**
	 * Returns the renderer shared by this Integration's application runtime.
	 *
	 * @remarks
	 * Creating the renderer checks that {@link ssrScriptPreload} and the renderer's custom-element preloader agree.
	 * A renderer that builds a preloader without the declaration throws as it builds it. A declaration whose renderer
	 * builds none throws here, since core would assign the renderer scripts it never evaluates.
	 */
	getRenderer(): IntegrationRenderer<C> {
		if (!this.rendererInstance) {
			const renderer = this.createRenderer(this.createRendererBase());
			if (this.ssrScriptPreload && !renderer.buildsSsrScriptPreloader) {
				throw new Error(
					`[ecopages] Integration "${this.name}" declares ssrScriptPreload but its renderer builds no custom-element preloader, so the scripts assigned to it would never be evaluated. Build one with createSsrScriptPreloader() or drop the declaration.`,
				);
			}
			this.rendererInstance = renderer;
		}
		this.rendererInstance.name ||= this.name;
		return this.rendererInstance;
	}

	/** Shapes one dependency batch before core asset processing runs. */
	prepareAssetDependencies?(dependencies: AssetDefinition[]): AssetDefinition[];

	/**
	 * Runs integration-specific setup before static page generation begins and returns how to undo it.
	 *
	 * @remarks
	 * Integrations that need build-scoped SSR preload or worker sessions start them here rather than per-page
	 * inside the renderer. The returned function releases whatever this call started. Core awaits every release
	 * after the export, in reverse order, whether it succeeded or failed, so the process does not depend on
	 * `process.exit()` to stop a worker. A release that throws is logged and does not fail the export.
	 */
	staticExport?(context: StaticExportContext): Promise<StaticExportRelease | void>;

	/**
	 * Performs runtime integration setup, after config finalization has sealed the build manifest.
	 *
	 * @remarks
	 * Global scripts are not resolved yet: {@link getResolvedIntegrationDependencies} reads them only after
	 * {@link refreshResolvedIntegrationDependencies} runs. It empties the resolved list in place, so a setup after a
	 * teardown does not show the previous lifecycle's assets before the next resolution.
	 *
	 * The Integration's asset resolver answers from the asset ledger once `ecopages start` sealed it, and loads no
	 * Processor or bundler. Otherwise the build runtime supplies an `AssetProcessingService`, which runs the
	 * Processors; an unsealed app with no build runtime fails here (`requireBuildRuntime`).
	 */
	async setup(context: IntegrationRuntimeContext): Promise<void> {
		this.resolvedIntegrationDependencies.splice(0);
		await installConfiguredServerDom(context.appConfig.integrations);
		this.appConfig = context.appConfig;
		this.runtime = context.runtime;
		this.rendererInstance = undefined;
		this.assetResolver = context.runtime.processedAssets.isSealed
			? new LedgerAssetResolver(context.appConfig)
			: requireBuildRuntime(context.appConfig).createAssetProcessingService();
		await this.serveIntegration.setup?.(context);
	}

	/**
	 * Registers Integration-owned development behavior against the app runtime.
	 *
	 * @remarks
	 * Renderers and asset processing read the HMR manager from `runtime.build?.hmr`, so the base hook does nothing.
	 */
	hmr(_context: IntegrationRuntimeContext): void {}

	/**
	 * Releases runtime resources owned by the integration.
	 *
	 * @remarks
	 * Core calls this after static-export releases and when the app stops or restarts,
	 * after in-flight `setup()` calls finish. On stop or restart it also waits for
	 * active prewarm renders and page-cache regenerations. It then clears activation
	 * state so the next runtime activation runs `setup()` again.
	 * Most integrations do not need custom teardown. Override this only for
	 * explicit cleanup such as watchers, compiler handles, or runtime registries
	 * that outlive individual requests. The base releases the serve half's {@link ServeIntegration.teardown}.
	 */
	async teardown(): Promise<void> {
		await this.serveIntegration.teardown?.();
	}
}
