import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { appLogger } from '../../global/app-logger.ts';
import { ensureIntegrationRuntimeReady } from '../../build/app-build-manifest-runtime.ts';
import { hasServerTemplate } from '../../build/server/server-modules-manifest.ts';
import { findIntegrationForFile } from '../../plugins/find-integration-for-file.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import type { ErrorPageLoaders, RouteRendererBody, ViewLoader } from '../../types/contracts.ts';
import { prepareExplicitStaticRender } from '../explicit-view-render-preparation.ts';
import { isDynamicPage } from '../../eco/page-data-hooks.ts';
import type { StaticGenerationRendererResolver } from '../route-renderer.ts';
import { ERROR_PAGE_STATUS_BY_KIND, kindForStatus, type ErrorPageKind } from '../../errors/http-error-page-contract.ts';
import { existingFile, sourcePublicErrorFile } from '../../build/public-error-pages.ts';
import { stampBrowserBuildMeta } from '../../html/browser-build-meta.ts';
import {
	buildDefaultErrorHtml,
	getDefaultServerErrorDetails,
	getPublicErrorMessage,
	type DefaultErrorPageDetails,
} from './default-error-pages.ts';

export type { ErrorPageKind };

export type ErrorPageRenderResult = {
	body: RouteRendererBody;
};

export type ErrorPageRenderInput = {
	kind?: ErrorPageKind;
	status?: number;
	error?: unknown;
};

type ErrorPageLoader = ViewLoader;

/** Reads the Generated File at a Site Path, or `undefined` when none writes it. */
export type GeneratedFileReader = (pathname: string) => Promise<string | undefined>;

type CustomErrorPageSource = { kind: 'filesystem'; templatePath: string } | { kind: 'loader'; loader: ErrorPageLoader };

const ERROR_PAGE_RENDER_ERRORS = {
	missingIntegration: (routePath: string) =>
		`View at ${routePath} is missing component identity integration. Ensure it's defined with eco.page() and exported as default.`,
	noRendererForIntegration: (integrationName: string) => `No renderer found for integration: ${integrationName}`,
} as const;

function resolveRenderTarget(input: ErrorPageRenderInput): { status: number; kind: ErrorPageKind | undefined } {
	const status = input.status ?? (input.kind ? ERROR_PAGE_STATUS_BY_KIND[input.kind] : 500);
	return {
		status,
		kind: input.kind ?? kindForStatus(status),
	};
}

/**
 * Fails for an error page that needs the request pipeline it does not get.
 *
 * @remarks
 * An error page renders outside the failed request's pipeline, with no request and no middleware, so a Dynamic
 * Page's `props` hook, which is a request handler, cannot run and a `middleware` list would never guard it. Without
 * this check the hook fails deep in render preparation with a message that names no file.
 * @throws When the page is a Dynamic Page that declares `props`, or declares `middleware`.
 */
function assertErrorPageRendersWithoutRequest(status: number, source: string, page: unknown): void {
	if (isDynamicPage(page) && hasDeclared(page, 'props')) {
		throw new Error(
			`[ecopages] The ${status} error page ${source} has cache: 'dynamic' and props, but an error page renders without a request, so its props hook cannot run. Remove props and render from the error page props (status, message), or drop cache: 'dynamic'.`,
		);
	}
	if (hasDeclared(page, 'middleware')) {
		throw new Error(
			`[ecopages] The ${status} error page ${source} declares middleware, but an error page renders without a request, so no middleware would run. Remove the middleware from the error page.`,
		);
	}
}

function hasDeclared(page: unknown, option: 'props' | 'middleware'): boolean {
	if (typeof page !== 'function' || !(option in page)) return false;
	const value: unknown = Reflect.get(page, option);
	return Array.isArray(value) ? value.length > 0 : value !== undefined;
}

