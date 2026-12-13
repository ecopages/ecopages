import { path } from '@ecopages/file-system/path';
import { joinBasePath } from '../utils/base-path.ts';
import { appLogger } from '../global/app-logger.ts';
import { requireAppRuntime } from '../utils/app-runtime.ts';
import { resolveBuildParallelism } from '../build/build-parallelism.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import type {
	StaticEcoPageComponent,
	EcoPageFile,
	EcopagesRouteInfo,
	PageMetadataProps,
	SitemapConfig,
	StaticRoute,
	ErrorPageLoaders,
} from '../types/contracts.ts';
import type {
	ExplicitViewRenderer,
	ExplicitViewRendererResolver,
	PageRendererResolver,
	StaticGenerationRendererResolver,
} from '../route-renderer/route-renderer.ts';
import type { PathExpansion, StaticGenerationRoute, TemplateRoute } from '../router/server/route-registry.ts';
import { fileSystem } from '@ecopages/file-system';
import { CLIENT_OUTPUT_DIR } from '../utils/resolve-entry-file.ts';
import {
	assertViewRendersWithoutRequest,
	prepareExplicitStaticRender,
	resolveExplicitViewRenderer,
} from '../route-renderer/explicit-view-render-preparation.ts';
import type { StaticExportContext, StaticExportRelease } from './static-export-context.ts';
import { releaseStaticExports, startStaticExports } from './static-export-lifecycle.ts';
import {
	requireBrowserBuildGlobalScriptResolution,
	resolveIntegrationDependencies,
	setupAppRuntimeIntegrations,
	teardownAppRuntimeIntegrations,
} from '../build/app-build-manifest-runtime.ts';
import { emitProductionServerModules, shouldBuildPagesUnifiedGraph } from '../build/cache/pages-unified-graph-build.ts';
import { getServerGraphViewPaths } from '../build/server/server-modules-manifest.ts';
import {
	clearProductionPageBrowserGraphSession,
	getPlannedRouteKey,
	prebuildProductionPageBrowserGraphs,
	shouldPrebuildProductionPageBrowserGraphs,
} from './production-page-browser-graph-prebuild.ts';
import { renderSitemap } from './sitemap.ts';
import { resolveSitemapFile } from '../utils/sitemap-file.ts';
import type { PlannedRouteInstance } from '../route-renderer/orchestration/integration-renderer.ts';
import type { PlannedRoutePreparation } from '../route-renderer/orchestration/route-pipeline/route-render-orchestrator.ts';
import { resolveSitemapLocations } from './sitemap-routes.ts';
import { toEcopagesRouteInfo } from '../utils/ecopages-route-info.ts';
import {
	buildSegmentPath,
	compileSegmentPattern,
	hasLiteralRouteExtension,
} from '../router/server/segment-path-matcher.ts';
import { formatPagePath } from '../utils/page-format.ts';
import { ErrorPageRenderer } from '../route-renderer/error-pages/error-page-renderer.ts';
import { isDynamicPage } from '../eco/page-data-hooks.ts';
import {
	SemanticErrorPageExporter,
	SEMANTIC_ERROR_PAGE_PATHNAMES,
} from '../route-renderer/error-pages/semantic-error-page-exporter.ts';

type StaticGenerationRouteSource = {
	listStaticGenerationRoutes(input: { runtimeOrigin: string }): Promise<readonly StaticGenerationRoute[]>;
	listDynamicPagePathExpansions?(input: { runtimeOrigin: string }): Promise<readonly PathExpansion[]>;
	templateRoutes?: readonly TemplateRoute[];
};

type StaticPageRouteRendererFactory = PageRendererResolver;

/**
 * The production plan of one build, as static export consumes it.
 *
 * @remarks
 * `preparations` holds each planned Page's preparation until its HTML is rendered. `failed` holds the planning error
 * of each route static export would render, which reports it under the route's URL instead of running its data
 * hooks again.
 */
type StaticExportRoutePlans = {
	preparations: Map<string, PlannedRoutePreparation>;
	failed: Map<string, unknown>;
};

type ExplicitStaticRouteRendererFactory = ExplicitViewRendererResolver;

type StaticGenerationRendererFactory = StaticGenerationRendererResolver;

/**
 * @remarks
 * Static generation stores pages with route-specific props before the renderer prepares each route. The props type is
 * intentionally erased here; rendering remains responsible for interpreting that page's props.
 */
type StaticGenerationPage = StaticEcoPageComponent<any>;

type ExplicitStaticRouteEntry = {
	pathname: string;
	params: Record<string, string | string[]>;
};

type PreparedExplicitStaticRoute = {
	routePath: string;
	routeFile?: string;
	view: StaticGenerationPage;
	renderer: ExplicitViewRenderer;
	routeEntries: ExplicitStaticRouteEntry[];
};

