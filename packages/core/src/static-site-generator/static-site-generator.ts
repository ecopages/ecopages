import { appLogger } from '../global/app-logger.ts';
import { requireAppRuntime } from '../utils/app-runtime.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import type { ErrorPageLoaders, SitemapConfig, StaticRoute } from '../types/contracts.ts';
import type { StaticGenerationRoute } from '../router/server/route-registry.ts';
import type { StaticExportRelease } from './static-export-context.ts';
import { releaseStaticExports, startStaticExports } from './static-export-lifecycle.ts';
import {
	requireBrowserBuildGlobalScriptResolution,
	setupAppRuntimeIntegrations,
	teardownAppRuntimeIntegrations,
} from '../build/app-build-manifest-runtime.ts';
import { emitProductionServerModules, shouldBuildPagesUnifiedGraph } from '../build/cache/pages-unified-graph-build.ts';
import {
	clearProductionPageBrowserGraphSession,
	shouldPrebuildProductionPageBrowserGraphs,
} from './production-page-browser-graph-prebuild.ts';
import { resolveSitemapLocations } from './sitemap-routes.ts';
import { toEcopagesRouteInfo } from '../utils/ecopages-route-info.ts';
import { HTTP_ERROR_PAGE_STATUSES } from '../errors/http-error-page-contract.ts';
import { ErrorPageRenderer } from '../route-renderer/error-pages/error-page-renderer.ts';
import {
	SemanticErrorPageExporter,
	SEMANTIC_ERROR_PAGE_PATHNAMES,
} from '../route-renderer/error-pages/semantic-error-page-exporter.ts';
import { generateExplicitStaticPages, prepareExplicitStaticRoutes } from './explicit-static-pages.ts';
import { generateFilesystemStaticPages, type FilesystemStaticPagesInput } from './filesystem-static-pages.ts';
import type { StaticGenerationRendererFactory, StaticGenerationRouteSource } from './static-generation-support.ts';
import { StaticOutputWriter } from './static-output-writer.ts';
import { planStaticExportRoutes } from './static-route-plans.ts';

export { STATIC_SITE_GENERATOR_ERRORS } from './static-generation-support.ts';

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

/**
 * Generates static output files from the finalized app config and route graph.
 *
 * @remarks
 * This class intentionally reuses the same routing, renderer, and server-module
 * loading seams used by runtime rendering. Static generation should be a build
 * loop over the normal app model, not a parallel rendering stack with different
 * semantics. It runs the build's phases in order; planning (`static-route-plans.ts`), Filesystem Route Pages
 * (`filesystem-static-pages.ts`), explicit static routes (`explicit-static-pages.ts`) and writing the export
 * directory (`static-output-writer.ts`) each live in a module of their own.
 */
export class StaticSiteGenerator {
	appConfig: EcoPagesAppConfig;
	private readonly writer: StaticOutputWriter;

	/**
	 * Creates the static-site generator for one app config.
	 */
	constructor({ appConfig }: { appConfig: EcoPagesAppConfig }) {
		this.appConfig = appConfig;
		this.writer = new StaticOutputWriter(appConfig);
	}

	/**
	 * Writes the robots.txt file declared by the app config, if it declares one.
	 */
	generateRobotsTxt(): void {
		this.writer.writeRobotsTxt();
	}

	/**
	 * Writes the files the framework provides where the app authors none: the built-in error pages and the default
	 * `robots.txt`.
	 *
	 * @remarks
	 * The build calls it after {@link run} and the Generated Files, so each default yields to any authored file at its
	 * path, whatever wrote it. With `build.output: 'static'` only the 404 page is written: a static host answers no
	 * other status, and an error page the app authors is already in the export.
	 */
	writeDefaults(): void {
		const errorPageRenderer = new ErrorPageRenderer({ appConfig: this.appConfig });
		const statuses = this.appConfig.build.output === 'static' ? [404 as const] : HTTP_ERROR_PAGE_STATUSES;
		for (const status of statuses) {
			this.writer.writeDefault(`${status}.html`, errorPageRenderer.renderBuiltIn({ status }).body);
		}
		this.writer.writeDefaultRobotsTxt();
	}

	/**
	 * Writes the configured sitemap file to the export directory.
	 */
	generateSitemap(locations: readonly string[], sitemap: SitemapConfig): void {
		this.writer.writeSitemap(locations, sitemap);
	}

	/**
	 * Generates static output for all filesystem-discovered routes.
	 *
	 * @remarks
	 * Routes are rendered through the normal route renderer directly.
	 */
	async generateStaticPages(input: FilesystemStaticPagesInput): Promise<void> {
		await generateFilesystemStaticPages(this.writer, input);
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
				? await prepareExplicitStaticRoutes(this.appConfig, {
						staticRoutes: input.staticRoutes,
						routeRendererFactory: input.routeRendererFactory,
						skipped: input.skippedDynamicPages,
						failures: input.pageFailures,
					})
				: [];

		const routePlans = await planStaticExportRoutes(this.appConfig, {
			router: input.router,
			baseUrl: input.baseUrl,
			routeRendererFactory: input.routeRendererFactory,
			routes: input.routes,
			explicitStaticRoutes,
			pageFailures: input.pageFailures,
		});

		await input.staticExportsReady;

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
			await generateExplicitStaticPages(this.appConfig, this.writer, {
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
				await this.writer.writeArtifact({ ...artifact, outputFile: `${artifact.pathname}.html` }),
		}).export(input.activeStaticPathnames);

		this.generateRobotsTxt();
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
	 * Writes what the app authors through routes and config: Pages, explicit static routes, custom error pages, the
	 * declared `robots.txt` and the sitemap. {@link writeDefaults} fills in the rest.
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
		this.writer.beginExport();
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

			staticExportsStarted = startStaticExports(this.appConfig, {
				appConfig: this.appConfig,
				router,
				baseUrl,
				routeRendererFactory,
				staticRoutes,
				force,
				routes: routes.map((route) => toEcopagesRouteInfo(route)),
			});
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
}
