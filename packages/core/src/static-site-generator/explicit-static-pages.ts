import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { appLogger } from '../global/app-logger.ts';
import { isDynamicPage } from '../eco/page-data-hooks.ts';
import type { PageMetadataProps, StaticRoute } from '../types/contracts.ts';
import type { ExplicitViewRenderer } from '../route-renderer/route-renderer.ts';
import {
	assertViewRendersWithoutRequest,
	prepareExplicitStaticRender,
	resolveExplicitViewRenderer,
} from '../route-renderer/explicit-view-render-preparation.ts';
import { buildSegmentPath, matchSegmentPath } from '../router/server/segment-path-matcher.ts';
import {
	claimsLiteralExtension,
	createStaticGenerationPageError,
	STATIC_SITE_GENERATOR_ERRORS,
	type ExplicitStaticRouteRendererFactory,
	type StaticGenerationPage,
} from './static-generation-support.ts';
import type { StaticOutputWriter } from './static-output-writer.ts';

type ExplicitStaticRouteEntry = {
	pathname: string;
	params: Record<string, string | string[]>;
};

/** An `app.static()` route whose view is loaded and whose renderer and pathnames are resolved. */
export type PreparedExplicitStaticRoute = {
	routePath: string;
	routeFile?: string;
	view: StaticGenerationPage;
	renderer: ExplicitViewRenderer;
	routeEntries: ExplicitStaticRouteEntry[];
};

/**
 * Loads each explicit static view, resolves its renderer and lists its pathnames.
 *
 * @remarks
 * A view that fails here is recorded as a page failure and left out of both
 * production browser-graph prebuild and generation.
 */
export async function prepareExplicitStaticRoutes(
	appConfig: EcoPagesAppConfig,
	input: {
		staticRoutes: StaticRoute[];
		routeRendererFactory: ExplicitStaticRouteRendererFactory;
		skipped: string[];
		failures: Error[];
	},
): Promise<PreparedExplicitStaticRoute[]> {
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
				routeEntries: await listExplicitStaticRouteEntries(appConfig, route.path, view),
			});
		} catch (error) {
			input.failures.push(createStaticGenerationPageError(route.path, error, 'explicit static page'));
		}
	}
	return prepared;
}

/** Renders and writes every pathname of each prepared explicit static route, one route after another. */
export async function generateExplicitStaticPages(
	appConfig: EcoPagesAppConfig,
	writer: StaticOutputWriter,
	input: {
		staticRoutes: PreparedExplicitStaticRoute[];
		routeRendererFactory: ExplicitStaticRouteRendererFactory;
		failures: Error[];
		activeStaticPathnames?: Set<string>;
		sitemapEligiblePathnames?: Set<string>;
	},
): Promise<void> {
	appLogger.debug(
		'Generating explicit static routes',
		input.staticRoutes.map((route) => route.routePath),
	);

	for (const route of input.staticRoutes) {
		await generateExplicitStaticRoute(appConfig, writer, { ...input, route });
	}
}

async function generateExplicitStaticRoute(
	appConfig: EcoPagesAppConfig,
	writer: StaticOutputWriter,
	input: {
		route: PreparedExplicitStaticRoute;
		routeRendererFactory: ExplicitStaticRouteRendererFactory;
		failures: Error[];
		activeStaticPathnames?: Set<string>;
		sitemapEligiblePathnames?: Set<string>;
	},
): Promise<void> {
	const { route, routeRendererFactory, failures, activeStaticPathnames, sitemapEligiblePathnames } = input;
	const { routePath, view, renderer, routeEntries } = route;
	const claimsFileExtension = claimsLiteralExtension(routePath, 'explicit');
	for (const { pathname, params } of routeEntries) {
		try {
			let renderedMetadata: PageMetadataProps | undefined;
			await writer.writeArtifact({
				pathname,
				source: `app.static('${routePath}')`,
				claimsFileExtension,
				activeStaticPathnames,
				onSuccessfulExport: () =>
					writer.considerSitemapEligibility({
						pathname: writer.pageUrlPath(pathname, claimsFileExtension),
						sitemapEligiblePathnames,
						resolveMetadata: async () => {
							if (!renderedMetadata) {
								throw new Error(`No metadata was rendered for ${pathname}`);
							}
							return renderedMetadata;
						},
					}),
				createContents: async () => {
					const { html, metadata } = await createExplicitStaticContents(appConfig, {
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

async function createExplicitStaticContents(
	appConfig: EcoPagesAppConfig,
	input: {
		routePath: string;
		view: StaticGenerationPage;
		params: Record<string, string | string[]>;
		routeRendererFactory: ExplicitStaticRouteRendererFactory;
		renderer: ExplicitViewRenderer;
	},
): Promise<{ html: string; metadata?: PageMetadataProps }> {
	const { props, view: renderableView } = await prepareExplicitStaticRender({
		routePath: input.routePath,
		view: input.view,
		params: input.params,
		appConfig,
		runtimeOrigin: appConfig.baseUrl,
		routeRendererFactory: input.routeRendererFactory,
		errors: STATIC_SITE_GENERATOR_ERRORS,
	});

	const result = await input.renderer.executeExplicitView(renderableView, props, { params: input.params });
	return { html: await new Response(result.body as BodyInit).text(), metadata: result.metadata };
}

/**
 * Lists the pathnames of an `app.static()` route, each with the Params a request for it gets.
 *
 * @remarks
 * The Params are the ones the route's own pattern matches for the built pathname, not the listed ones, so a build
 * and a request for the same URL render with the same Params: a catch-all listed as `'a/b'` or `['a', 'b']` is
 * the joined string `'a/b'` either way, the shape an `explicit` route gives a request.
 *
 * @throws When a listed path does not match its own route.
 */
async function listExplicitStaticRouteEntries(
	appConfig: EcoPagesAppConfig,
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
		appConfig,
		runtimeOrigin: appConfig.baseUrl,
	});

	return paths.map(({ params: listed }) => {
		const pathname = buildSegmentPath(routePath, listed, 'explicit');
		const params = matchSegmentPath(routePath, pathname, 'explicit');
		if (!params) {
			throw new Error(STATIC_SITE_GENERATOR_ERRORS.unmatchedListedPath(routePath, pathname));
		}
		return { pathname, params };
	});
}