function createStaticGenerationPageError(route: string, error: unknown, label = 'static page'): Error {
	const cause = error instanceof Error ? error : new Error(String(error));
	appLogger.error(`Error generating ${label} for ${route}:`, cause);
	return new Error(`Failed to generate ${label} for ${route}`, { cause });
}

function describePlannedRoute(appConfig: EcoPagesAppConfig, routeInstance: PlannedRouteInstance): string {
	const relativeFile = path.relative(appConfig.rootDir, routeInstance.routeFile);
	const routeFile = relativeFile && !relativeFile.startsWith('..') ? relativeFile : routeInstance.routeFile;
	const params =
		routeInstance.params && Object.keys(routeInstance.params).length > 0 ? routeInstance.params : undefined;
	return params ? `${routeFile} ${JSON.stringify(params)}` : routeFile;
}

function throwStaticGenerationPageFailures(pageFailures: Error[], keepGoing: boolean): void {
	if (!keepGoing && pageFailures.length > 0) {
		throw new AggregateError(pageFailures, `Failed to generate ${pageFailures.length} static page(s)`);
	}
}

function clearProductionAssetLedgerOnFailure(appConfig: EcoPagesAppConfig, generationFailed: boolean): void {
	if (generationFailed && shouldPrebuildProductionPageBrowserGraphs()) {
		clearProductionPageBrowserGraphSession(appConfig);
	}
}

export const STATIC_SITE_GENERATOR_ERRORS = {
	ROUTE_RENDERER_FACTORY_REQUIRED: 'RouteRendererFactory is required for render strategy',
	unsupportedBodyType: (bodyType: string) => `Unsupported body type for static generation: ${bodyType}`,
	missingIntegration: (routePath: string) =>
		`View at ${routePath} is missing component identity integration. Ensure it's defined with eco.page().`,
	noRendererForIntegration: (integrationName: string) => `No renderer found for integration: ${integrationName}`,
	dynamicRouteRequiresPaths: (routePath: string) =>
		`Dynamic route ${routePath} requires paths to be defined on the view.`,
} as const;

async function runWithConcurrency<T>(
	items: readonly T[],
	concurrency: number,
	worker: (item: T) => Promise<void>,
): Promise<void> {
	if (items.length === 0) {
		return;
	}

	const limit = Math.max(1, concurrency);
	let nextIndex = 0;

	const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
		while (nextIndex < items.length) {
			const currentIndex = nextIndex++;
			await worker(items[currentIndex]!);
		}
	});

	await Promise.all(runners);
}

/**
 * Whether a Page's route pattern claims a literal extension, `/[slug].xml` for a file route or `/feeds/:name.xml` for
 * an explicit one, so it writes that file as named.
 */
function claimsLiteralExtension(routePattern: string, syntax: 'filesystem' | 'explicit'): boolean {
	return hasLiteralRouteExtension(compileSegmentPattern(routePattern, syntax), 'page');
}

/**
 * Generates static output files from the finalized app config and route graph.
 *
 * @remarks
 * This class intentionally reuses the same routing, renderer, and server-module
 * loading seams used by runtime rendering. Static generation should be a build
 * loop over the normal app model, not a parallel rendering stack with different
 * semantics.
 */
export class StaticSiteGenerator {
	appConfig: EcoPagesAppConfig;

	/**
	 * Creates the static-site generator for one app config.
	 */
	constructor({ appConfig }: { appConfig: EcoPagesAppConfig }) {
		this.appConfig = appConfig;
	}

	private getExportDir(): string {
		return (
			this.appConfig.absolutePaths?.distDir ??
			path.join(this.appConfig.rootDir, this.appConfig.distDir, CLIENT_OUTPUT_DIR)
		);
	}

	private async shouldSkipStaticPageFile(
		filePath: string,
		routeRendererFactory: StaticPageRouteRendererFactory,
	): Promise<boolean> {
		const pageModule: EcoPageFile = await routeRendererFactory.getPageRenderer(filePath).loadPageModule(filePath);
		return isDynamicPage(pageModule.default);
	}

	/**
	 * Writes the robots.txt file declared by the app config.
	 *
	 * @remarks
	 * A disallowed path that starts with `/` is a Site Path, so it gets the Base Path; any other value is written as
	 * it is. Crawlers read only the robots.txt at the origin root, so one written under a Base Path takes effect only
	 * when the host serves it there.
	 */
	generateRobotsTxt(): void {
		let data = '';
		const preferences = this.appConfig.robotsTxt.preferences;
		const { basePath } = this.appConfig;

		for (const userAgent in preferences) {
			data += `user-agent: ${userAgent}\n`;
			for (const path of preferences[userAgent]) {
				data += `disallow: ${path.startsWith('/') && !path.startsWith('//') ? joinBasePath(basePath, path) : path}\n`;
			}
			data += '\n';
		}

		fileSystem.ensureDir(this.getExportDir());
		fileSystem.write(path.join(this.getExportDir(), 'robots.txt'), data);
	}