/**
 * Owns error-page source precedence and rendering for runtime and static paths.
 *
 * @remarks
 * Filesystem semantic pages win over explicitly registered views. A recorded
 * production server-modules entry counts as a filesystem source when the
 * original file is gone. Without a custom source, a `<status>.html` file of
 * `public/` ({@link publicFile}) or a Generated File at `/<status>.html` stands
 * in for the framework default, and only when there is none does the built-in
 * document render. Rendering failures are
 * intentionally propagated so callers can apply their own retry or fallback
 * policy without hiding the original failure.
 */
export class ErrorPageRenderer {
	private readonly appConfig: EcoPagesAppConfig;
	private readonly routeRendererFactory?: StaticGenerationRendererResolver;
	private readonly loaders: ErrorPageLoaders;
	private readonly readGeneratedFile?: GeneratedFileReader;

	constructor({
		appConfig,
		routeRendererFactory,
		errorPageLoaders = {},
		readGeneratedFile,
	}: {
		appConfig: EcoPagesAppConfig;
		routeRendererFactory?: StaticGenerationRendererResolver;
		errorPageLoaders?: ErrorPageLoaders;
		readGeneratedFile?: GeneratedFileReader;
	}) {
		this.appConfig = appConfig;
		this.routeRendererFactory = routeRendererFactory;
		this.loaders = errorPageLoaders;
		this.readGeneratedFile = readGeneratedFile;
	}

	async render(input: ErrorPageRenderInput): Promise<ErrorPageRenderResult> {
		const { status, kind } = resolveRenderTarget(input);
		const source = kind ? this.resolveCustomSource(kind) : undefined;
		const props = this.getCustomPageProps(status, input.error);

		if (source?.kind === 'filesystem') {
			return await this.renderFileSystemPage(source.templatePath, props);
		}

		if (source?.kind === 'loader') {
			return await this.renderRegisteredPage(source.loader, status, props);
		}

		const publicFile = kind ? this.publicFile(kind) : undefined;
		if (publicFile !== undefined) {
			return { body: fileSystem.readFileSync(publicFile) };
		}

		const generated = kind ? await this.readGeneratedFile?.(`/${ERROR_PAGE_STATUS_BY_KIND[kind]}.html`) : undefined;
		if (generated !== undefined) {
			return { body: generated };
		}

		return this.renderBuiltIn(input);
	}

	/**
	 * What names the custom error page of a kind, as a file path or `app.<helper>()` registration, or `undefined` when
	 * the app has none and the kind uses a framework default.
	 */
	customSourceName(kind: ErrorPageKind): string | undefined {
		const source = this.resolveCustomSource(kind);
		if (source?.kind === 'filesystem') return source.templatePath;
		if (source?.kind === 'loader') return source.loader.filePath ?? `the ${kind} error page of the app`;
		return undefined;
	}

	/**
	 * The `<status>.html` file of `public/` that stands in for the framework default of a kind, or `undefined` when
	 * there is none.
	 *
	 * @remarks
	 * A file the site ships replaces a default but never a custom page: the build fails when both exist. A production
	 * start reads nothing outside `dist/`, so it serves the copy of the file the build kept in `dist/client/`, for the
	 * statuses the build recorded (`listPublicErrorPageStatuses()`); `dist/client/<status>.html` alone cannot tell
	 * a public file from the default the build exported.
	 */
	publicFile(kind: ErrorPageKind): string | undefined {
		const status = ERROR_PAGE_STATUS_BY_KIND[kind];
		const recorded = this.appConfig.recordedPublicErrorPages;
		if (recorded === undefined) return sourcePublicErrorFile(this.appConfig, status);
		const distDir = this.appConfig.absolutePaths?.distDir;
		if (!recorded.includes(status) || !distDir) return undefined;
		return existingFile(path.join(distDir, `${status}.html`));
	}

