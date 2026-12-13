import { appLogger } from '../global/app-logger.ts';
import { resolveBuildParallelism } from '../build/build-parallelism.ts';
import { isDynamicPage } from '../eco/page-data-hooks.ts';
import type { EcoPageFile, PageMetadataProps } from '../types/contracts.ts';
import type { StaticGenerationRoute } from '../router/server/route-registry.ts';
import { getPlannedRouteKey } from './production-page-browser-graph-prebuild.ts';
import {
	claimsLiteralExtension,
	createStaticGenerationPageError,
	runWithConcurrency,
	STATIC_SITE_GENERATOR_ERRORS,
	type StaticGenerationRouteSource,
	type StaticPageRouteRendererFactory,
} from './static-generation-support.ts';
import type { StaticOutputWriter } from './static-output-writer.ts';
import type { StaticExportRoutePlans } from './static-route-plans.ts';

/** What {@link generateFilesystemStaticPages} renders and where it records the results. */
export type FilesystemStaticPagesInput = {
	router: StaticGenerationRouteSource;
	baseUrl: string;
	routeRendererFactory?: StaticPageRouteRendererFactory;
	skipped?: string[];
	failures?: Error[];
	activeStaticPathnames?: Set<string>;
	preloadedRoutes?: readonly StaticGenerationRoute[];
	sitemapEligiblePathnames?: Set<string>;
	routePlans?: StaticExportRoutePlans;
};

/**
 * Renders and writes every Filesystem Route Page static generation lists, through the normal route renderer.
 *
 * @remarks
 * Without a `failures` list, a failed Page fails the call once all Pages ran.
 */
export async function generateFilesystemStaticPages(
	writer: StaticOutputWriter,
	input: FilesystemStaticPagesInput,
): Promise<void> {
	const { router, baseUrl, routeRendererFactory, skipped, activeStaticPathnames, sitemapEligiblePathnames } = input;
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
			await writer.writeArtifact({
				pathname: route.pathname,
				source: route.templateRoute.filePath,
				claimsFileExtension,
				activeStaticPathnames,
				onSuccessfulExport: () =>
					writer.considerSitemapEligibility({
						pathname: writer.pageUrlPath(route.pathname, claimsFileExtension),
						sitemapEligiblePathnames,
						resolveMetadata: async () => {
							if (!renderedMetadata) {
								throw new Error(`No metadata was rendered for ${route.pathname}`);
							}
							return renderedMetadata;
						},
					}),
				createContents: async () => {
					const rendered = await createFilesystemStaticContents({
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

async function shouldSkipStaticPageFile(
	filePath: string,
	routeRendererFactory: StaticPageRouteRendererFactory,
): Promise<boolean> {
	const pageModule: EcoPageFile = await routeRendererFactory.getPageRenderer(filePath).loadPageModule(filePath);
	return isDynamicPage(pageModule.default);
}

async function createFilesystemStaticContents(input: {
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

	if (await shouldSkipStaticPageFile(filePath, routeRendererFactory)) {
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