	/**
	 * Writes the configured sitemap file to the export directory.
	 */
	generateSitemap(locations: readonly string[], sitemap: SitemapConfig): void {
		fileSystem.ensureDir(this.getExportDir());
		fileSystem.write(path.join(this.getExportDir(), resolveSitemapFile(sitemap)), renderSitemap(locations));
	}

	/**
	 * @remarks
	 * A Page whose route claims a literal extension (`[slug].xml.tsx`) writes that file, and `outputFile`, a Site Path
	 * such as `/404.html`, names the file outright; every other Page writes the file of its page format
	 * ({@link getOutputPath}).
	 */
	private writeStaticOutput(
		routePath: string,
		contents: string | Buffer,
		claimsFileExtension = false,
		outputFile?: string,
	): string {
		const outputPath = outputFile
			? path.join(this.getExportDir(), outputFile)
			: claimsFileExtension
				? path.join(this.getExportDir(), routePath)
				: this.getOutputPath(routePath);
		fileSystem.ensureDir(path.dirname(outputPath));
		fileSystem.write(outputPath, contents);
		return outputPath;
	}

	private async writeStaticPageArtifact(options: {
		pathname: string;
		/** Whether the Page's route claims a literal extension, so it writes the file its path names. */
		claimsFileExtension?: boolean;
		outputFile?: string;
		createContents: () => Promise<string | Buffer | null>;
		activeStaticPathnames?: Set<string>;
		onSuccessfulExport?: () => Promise<void>;
	}): Promise<void> {
		const contents = await options.createContents();
		if (contents === null) {
			return;
		}

		this.writeStaticOutput(options.pathname, contents, options.claimsFileExtension, options.outputFile);
		options.activeStaticPathnames?.add(options.pathname);
		await options.onSuccessfulExport?.();
	}

	/**
	 * The path a Page is addressed at: its route in the app's page format, or the route itself when it claims a
	 * literal extension, as the file it writes is named.
	 */
	private toPageUrlPath(pathname: string, claimsFileExtension = false): string {
		return claimsFileExtension ? pathname : formatPagePath(this.appConfig.build.pageFormat, pathname);
	}

	/**
	 * Marks a successfully exported Page as sitemap-eligible when robots allow indexing.
	 *
	 * @remarks
	 * `pathname` is the path the Page is addressed at ({@link toPageUrlPath}), which the sitemap lists as it is.
	 * Fail-closed: metadata resolution errors omit the URL. `robots.index === false`
	 * also omits it. Eligibility is decided during generation, not by reloading modules
	 * after the pages are written.
	 */
	private async considerSitemapEligibility(input: {
		pathname: string;
		sitemapEligiblePathnames?: Set<string>;
		resolveMetadata: () => Promise<PageMetadataProps>;
	}): Promise<void> {
		if (!input.sitemapEligiblePathnames || !this.appConfig.sitemap?.enabled) {
			return;
		}

		try {
			const metadata = await input.resolveMetadata();
			if (metadata.robots?.index === false) {
				return;
			}
			input.sitemapEligiblePathnames.add(input.pathname);
		} catch (error) {
			appLogger.debug(
				`Sitemap eligibility skipped for ${input.pathname}; metadata resolution failed`,
				error instanceof Error ? (error.stack ?? error.message) : String(error),
			);
		}
	}

	private async createFilesystemStaticContents(input: {
		route: StaticGenerationRoute;
		routeRendererFactory?: StaticPageRouteRendererFactory;
		skipped?: string[];
		routePlans?: StaticExportRoutePlans;
	}): Promise<{ body: string | Buffer; metadata?: PageMetadataProps } | null> {
		const {
			route: {
				templateRoute: { filePath },
				params,
			},
			routeRendererFactory,
			skipped,
		} = input;

		if (!routeRendererFactory) {
			throw new Error(STATIC_SITE_GENERATOR_ERRORS.ROUTE_RENDERER_FACTORY_REQUIRED);
		}

		const planKey = getPlannedRouteKey({ routeFile: filePath, params });
		if (input.routePlans?.failed.has(planKey)) {
			throw input.routePlans.failed.get(planKey);
		}
		const planned = input.routePlans?.preparations.get(planKey);
		input.routePlans?.preparations.delete(planKey);

		if (await this.shouldSkipStaticPageFile(filePath, routeRendererFactory)) {
			skipped?.push(filePath);
			return null;
		}

		const renderer = routeRendererFactory.getPageRenderer(filePath);
		const result = await renderer.execute(
			{
				file: filePath,
				params: params as Record<string, string>,
			},
			planned,
		);

		const body = result.body;
		if (typeof body === 'string' || Buffer.isBuffer(body)) {
			return { body, metadata: result.metadata };
		}

		if (body instanceof ReadableStream) {
			return { body: await new Response(body).text(), metadata: result.metadata };
		}

		throw new Error(STATIC_SITE_GENERATOR_ERRORS.unsupportedBodyType(typeof body));
	}