	/**
	 * Renders the framework-owned document, ignoring custom filesystem pages and
	 * registered views.
	 *
	 * @remarks
	 * Request-time callers use this after a custom 500 page itself fails so the
	 * fallback cannot re-enter the custom source.
	 */
	renderBuiltIn(input: ErrorPageRenderInput): { body: string } {
		const { status } = resolveRenderTarget(input);
		const html = buildDefaultErrorHtml(status, this.getCustomPageProps(status, input.error));
		const browserBuildId = this.appConfig.appRuntime?.processedAssets.browserBuildId;
		return {
			body: browserBuildId === undefined ? html : stampBrowserBuildMeta(html, browserBuildId),
		};
	}

	private resolveCustomSource(kind: ErrorPageKind): CustomErrorPageSource | undefined {
		const templatePath = this.getTemplatePath(kind);
		if (templatePath && hasServerTemplate(this.appConfig, templatePath)) {
			return { kind: 'filesystem', templatePath };
		}

		const loader = this.loaders[kind];
		if (loader) {
			return { kind: 'loader', loader };
		}

		return undefined;
	}

	private async renderFileSystemPage(
		templatePath: string,
		props: DefaultErrorPageDetails & { status: number },
	): Promise<ErrorPageRenderResult> {
		if (!this.routeRendererFactory) {
			throw new Error(`No route renderer available for ${templatePath}`);
		}
		const integration = findIntegrationForFile(this.appConfig.integrations ?? [], templatePath);
		if (integration && this.appConfig.appRuntime) {
			await ensureIntegrationRuntimeReady({
				appConfig: this.appConfig,
				integrationName: integration.name,
			});
		}
		const renderer = this.routeRendererFactory.getPageRenderer(templatePath);
		const pageModule = await renderer.loadPageModule(templatePath);
		assertErrorPageRendersWithoutRequest(props.status, templatePath, pageModule.default);
		const result = await renderer.execute({
			file: templatePath,
			props,
			locals: {},
		});
		return { body: result.body };
	}

	private async renderRegisteredPage(
		loader: ErrorPageLoader,
		status: number,
		props: DefaultErrorPageDetails & { status: number },
	): Promise<ErrorPageRenderResult> {
		if (!this.routeRendererFactory) {
			throw new Error(`No route renderer available for __error__/${status}`);
		}
		const view = (await loader()).default;
		assertErrorPageRendersWithoutRequest(status, loader.filePath ?? `__error__/${status}`, view);
		const {
			renderer,
			props: hookProps,
			view: renderableView,
		} = await prepareExplicitStaticRender({
			routePath: `__error__/${status}`,
			view,
			params: {},
			appConfig: this.appConfig,
			runtimeOrigin: this.appConfig.baseUrl,
			routeRendererFactory: this.routeRendererFactory,
			errors: ERROR_PAGE_RENDER_ERRORS,
		});

		const response = await renderer.renderExplicitView(renderableView, { ...hookProps, ...props }, { status });

		return { body: await response.text() };
	}

	private getTemplatePath(kind: ErrorPageKind): string {
		const status = ERROR_PAGE_STATUS_BY_KIND[kind];
		return (
			this.appConfig.absolutePaths.errorPageTemplatePaths?.[status] ||
			(kind === 'notFound' ? this.appConfig.absolutePaths.error404TemplatePath : '') ||
			(kind === 'serverError' ? this.appConfig.absolutePaths.error500TemplatePath : '') ||
			''
		);
	}

	private getCustomPageProps(status: number, error: unknown): DefaultErrorPageDetails & { status: number } {
		if (status >= 500) {
			return { status, ...getDefaultServerErrorDetails(error) };
		}
		const message = getPublicErrorMessage(error);
		return message ? { status, message } : { status };
	}
}

/**
 * Logs a custom error-page failure without replacing the original request error.
 */
export function logErrorPageFailure(kind: ErrorPageKind | undefined, error: unknown): void {
	const status = kind ? ERROR_PAGE_STATUS_BY_KIND[kind] : 500;
	appLogger.error(`Custom ${status} page failed`, error);
}