	/**
	 * Generates static output for all filesystem-discovered routes.
	 *
	 * @remarks
	 * Routes are rendered through the normal route renderer directly.
	 */
	async generateStaticPages(input: {
		router: StaticGenerationRouteSource;
		baseUrl: string;
		routeRendererFactory?: StaticPageRouteRendererFactory;
		skipped?: string[];
		failures?: Error[];
		activeStaticPathnames?: Set<string>;
		preloadedRoutes?: readonly StaticGenerationRoute[];
		sitemapEligiblePathnames?: Set<string>;
		routePlans?: StaticExportRoutePlans;
	}) {
		const { router, baseUrl, routeRendererFactory, skipped, activeStaticPathnames, sitemapEligiblePathnames } =
			input;
		const routes = input.preloadedRoutes ?? (await router.listStaticGenerationRoutes({ runtimeOrigin: baseUrl }));

		appLogger.debug(
			'Static Pages',
			routes.map((route) => route.requestUrl),
		);

		const failures = input.failures ?? [];

		await runWithConcurrency(routes, resolveBuildParallelism(), async (route) => {
			try {
				let renderedMetadata: PageMetadataProps | undefined;
				const claimsFileExtension = claimsLiteralExtension(route.templateRoute.pathname, 'filesystem');
				await this.writeStaticPageArtifact({
					pathname: route.pathname,
					claimsFileExtension,
					activeStaticPathnames,
					onSuccessfulExport: () =>
						this.considerSitemapEligibility({
							pathname: this.toPageUrlPath(route.pathname, claimsFileExtension),
							sitemapEligiblePathnames,
							resolveMetadata: async () => {
								if (!renderedMetadata) {
									throw new Error(`No metadata was rendered for ${route.pathname}`);
								}
								return renderedMetadata;
							},
						}),
					createContents: async () => {
						const rendered = await this.createFilesystemStaticContents({
							route,
							routeRendererFactory,
							skipped,
							routePlans: input.routePlans,
						});
						renderedMetadata = rendered?.metadata;
						return rendered?.body ?? null;
					},
				});
			} catch (error) {
				failures.push(createStaticGenerationPageError(route.requestUrl, error));
			}
		});

		if (!input.failures && failures.length > 0) {
			throw new AggregateError(failures, `Failed to generate ${failures.length} static page(s)`);
		}
	}

	private createStaticExportContext(input: {
		router: StaticGenerationRouteSource;
		baseUrl: string;
		routeRendererFactory?: StaticGenerationRendererFactory;
		staticRoutes?: StaticRoute[];
		force: boolean;
		routes: EcopagesRouteInfo[];
	}): StaticExportContext {
		return {
			appConfig: this.appConfig,
			router: input.router,
			baseUrl: input.baseUrl,
			routeRendererFactory: input.routeRendererFactory,
			staticRoutes: input.staticRoutes,
			force: input.force,
			routes: input.routes,
		};
	}

	private resetStaticGenerationState(force: boolean): void {
		if (shouldPrebuildProductionPageBrowserGraphs() && force) {
			clearProductionPageBrowserGraphSession(this.appConfig);
		}
	}

	/**
	 * @remarks
	 * An empty `templateRoutes` array still emits explicit views, the Html shell,
	 * Layouts, and error pages. When the route source omits `templateRoutes`,
	 * listed Pages are used instead.
	 */
	private async emitProductionServerModulesForStaticGeneration(input: {
		router: StaticGenerationRouteSource;
		listedTemplateRoutes: readonly { filePath: string }[];
		staticRoutes?: StaticRoute[];
		errorPageLoaders?: ErrorPageLoaders;
	}): Promise<void> {
		if (
			requireAppRuntime(this.appConfig).serverGraph ||
			requireAppRuntime(this.appConfig).productionServerModules ||
			!shouldBuildPagesUnifiedGraph()
		) {
			return;
		}
		await emitProductionServerModules({
			appConfig: this.appConfig,
			router: { templateRoutes: input.router.templateRoutes ?? input.listedTemplateRoutes },
			staticRoutes: input.staticRoutes,
			errorPageLoaders: input.errorPageLoaders,
		});
	}

	/**
	 * Records a route instance the production build could not plan.
	 *
	 * @remarks
	 * A Page static export renders keeps the error, so export reports it under the Page's URL without running its
	 * data hooks again. Any other concrete instance, such as a Dynamic Page entry or an `app.static` route, is a page
	 * failure that fails the build unless it keeps going. A route template or an imported view is planned without
	 * the props a request supplies, so its failure is a warning: `ecopages start` then fails the requests that need
	 * a dependency only that plan would have recorded.
	 */
	private reportRoutePlanFailure(
		routeInstance: PlannedRouteInstance,
		error: unknown,
		context: { exportedRouteKeys: Set<string>; routePlans: StaticExportRoutePlans; pageFailures: Error[] },
	): void {
		const planKey = getPlannedRouteKey(routeInstance);
		if (context.exportedRouteKeys.has(planKey)) {
			context.routePlans.failed.set(planKey, error);
			return;
		}
		const route = describePlannedRoute(this.appConfig, routeInstance);
		if (routeInstance.isRouteTemplate) {
			appLogger.warn(
				`Could not plan ${route} without request props; \`ecopages start\` fails requests that need a dependency only it declares.`,
				error instanceof Error ? error.message : String(error),
			);
			return;
		}
		context.pageFailures.push(createStaticGenerationPageError(route, error, 'route plan'));
	}

	private async executeStaticGenerationBody(input: {
		router: StaticGenerationRouteSource;
		baseUrl: string;
		routeRendererFactory?: StaticGenerationRendererFactory;
		staticRoutes?: StaticRoute[];
		errorPageLoaders?: ErrorPageLoaders;
		routes: readonly StaticGenerationRoute[];
		skippedDynamicPages: string[];
		pageFailures: Error[];
		activeStaticPathnames: Set<string>;
		sitemapEligiblePathnames?: Set<string>;
		staticExportsReady: Promise<unknown>;
	}): Promise<void> {
		const explicitStaticRoutes =
			input.staticRoutes && input.routeRendererFactory
				? await this.prepareExplicitStaticRoutes({
						staticRoutes: input.staticRoutes,
						routeRendererFactory: input.routeRendererFactory,
						skipped: input.skippedDynamicPages,
						failures: input.pageFailures,
					})
				: [];

		const routePlans: StaticExportRoutePlans = { preparations: new Map(), failed: new Map() };
		if (shouldPrebuildProductionPageBrowserGraphs() && input.routeRendererFactory) {
			const dynamicPageEntries =
				(await input.router.listDynamicPagePathExpansions?.({
					runtimeOrigin: input.baseUrl,
				})) ?? [];
			const expandedRouteFiles = new Set([
				...input.routes.map((route) => route.templateRoute.filePath),
				...dynamicPageEntries.map((route) => route.templateRoute.filePath),
			]);
			const dynamicRouteTemplates = (input.router.templateRoutes ?? [])
				.filter(
					(route) =>
						route.kind !== 'exact' && route.role === 'page' && !expandedRouteFiles.has(route.filePath),
				)
				.map((route) => ({ routeFile: route.filePath, skipPropsHook: true, isRouteTemplate: true }));
			const importedViews = getServerGraphViewPaths(this.appConfig).map((routeFile) => ({
				routeFile,
				skipPropsHook: true,
				isRouteTemplate: true,
			}));
			const exportedRouteKeys = new Set(
				input.routes.map((route) =>
					getPlannedRouteKey({ routeFile: route.templateRoute.filePath, params: route.params }),
				),
			);
			routePlans.preparations = await prebuildProductionPageBrowserGraphs(
				this.appConfig,
				[
					...input.routes.map((route) => ({
						routeFile: route.templateRoute.filePath,
						params: route.params,
					})),
					...dynamicPageEntries.map((route) => ({
						routeFile: route.templateRoute.filePath,
						params: route.params,
						skipPropsHook: true,
					})),
					...dynamicRouteTemplates,
					...importedViews,
					...explicitStaticRoutes.flatMap(({ routeFile, routeEntries }) =>
						routeFile ? routeEntries.map(({ params }) => ({ routeFile, params })) : [],
					),
				],
				input.routeRendererFactory,
				{
					onRouteFailure: (routeInstance, error) =>
						this.reportRoutePlanFailure(routeInstance, error, {
							exportedRouteKeys,
							routePlans,
							pageFailures: input.pageFailures,
						}),
				},
			);
		} else {
			await resolveIntegrationDependencies({ appConfig: this.appConfig });
		}

		await input.staticExportsReady;

		this.generateRobotsTxt();
		const semanticErrorPathnames = new Set<string>(SEMANTIC_ERROR_PAGE_PATHNAMES);
		const pageRoutes = input.routes.filter((route) => !semanticErrorPathnames.has(route.pathname));
		await this.generateStaticPages({
			router: input.router,
			baseUrl: input.baseUrl,
			routeRendererFactory: input.routeRendererFactory,
			skipped: input.skippedDynamicPages,
			failures: input.pageFailures,
			activeStaticPathnames: input.activeStaticPathnames,
			preloadedRoutes: pageRoutes,
			sitemapEligiblePathnames: input.sitemapEligiblePathnames,
			routePlans,
		});

		if (explicitStaticRoutes.length > 0 && input.routeRendererFactory) {
			await this.generateExplicitStaticPages({
				staticRoutes: explicitStaticRoutes,
				routeRendererFactory: input.routeRendererFactory,
				failures: input.pageFailures,
				activeStaticPathnames: input.activeStaticPathnames,
				sitemapEligiblePathnames: input.sitemapEligiblePathnames,
			});
		}

		const errorPageRenderer = new ErrorPageRenderer({
			appConfig: this.appConfig,
			routeRendererFactory: input.routeRendererFactory,
			errorPageLoaders: input.errorPageLoaders,
		});
		await new SemanticErrorPageExporter({
			errorPageRenderer,
			writeArtifact: async (artifact) =>
				await this.writeStaticPageArtifact({ ...artifact, outputFile: `${artifact.pathname}.html` }),
		}).export(input.activeStaticPathnames);
	}

	/**
	 * @remarks
	 * Sitemap locations use `appConfig.baseUrl` (config, `ECOPAGES_BASE_URL`, `--base-url`), the same canonical
	 * origin Pages resolve. The `baseUrl` passed to `run` is the serve origin used to enumerate routes and is not public.
	 */
	private finalizeStaticGenerationRun(input: {
		skippedDynamicPages: string[];
		sitemapEligiblePathnames?: Set<string>;
	}): void {
		if (this.appConfig.sitemap?.enabled && input.sitemapEligiblePathnames) {
			const locations = resolveSitemapLocations({
				eligiblePathnames: [...input.sitemapEligiblePathnames],
				sitemap: this.appConfig.sitemap,
				baseUrl: this.appConfig.baseUrl,
				basePath: this.appConfig.basePath,
			});
			this.generateSitemap(locations, this.appConfig.sitemap);
		}

		if (input.skippedDynamicPages.length > 0) {
			appLogger.debug(
				`Skipped ${input.skippedDynamicPages.length} page(s) with cache: 'dynamic' (not supported in static generation)`,
				input.skippedDynamicPages,
			);
		}
	}

	/**
	 * Executes the full static-generation workflow for one app run.
	 */
	async run({
		router,
		baseUrl,
		routeRendererFactory,
		staticRoutes,
		errorPageLoaders,
		force = false,
		keepGoing = false,
	}: {
		router: StaticGenerationRouteSource;
		baseUrl: string;
		routeRendererFactory?: StaticGenerationRendererFactory;
		staticRoutes?: StaticRoute[];
		errorPageLoaders?: ErrorPageLoaders;
		force?: boolean;
		keepGoing?: boolean;
	}) {
		const skippedDynamicPages: string[] = [];
		const pageFailures: Error[] = [];
		const activeStaticPathnames = new Set<string>();
		const sitemapEligiblePathnames = this.appConfig.sitemap?.enabled ? new Set<string>() : undefined;
		requireBrowserBuildGlobalScriptResolution(this.appConfig);
		this.resetStaticGenerationState(force);
		requireAppRuntime(this.appConfig).staticGenerationActive = true;
		requireAppRuntime(this.appConfig).processedAssets.beginBuildRecord();

		let staticExportsStarted: Promise<StaticExportRelease[]> | undefined;
		let generationFailed = false;
		let generationError: unknown;
		try {
			await setupAppRuntimeIntegrations({ appConfig: this.appConfig });
			const routes = await router.listStaticGenerationRoutes({ runtimeOrigin: baseUrl });
			await this.emitProductionServerModulesForStaticGeneration({
				router,
				listedTemplateRoutes: routes.map((route) => route.templateRoute),
				staticRoutes,
				errorPageLoaders,
			});
			const exportRoutes = routes.map((route) => toEcopagesRouteInfo(route));

			const staticExportContext = this.createStaticExportContext({
				router,
				baseUrl,
				routeRendererFactory,
				staticRoutes,
				force,
				routes: exportRoutes,
			});

			staticExportsStarted = startStaticExports(this.appConfig, staticExportContext);
			staticExportsStarted.catch(() => undefined);

			try {
				await this.executeStaticGenerationBody({
					router,
					baseUrl,
					routeRendererFactory,
					staticRoutes,
					errorPageLoaders,
					routes,
					skippedDynamicPages,
					pageFailures,
					activeStaticPathnames,
					sitemapEligiblePathnames,
					staticExportsReady: staticExportsStarted,
				});
			} catch (error) {
				if (shouldPrebuildProductionPageBrowserGraphs()) {
					clearProductionPageBrowserGraphSession(this.appConfig);
				}
				throw error;
			}

			this.finalizeStaticGenerationRun({
				skippedDynamicPages,
				sitemapEligiblePathnames,
			});
			throwStaticGenerationPageFailures(pageFailures, keepGoing);
		} catch (error) {
			generationFailed = true;
			generationError = error;
		}
		requireAppRuntime(this.appConfig).staticGenerationActive = false;
		requireAppRuntime(this.appConfig).processedAssets.endBuildRecord();
		clearProductionAssetLedgerOnFailure(this.appConfig, generationFailed);

		await this.cleanUpStaticGeneration({ staticExportsStarted, generationFailed, generationError });
	}

	/**
	 * Releases the static exports, tears down the Integrations, and throws whatever failed.
	 *
	 * @remarks
	 * Static exports start while the generation runs, so they are awaited here even when generation failed; their
	 * own failure is reported only when it is not the error generation already threw. Every cleanup step runs,
	 * and a generation error is thrown together with any cleanup errors.
	 */
	private async cleanUpStaticGeneration(input: {
		staticExportsStarted: Promise<StaticExportRelease[]> | undefined;
		generationFailed: boolean;
		generationError: unknown;
	}): Promise<void> {
		let releases: StaticExportRelease[] = [];
		const cleanupErrors: unknown[] = [];
		try {
			if (input.staticExportsStarted) {
				releases = await input.staticExportsStarted;
			}
		} catch (error) {
			if (!input.generationFailed || error !== input.generationError) cleanupErrors.push(error);
		}
		try {
			await releaseStaticExports(releases);
		} catch (error) {
			cleanupErrors.push(error);
		}
		try {
			await teardownAppRuntimeIntegrations({ appConfig: this.appConfig });
		} catch (error) {
			cleanupErrors.push(error);
		}

		if (input.generationFailed) {
			if (cleanupErrors.length > 0) {
				throw new AggregateError(
					[input.generationError, ...cleanupErrors],
					'Static generation and cleanup failed',
					{
						cause: input.generationError,
					},
				);
			}
			throw input.generationError;
		}
		if (cleanupErrors.length === 1) throw cleanupErrors[0];
		if (cleanupErrors.length > 1) {
			throw new AggregateError(cleanupErrors, 'Failed to clean up static generation resources');
		}
	}

	/**
	 * Loads each explicit static view, resolves its renderer and lists its pathnames.
	 *
	 * @remarks
	 * A view that fails here is recorded as a page failure and left out of both
	 * production browser-graph prebuild and generation.
	 */
	private async prepareExplicitStaticRoutes(input: {
		staticRoutes: StaticRoute[];
		routeRendererFactory: ExplicitStaticRouteRendererFactory;
		skipped: string[];
		failures: Error[];
	}): Promise<PreparedExplicitStaticRoute[]> {
		const prepared: PreparedExplicitStaticRoute[] = [];
		for (const route of input.staticRoutes) {
			try {
				const view = (await route.loader()).default;
				assertViewRendersWithoutRequest(route.path, view);
				if (isDynamicPage(view)) {
					input.skipped.push(route.path);
					continue;
				}
				const { renderer } = resolveExplicitViewRenderer({
					routePath: route.path,
					view,
					routeRendererFactory: input.routeRendererFactory,
					errors: STATIC_SITE_GENERATOR_ERRORS,
				});
				prepared.push({
					routePath: route.path,
					routeFile: route.loader.filePath,
					view,
					renderer,
					routeEntries: await this.listExplicitStaticRouteEntries(route.path, view),
				});
			} catch (error) {
				input.failures.push(createStaticGenerationPageError(route.path, error, 'explicit static page'));
			}
		}
		return prepared;
	}

	private async generateExplicitStaticPages(input: {
		staticRoutes: PreparedExplicitStaticRoute[];
		routeRendererFactory: ExplicitStaticRouteRendererFactory;
		failures: Error[];
		activeStaticPathnames?: Set<string>;
		sitemapEligiblePathnames?: Set<string>;
	}): Promise<void> {
		appLogger.debug(
			'Generating explicit static routes',
			input.staticRoutes.map((route) => route.routePath),
		);

		for (const route of input.staticRoutes) {
			await this.generateExplicitStaticRoute({
				routePath: route.routePath,
				view: route.view,
				renderer: route.renderer,
				routeEntries: route.routeEntries,
				routeRendererFactory: input.routeRendererFactory,
				failures: input.failures,
				activeStaticPathnames: input.activeStaticPathnames,
				sitemapEligiblePathnames: input.sitemapEligiblePathnames,
			});
		}
	}

	private async generateExplicitStaticRoute(input: {
		routePath: string;
		view: StaticGenerationPage;
		renderer: ExplicitViewRenderer;
		routeEntries: ExplicitStaticRouteEntry[];
		routeRendererFactory: ExplicitStaticRouteRendererFactory;
		failures: Error[];
		activeStaticPathnames?: Set<string>;
		sitemapEligiblePathnames?: Set<string>;
	}): Promise<void> {
		const {
			routePath,
			view,
			renderer,
			routeEntries,
			routeRendererFactory,
			failures,
			activeStaticPathnames,
			sitemapEligiblePathnames,
		} = input;
		const claimsFileExtension = claimsLiteralExtension(routePath, 'explicit');
		const semanticErrorPathnames = new Set<string>(SEMANTIC_ERROR_PAGE_PATHNAMES);
		for (const { pathname, params } of routeEntries) {
			try {
				let renderedMetadata: PageMetadataProps | undefined;
				await this.writeStaticPageArtifact({
					pathname,
					claimsFileExtension,
					outputFile: semanticErrorPathnames.has(pathname) ? `${pathname}.html` : undefined,
					activeStaticPathnames,
					onSuccessfulExport: () =>
						this.considerSitemapEligibility({
							pathname: this.toPageUrlPath(pathname, claimsFileExtension),
							sitemapEligiblePathnames,
							resolveMetadata: async () => {
								if (!renderedMetadata) {
									throw new Error(`No metadata was rendered for ${pathname}`);
								}
								return renderedMetadata;
							},
						}),
					createContents: async () => {
						const { html, metadata } = await this.createExplicitStaticContents({
							routePath,
							view,
							params,
							routeRendererFactory,
							renderer,
						});
						renderedMetadata = metadata;
						return html;
					},
				});

				appLogger.debug(`Generated static page: ${pathname}`);
			} catch (error) {
				failures.push(createStaticGenerationPageError(pathname, error, 'explicit static page'));
			}
		}
	}

	private async createExplicitStaticContents(input: {
		routePath: string;
		view: StaticGenerationPage;
		params: Record<string, string | string[]>;
		routeRendererFactory: ExplicitStaticRouteRendererFactory;
		renderer: ExplicitViewRenderer;
	}): Promise<{ html: string; metadata?: PageMetadataProps }> {
		const { props, view: renderableView } = await prepareExplicitStaticRender({
			routePath: input.routePath,
			view: input.view,
			params: input.params,
			appConfig: this.appConfig,
			runtimeOrigin: this.appConfig.baseUrl,
			routeRendererFactory: input.routeRendererFactory,
			errors: STATIC_SITE_GENERATOR_ERRORS,
		});

		const result = await input.renderer.executeExplicitView(renderableView, props, { params: input.params });
		return { html: await new Response(result.body as BodyInit).text(), metadata: result.metadata };
	}

	private async listExplicitStaticRouteEntries(
		routePath: string,
		view: StaticGenerationPage,
	): Promise<ExplicitStaticRouteEntry[]> {
		const isDynamic = routePath.includes(':') || routePath.includes('[');
		if (!isDynamic) {
			return [{ pathname: routePath, params: {} }];
		}

		if (!view.paths) {
			throw new Error(STATIC_SITE_GENERATOR_ERRORS.dynamicRouteRequiresPaths(routePath));
		}

		const paths = await view.paths({
			appConfig: this.appConfig,
			runtimeOrigin: this.appConfig.baseUrl,
		});

		return paths.map(({ params }) => ({
			pathname: buildSegmentPath(routePath, params, 'explicit'),
			params,
		}));
	}

	/**
	 * The file a Page writes, from its route and the app's `build.pageFormat` alone: `index.html` for `/`, then
	 * `<route>/index.html` under `'directory'` and `<route>.html` under `'file'`.
	 *
	 * @remarks
	 * The source file's name plays no part, so `[slug].tsx` and `[slug]/index.tsx` write the same file, and a rename
	 * cannot change what a static host serves. Explicit static routes follow the same rule.
	 */
	private getOutputPath(routePath: string): string {
		const pagePath = formatPagePath(this.appConfig.build.pageFormat, routePath);
		const outputName =
			pagePath === '/' ? 'index.html' : pagePath.endsWith('/') ? `${pagePath}index.html` : `${pagePath}.html`;
		return path.join(this.getExportDir(), outputName);
	}
}
