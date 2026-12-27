import { afterAll, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { path } from '@ecopages/file-system/path';
import { APP_TEST_ROUTES } from '../../../../__fixtures__/constants.ts';
import { copyFixtureApp } from '../../../../__fixtures__/app/copy-fixture-app.ts';
import { createFixtureAppConfig } from '../../../../__fixtures__/app/test-app-config.ts';
import type { HttpErrorPageStatus } from '../../../errors/http-error-page-contract.ts';
import type { EcoPagesAppConfig } from '../../../config/internal-types.ts';
import type { RouteMatch } from '../../../router/server/route-registry.ts';
import { requireAppRuntime } from '../../../utils/app-runtime.ts';
import { RouteRendererFactory, type StaticGenerationRendererResolver } from '../../../route-renderer/route-renderer.ts';
import { RouteRegistry } from '../../../router/server/route-registry.ts';
import { MemoryCacheStore } from '../../../page-cache/memory-cache-store.ts';
import { PageCacheService } from '../../../page-cache/page-cache-service.ts';
import { HttpError } from '../../../errors/http-error.ts';
import { appLogger } from '../../../global/app-logger.ts';
import { FileSystemServerResponseFactory } from './fs-server-response-factory.ts';
import { FileSystemResponseMatcher } from './fs-server-response-matcher.ts';
import { DEV_PAGE_REFETCH_HEADER } from './dev-html.ts';
import { FINISHED_HTML_HEADER } from '../../../route-renderer/orchestration/streaming/finished-html-header.ts';
import { createMiddleware } from '../../../middleware/create-middleware.ts';
import type { FileRouteMiddlewareContext } from '../../../types/contracts.ts';
import { attachDevServerGraph } from '../../../build/server/dev-server-graph.test-helpers.ts';

const appDir = copyFixtureApp();
afterAll(() => {
	rmSync(appDir, { recursive: true, force: true });
});

const appConfig = await createFixtureAppConfig({ rootDir: appDir });
await attachDevServerGraph(appConfig);
const INDEX_TEMPLATE_FILE = path.join(appDir, 'src/pages/index.ts');

for (const integration of appConfig.integrations) {
	await integration.setup({ appConfig, runtime: requireAppRuntime(appConfig) });
}

const router = new RouteRegistry({
	pagesDir: path.join(appConfig.rootDir, appConfig.srcDir, appConfig.pagesDir),
	appConfig,
	origin: appConfig.baseUrl,
	templatesExt: appConfig.templatesExt,
	buildMode: false,
	pageModuleAdapter: {
		loadPageModule: vi.fn(async () => ({})),
	},
});

await router.init();

const routeRendererFactory = new RouteRendererFactory({
	appConfig,
});

function createRouteRendererFactoryWithStub404(
	realFactory: StaticGenerationRendererResolver,
	error404TemplatePath: string,
	options?: { executeError?: Error },
): { factory: StaticGenerationRendererResolver; execute: ReturnType<typeof vi.fn> } {
	const execute = options?.executeError
		? vi.fn(async () => {
				throw options.executeError;
			})
		: vi.fn(async () => ({
				body: '<h1>404 - Page Not Found</h1>',
				metadata: { title: 'Page', description: 'Page description' },
			}));

	const stub404Renderer = {
		execute,
		loadPageModule: vi.fn(async () => ({
			default: () => null,
		})),
	};

	return {
		execute,
		factory: {
			getPageRenderer(filePath: string) {
				if (filePath === error404TemplatePath) {
					return stub404Renderer;
				}

				return realFactory.getPageRenderer(filePath);
			},
			getExplicitViewRenderer: realFactory.getExplicitViewRenderer?.bind(realFactory),
		},
	};
}

function createRouteRendererFactoryWithStub500(
	realFactory: StaticGenerationRendererResolver,
	error500TemplatePath: string,
	options?: { executeError?: Error },
): { factory: StaticGenerationRendererResolver; execute: ReturnType<typeof vi.fn> } {
	const execute = options?.executeError
		? vi.fn(async () => {
				throw options.executeError;
			})
		: vi.fn(async () => ({
				body: '<h1>500 - Internal Server Error</h1>',
				metadata: { title: 'Page', description: 'Page description' },
			}));

	const stub500Renderer = {
		execute,
		loadPageModule: vi.fn(async () => ({
			default: () => null,
		})),
	};

	return {
		execute,
		factory: {
			getPageRenderer(filePath: string) {
				if (filePath === error500TemplatePath) {
					return stub500Renderer;
				}

				return realFactory.getPageRenderer(filePath);
			},
			getExplicitViewRenderer: realFactory.getExplicitViewRenderer?.bind(realFactory),
		},
	};
}

function createRouteRendererFactoryWithThrowingPage(
	realFactory: StaticGenerationRendererResolver,
	pageFilePath: string,
	error: Error | Response,
): StaticGenerationRendererResolver {
	return {
		getPageRenderer(filePath: string) {
			if (filePath === pageFilePath) {
				return {
					execute: vi.fn(async () => {
						throw error;
					}),
					loadPageModule: vi.fn(async () => ({
						default: () => null,
					})),
				};
			}

			return realFactory.getPageRenderer(filePath);
		},
		getExplicitViewRenderer: realFactory.getExplicitViewRenderer?.bind(realFactory),
	};
}

function createRouteRendererFactoryWithMissing404Template(
	error404TemplatePath: string,
): StaticGenerationRendererResolver {
	return {
		getPageRenderer(filePath: string) {
			if (filePath === error404TemplatePath) {
				throw new Error('404 template not found');
			}

			throw new Error(`Unexpected page renderer request: ${filePath}`);
		},
		getExplicitViewRenderer: () => null,
	};
}

function createRouteRendererFactoryWithMissing500Template(
	realFactory: StaticGenerationRendererResolver,
	error500TemplatePath: string,
): StaticGenerationRendererResolver {
	return {
		getPageRenderer(filePath: string) {
			if (filePath === error500TemplatePath) {
				throw new Error('500 template not found');
			}

			return realFactory.getPageRenderer(filePath);
		},
		getExplicitViewRenderer: realFactory.getExplicitViewRenderer.bind(realFactory),
	};
}

function withErrorPageTemplatePaths(
	config: EcoPagesAppConfig,
	overrides: Partial<Record<HttpErrorPageStatus, string>>,
): EcoPagesAppConfig {
	const current = config.absolutePaths.errorPageTemplatePaths;
	const pathFor = (status: HttpErrorPageStatus): string => overrides[status] ?? current?.[status] ?? '';
	const errorPageTemplatePaths: Record<HttpErrorPageStatus, string> = {
		400: pathFor(400),
		401: pathFor(401),
		403: pathFor(403),
		404: pathFor(404),
		409: pathFor(409),
		500: pathFor(500),
	};

	return {
		...config,
		absolutePaths: {
			...config.absolutePaths,
			errorPageTemplatePaths,
			error404TemplatePath: errorPageTemplatePaths[404],
			error500TemplatePath: errorPageTemplatePaths[500],
		},
	};
}

const { factory: routeRendererFactoryForNoMatchTests } = createRouteRendererFactoryWithStub404(
	routeRendererFactory,
	appConfig.absolutePaths.error404TemplatePath,
);

const fileSystemResponseFactory = new FileSystemServerResponseFactory();

describe('FileSystemResponseMatcher', () => {
	describe('without cache service', () => {
		const matcherWithoutCache = new FileSystemResponseMatcher({
			appConfig,
			assetPrefix: appConfig.absolutePaths.distDir,
			router,
			routeRendererFactory: routeRendererFactoryForNoMatchTests,
			fileSystemResponseFactory,
		});

		it('sends a streamed render as it arrives', async () => {
			const stream = new ReadableStream<Uint8Array>({
				start: (controller) => controller.enqueue(new TextEncoder().encode('<main>shell')),
			});
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory: {
					getPageRenderer: () => ({
						execute: async () => ({ body: stream, streamed: true, cacheStrategy: 'dynamic' }),
						loadPageModule: async () => ({ default: Object.assign(() => '', { cache: 'dynamic' }) }),
					}),
					getExplicitViewRenderer: () => null,
				} as unknown as StaticGenerationRendererResolver,
				fileSystemResponseFactory,
			});

			const response = await matcher.handleMatch({
				requestedPathname: '/report',
				templateRoute: { role: 'page', kind: 'exact', pathname: '/report', filePath: INDEX_TEMPLATE_FILE },
				params: {},
				query: {},
			});
			const reader = response.body!.getReader();

			expect(new TextDecoder().decode((await reader.read()).value)).toBe('<main>shell');
			await reader.cancel();
		});

		it.each([
			['a Page that streams', true, FINISHED_HTML_HEADER],
			['any other Dynamic Page', false, null],
		])('names the header that asks for finished HTML in Vary for %s', async (_name, stream, vary) => {
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory: {
					getPageRenderer: () => ({
						execute: async () => ({ body: '<main>finished</main>', cacheStrategy: 'dynamic' }),
						loadPageModule: async () => ({
							default: Object.assign(() => '', { cache: 'dynamic', stream }),
						}),
					}),
					getExplicitViewRenderer: () => null,
				} as unknown as StaticGenerationRendererResolver,
				fileSystemResponseFactory,
			});

			const response = await matcher.handleMatch({
				requestedPathname: '/report',
				templateRoute: { role: 'page', kind: 'exact', pathname: '/report', filePath: INDEX_TEMPLATE_FILE },
				params: {},
				query: {},
			});

			expect(response.headers.get('Vary')).toBe(vary);
		});

		it('should return custom 404 page for unmatched request URL', async () => {
			const requestUrl = `/${APP_TEST_ROUTES.nonExistentFile}`;
			const response = await matcherWithoutCache.handleNoMatch(requestUrl);
			const body = await response.text();
			expect(body).toContain('<h1>404 - Page Not Found</h1>');
		});

		it('should handle match with disabled cache headers', async () => {
			const match: RouteMatch = {
				requestedPathname: APP_TEST_ROUTES.index,
				templateRoute: {
					role: 'page',
					kind: 'exact',
					pathname: APP_TEST_ROUTES.index,
					filePath: INDEX_TEMPLATE_FILE,
				},
				params: {},
				query: {},
			};
			const response = await matcherWithoutCache.handleMatch(match);
			expect(response.headers.get('Content-Type')).toBe('text/html');
			expect(response.headers.get('X-Cache')).toBe('DISABLED');
			expect(response.headers.get('Cache-Control')).toBe('no-store, must-revalidate');
		});
	});

	describe('with cache service', () => {
		const cacheService = new PageCacheService({
			store: new MemoryCacheStore(),
			enabled: true,
		});

		const matcherWithCache = new FileSystemResponseMatcher({
			appConfig,
			assetPrefix: appConfig.absolutePaths.distDir,
			router,
			routeRendererFactory,
			fileSystemResponseFactory,
			cacheService,
			defaultCacheStrategy: 'static',
		});

		it('should return X-Cache header on first request (MISS)', async () => {
			const match: RouteMatch = {
				requestedPathname: '/cache-test-miss',
				templateRoute: {
					role: 'page',
					kind: 'exact',
					pathname: '/cache-test-miss',
					filePath: INDEX_TEMPLATE_FILE,
				},
				params: {},
				query: {},
			};
			const response = await matcherWithCache.handleMatch(match);
			expect(response.headers.get('X-Cache')).toBe('MISS');
			expect(response.headers.get('Cache-Control')).toBe('public, max-age=0, must-revalidate');
			expect(response.headers.get('ETag')).toMatch(/^"[a-f0-9]{16}"$/);
		});

		it('should return X-Cache HIT on second request to same path', async () => {
			const uniquePath = `/cache-test-hit-${Date.now()}`;
			const match: RouteMatch = {
				requestedPathname: uniquePath,
				templateRoute: {
					role: 'page',
					kind: 'exact',
					pathname: uniquePath,
					filePath: INDEX_TEMPLATE_FILE,
				},
				params: {},
				query: {},
			};

			const response1 = await matcherWithCache.handleMatch(match);
			const response2 = await matcherWithCache.handleMatch(match);

			expect(response1.headers.get('X-Cache')).toBe('MISS');
			expect(response2.headers.get('X-Cache')).toBe('HIT');
		});

		it('renders a page refetched after a hot update in dev, past the page cache, and ignores the request elsewhere', async () => {
			const createMatcher = (watchMode: boolean) =>
				new FileSystemResponseMatcher({
					appConfig,
					assetPrefix: appConfig.absolutePaths.distDir,
					router,
					routeRendererFactory,
					fileSystemResponseFactory,
					watchMode,
					cacheService: new PageCacheService({ store: new MemoryCacheStore(), enabled: true }),
					defaultCacheStrategy: 'static',
				});
			const uniquePath = `/cache-test-refetch-${Date.now()}`;
			const match: RouteMatch = {
				requestedPathname: uniquePath,
				templateRoute: { role: 'page', kind: 'exact', pathname: uniquePath, filePath: INDEX_TEMPLATE_FILE },
				params: {},
				query: {},
			};
			const refetch = () =>
				new Request(`http://localhost${uniquePath}`, { headers: { [DEV_PAGE_REFETCH_HEADER]: '1' } });

			const dev = createMatcher(true);
			expect((await dev.handleMatch(match)).headers.get('X-Cache')).toBe('MISS');
			expect((await dev.handleMatch(match, refetch())).headers.get('X-Cache')).toBe('DISABLED');
			expect((await dev.handleMatch(match)).headers.get('X-Cache')).toBe('HIT');

			const production = createMatcher(false);
			expect((await production.handleMatch(match)).headers.get('X-Cache')).toBe('MISS');
			expect((await production.handleMatch(match, refetch())).headers.get('X-Cache')).toBe('HIT');
		});

		it('returns 304 when If-None-Match matches the static HTML ETag', async () => {
			const uniquePath = `/cache-test-etag-${Date.now()}`;
			const match: RouteMatch = {
				requestedPathname: uniquePath,
				templateRoute: {
					role: 'page',
					kind: 'exact',
					pathname: uniquePath,
					filePath: INDEX_TEMPLATE_FILE,
				},
				params: {},
				query: {},
			};

			const first = await matcherWithCache.handleMatch(match);
			const etag = first.headers.get('ETag');
			expect(etag).toMatch(/^"[a-f0-9]{16}"$/);

			const notModified = await matcherWithCache.handleMatch(
				match,
				new Request(`http://localhost${uniquePath}`, { headers: { 'If-None-Match': etag ?? '' } }),
			);

			expect(notModified.status).toBe(304);
			expect(await notModified.text()).toBe('');
		});

		it('should cache different paths separately', async () => {
			const match1: RouteMatch = {
				requestedPathname: '/path-a',
				templateRoute: {
					role: 'page',
					kind: 'exact',
					pathname: '/path-a',
					filePath: INDEX_TEMPLATE_FILE,
				},
				params: {},
				query: {},
			};
			const match2: RouteMatch = {
				requestedPathname: '/path-b',
				templateRoute: {
					role: 'page',
					kind: 'exact',
					pathname: '/path-b',
					filePath: INDEX_TEMPLATE_FILE,
				},
				params: {},
				query: {},
			};

			const response1 = await matcherWithCache.handleMatch(match1);
			const response2 = await matcherWithCache.handleMatch(match2);

			expect(response1.headers.get('X-Cache')).toBe('MISS');
			expect(response2.headers.get('X-Cache')).toBe('MISS');
		});

		it('should include query params in cache key', async () => {
			const basePath = `/search-${Date.now()}`;
			const matchWithQuery: RouteMatch = {
				requestedPathname: basePath,
				templateRoute: {
					role: 'page',
					kind: 'exact',
					pathname: basePath,
					filePath: INDEX_TEMPLATE_FILE,
				},
				params: {},
				query: { q: 'test' },
			};
			const matchWithDifferentQuery: RouteMatch = {
				requestedPathname: basePath,
				templateRoute: {
					role: 'page',
					kind: 'exact',
					pathname: basePath,
					filePath: INDEX_TEMPLATE_FILE,
				},
				params: {},
				query: { q: 'other' },
			};

			const firstCall = await matcherWithCache.handleMatch(matchWithQuery);
			const response1 = await matcherWithCache.handleMatch(matchWithQuery);
			const response2 = await matcherWithCache.handleMatch(matchWithDifferentQuery);

			expect(firstCall.headers.get('X-Cache')).toBe('MISS');
			expect(response1.headers.get('X-Cache')).toBe('HIT');
			expect(response2.headers.get('X-Cache')).toBe('MISS');
		});
	});

	describe('with dynamic cache strategy', () => {
		const cacheService = new PageCacheService({
			store: new MemoryCacheStore(),
			enabled: true,
		});

		const dynamicMatcher = new FileSystemResponseMatcher({
			appConfig,
			assetPrefix: appConfig.absolutePaths.distDir,
			router,
			routeRendererFactory,
			fileSystemResponseFactory,
			cacheService,
			defaultCacheStrategy: 'dynamic',
		});

		it('should bypass cache entirely for dynamic strategy', async () => {
			const match: RouteMatch = {
				requestedPathname: '/dynamic-page',
				templateRoute: {
					role: 'page',
					kind: 'exact',
					pathname: '/dynamic-page',
					filePath: INDEX_TEMPLATE_FILE,
				},
				params: {},
				query: {},
			};

			const response1 = await dynamicMatcher.handleMatch(match);
			const response2 = await dynamicMatcher.handleMatch(match);

			expect(response1.headers.get('X-Cache')).toBe('DISABLED');
			expect(response2.headers.get('X-Cache')).toBe('DISABLED');
			expect(response1.headers.get('Cache-Control')).toBe('no-store, must-revalidate');
		});
	});

	describe('handleNoMatch content type behavior', () => {
		const matcher = new FileSystemResponseMatcher({
			appConfig,
			assetPrefix: appConfig.absolutePaths.distDir,
			router,
			routeRendererFactory: routeRendererFactoryForNoMatchTests,
			fileSystemResponseFactory,
		});

		it('should return custom 404 page for known extension like .html', async () => {
			const response = await matcher.handleNoMatch('/non-existent-page.html');
			const body = await response.text();
			expect(body).toContain('<h1>404 - Page Not Found</h1>');
		});

		it('should return custom 404 page for page requests without extension', async () => {
			const response = await matcher.handleNoMatch('/non-existent-page');
			const body = await response.text();
			expect(body).toContain('<h1>404 - Page Not Found</h1>');
		});

		it('should return custom 404 page for unknown extensions', async () => {
			const response = await matcher.handleNoMatch('/page.xyz');
			const body = await response.text();
			expect(body).toContain('<h1>404 - Page Not Found</h1>');
		});

		it('should return custom 404 page for trailing dot', async () => {
			const response = await matcher.handleNoMatch('/page.');
			const body = await response.text();
			expect(body).toContain('<h1>404 - Page Not Found</h1>');
		});

		it('should serve text/plain files from disk', async () => {
			mkdirSync(appConfig.absolutePaths.distDir, { recursive: true });
			writeFileSync(path.join(appConfig.absolutePaths.distDir, 'robots.txt'), 'robots');
			const response = await matcher.handleNoMatch('/robots.txt');
			expect(response.headers.get('Content-Type')).toBe('text/plain');
			expect(await response.text()).toBe('robots');
		});

		it('should return custom 404 page for non-existent static files', async () => {
			const response = await matcher.handleNoMatch('/non-existent.txt');
			const body = await response.text();
			expect(body).toContain('<h1>404 - Page Not Found</h1>');
		});
	});

	describe('error taxonomy', () => {
		it('should return custom HTML 404 when a matched route throws HttpError.NotFound', async () => {
			const throwingFactory = createRouteRendererFactoryWithThrowingPage(
				routeRendererFactory,
				INDEX_TEMPLATE_FILE,
				HttpError.NotFound('Unknown content entry'),
			);
			const { factory: factoryWithStub404, execute: execute404 } = createRouteRendererFactoryWithStub404(
				throwingFactory,
				appConfig.absolutePaths.error404TemplatePath,
			);
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory: factoryWithStub404,
				fileSystemResponseFactory,
			});
			const match: RouteMatch = {
				requestedPathname: APP_TEST_ROUTES.index,
				templateRoute: {
					role: 'page',
					kind: 'exact',
					pathname: APP_TEST_ROUTES.index,
					filePath: INDEX_TEMPLATE_FILE,
				},
				params: {},
				query: {},
			};

			const response = await matcher.handleMatch(match);

			expect(response.status).toBe(404);
			expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
			expect(await response.text()).toContain('<h1>404 - Page Not Found</h1>');
			expect(execute404).toHaveBeenCalledWith({
				file: appConfig.absolutePaths.error404TemplatePath,
				props: {
					status: 404,
					message: 'Unknown content entry',
				},
				locals: {},
			});
		});

		it('should not log a server error when a matched route throws HttpError.NotFound', async () => {
			const errorSpy = vi.spyOn(appLogger, 'error').mockReturnValue(appLogger);
			const throwingFactory = createRouteRendererFactoryWithThrowingPage(
				routeRendererFactory,
				INDEX_TEMPLATE_FILE,
				HttpError.NotFound('Unknown content entry'),
			);
			const { factory: factoryWithStub404 } = createRouteRendererFactoryWithStub404(
				throwingFactory,
				appConfig.absolutePaths.error404TemplatePath,
			);
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory: factoryWithStub404,
				fileSystemResponseFactory,
			});
			const match: RouteMatch = {
				requestedPathname: APP_TEST_ROUTES.index,
				templateRoute: {
					role: 'page',
					kind: 'exact',
					pathname: APP_TEST_ROUTES.index,
					filePath: INDEX_TEMPLATE_FILE,
				},
				params: {},
				query: {},
			};

			try {
				const response = await matcher.handleMatch(match);
				expect(response.status).toBe(404);
				expect(errorSpy).not.toHaveBeenCalled();
			} finally {
				errorSpy.mockRestore();
			}
		});

		it('should render HTML 404 from renderServerError when the failure is HttpError.NotFound', async () => {
			const { factory: factoryWithStub404, execute: execute404 } = createRouteRendererFactoryWithStub404(
				routeRendererFactory,
				appConfig.absolutePaths.error404TemplatePath,
			);
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory: factoryWithStub404,
				fileSystemResponseFactory,
			});

			const response = await matcher.renderServerError('/posts/missing', HttpError.NotFound('Post not found'));

			expect(response.status).toBe(404);
			expect(await response.text()).toContain('<h1>404 - Page Not Found</h1>');
			expect(execute404).toHaveBeenCalled();
		});

		it('should preserve HttpError 502 on the server-error page', async () => {
			const { factory: factoryWithStub500, execute } = createRouteRendererFactoryWithStub500(
				routeRendererFactory,
				appConfig.absolutePaths.error500TemplatePath,
			);
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory: factoryWithStub500,
				fileSystemResponseFactory,
			});

			const response = await matcher.renderServerError('/upstream', new HttpError(502, 'Bad Gateway'));

			expect(response.status).toBe(502);
			expect(response.statusText).toBe('502');
			expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
			expect(await response.text()).toContain('<h1>500 - Internal Server Error</h1>');
			expect(execute).toHaveBeenCalledWith({
				file: appConfig.absolutePaths.error500TemplatePath,
				props: {
					status: 502,
				},
				locals: {},
			});
		});

		it('should preserve HttpError 502 when the server-error page falls back to the built-in document', async () => {
			const { factory: factoryWithThrowing500 } = createRouteRendererFactoryWithStub500(
				routeRendererFactory,
				appConfig.absolutePaths.error500TemplatePath,
				{ executeError: new Error('500 template render failed') },
			);
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory: factoryWithThrowing500,
				fileSystemResponseFactory,
			});

			const response = await matcher.renderServerError('/upstream', new HttpError(502, 'Bad Gateway'));
			const body = await response.text();

			expect(response.status).toBe(502);
			expect(body).toContain('ERROR 502');
			expect(body).toContain('eco-error-page__title">Something went wrong</h1>');
			expect(body).toContain('eco-error-page--server-error');
		});

		it.each([200, 700])('should normalize invalid HttpError status %s to HTML 500', async (status) => {
			const errorSpy = vi.spyOn(appLogger, 'error').mockReturnValue(appLogger);
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory,
				fileSystemResponseFactory,
			});

			try {
				const response = await matcher.renderServerError(
					'/invalid-status',
					new HttpError(status, 'Invalid status'),
				);

				expect(response.status).toBe(500);
				expect(await response.text()).toContain('<h1>500 - Internal Server Error</h1>');
			} finally {
				errorSpy.mockRestore();
			}
		});

		it('should render HTML 500 from renderServerError when the failure is a generic Error', async () => {
			const { factory: factoryWithStub500 } = createRouteRendererFactoryWithStub500(
				routeRendererFactory,
				appConfig.absolutePaths.error500TemplatePath,
			);
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory: factoryWithStub500,
				fileSystemResponseFactory,
			});

			const response = await matcher.renderServerError('/boom', new Error('Intentional server error'));

			expect(response.status).toBe(500);
			expect(await response.text()).toContain('<h1>500 - Internal Server Error</h1>');
		});

		it.each([
			['BadRequest', HttpError.BadRequest('Bad payload'), 400, 'Bad Request'],
			['Unauthorized', HttpError.Unauthorized('Login required'), 401, 'Unauthorized'],
			['Forbidden', HttpError.Forbidden('Admin only'), 403, 'Forbidden'],
			['Conflict', HttpError.Conflict('Already exists'), 409, 'Conflict'],
		] as const)('should preserve HttpError.%s as HTML %s', async (_name, error, status, title) => {
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory,
				fileSystemResponseFactory,
			});

			const response = await matcher.renderServerError('/protected', error);

			expect(response.status).toBe(status);
			expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
			expect(await response.text()).toContain(`eco-error-page__title">${title}</h1>`);
		});

		it('should not log a server error when a matched route throws HttpError.Forbidden', async () => {
			const errorSpy = vi.spyOn(appLogger, 'error').mockReturnValue(appLogger);
			const throwingFactory = createRouteRendererFactoryWithThrowingPage(
				routeRendererFactory,
				INDEX_TEMPLATE_FILE,
				HttpError.Forbidden('Admin only'),
			);
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory: throwingFactory,
				fileSystemResponseFactory,
			});
			const match: RouteMatch = {
				requestedPathname: APP_TEST_ROUTES.index,
				templateRoute: {
					role: 'page',
					kind: 'exact',
					pathname: APP_TEST_ROUTES.index,
					filePath: INDEX_TEMPLATE_FILE,
				},
				params: {},
				query: {},
			};

			try {
				const response = await matcher.handleMatch(match);
				expect(response.status).toBe(403);
				expect(errorSpy).not.toHaveBeenCalled();
			} finally {
				errorSpy.mockRestore();
			}
		});

		it('should return custom HTML 500 when a matched route render throws', async () => {
			const renderError = new Error('page render failed');
			const throwingFactory = createRouteRendererFactoryWithThrowingPage(
				routeRendererFactory,
				INDEX_TEMPLATE_FILE,
				renderError,
			);
			const { factory: factoryWithStub500 } = createRouteRendererFactoryWithStub500(
				throwingFactory,
				appConfig.absolutePaths.error500TemplatePath,
			);
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory: factoryWithStub500,
				fileSystemResponseFactory,
			});
			const match: RouteMatch = {
				requestedPathname: APP_TEST_ROUTES.index,
				templateRoute: {
					role: 'page',
					kind: 'exact',
					pathname: APP_TEST_ROUTES.index,
					filePath: INDEX_TEMPLATE_FILE,
				},
				params: {},
				query: {},
			};

			const response = await matcher.handleMatch(match);

			expect(response.status).toBe(500);
			expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
			expect(await response.text()).toContain('<h1>500 - Internal Server Error</h1>');
		});

		it.each(['not found', 'failure'])('redirects when the error page for a %s does', async (kind) => {
			const throwingFactory = createRouteRendererFactoryWithThrowingPage(
				routeRendererFactory,
				INDEX_TEMPLATE_FILE,
				kind === 'failure' ? new Error('page render failed') : HttpError.NotFound(),
			);
			const { error404TemplatePath, error500TemplatePath } = appConfig.absolutePaths;
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory: createRouteRendererFactoryWithThrowingPage(
					throwingFactory,
					kind === 'failure' ? error500TemplatePath : error404TemplatePath,
					new Response(null, { status: 307, headers: { Location: '/help' } }),
				),
				fileSystemResponseFactory,
			});
			const errorSpy = vi.spyOn(appLogger, 'error').mockReturnValue(appLogger);
			const response = await matcher.handleMatch({
				requestedPathname: APP_TEST_ROUTES.index,
				templateRoute: {
					role: 'page',
					kind: 'exact',
					pathname: APP_TEST_ROUTES.index,
					filePath: INDEX_TEMPLATE_FILE,
				},
				params: {},
				query: {},
			});
			errorSpy.mockRestore();
			expect(response.status).toBe(307);
			expect(response.headers.get('Location')).toBe('/help');
		});

		it('should log the stack of the original error wrapped by a render failure', async () => {
			const errorSpy = vi.spyOn(appLogger, 'error').mockReturnValue(appLogger);
			const original = new Error('page render failed');
			const renderError = HttpError.InternalServerError('Error rendering page: page render failed', {
				cause: original,
			});
			const throwingFactory = createRouteRendererFactoryWithThrowingPage(
				routeRendererFactory,
				INDEX_TEMPLATE_FILE,
				renderError,
			);
			const { factory: factoryWithStub500 } = createRouteRendererFactoryWithStub500(
				throwingFactory,
				appConfig.absolutePaths.error500TemplatePath,
			);
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory: factoryWithStub500,
				fileSystemResponseFactory,
			});

			try {
				await matcher.handleMatch({
					requestedPathname: APP_TEST_ROUTES.index,
					templateRoute: {
						role: 'page',
						kind: 'exact',
						pathname: APP_TEST_ROUTES.index,
						filePath: INDEX_TEMPLATE_FILE,
					},
					params: {},
					query: {},
				});
				expect(errorSpy).toHaveBeenCalledWith(
					expect.any(String),
					expect.stringContaining(`Caused by: ${original.stack}`),
				);
			} finally {
				errorSpy.mockRestore();
			}
		});

		it('should log a server error when a matched route render throws', async () => {
			const errorSpy = vi.spyOn(appLogger, 'error').mockReturnValue(appLogger);
			const renderError = new Error('page render failed');
			const throwingFactory = createRouteRendererFactoryWithThrowingPage(
				routeRendererFactory,
				INDEX_TEMPLATE_FILE,
				renderError,
			);
			const { factory: factoryWithStub500 } = createRouteRendererFactoryWithStub500(
				throwingFactory,
				appConfig.absolutePaths.error500TemplatePath,
			);
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory: factoryWithStub500,
				fileSystemResponseFactory,
			});
			const match: RouteMatch = {
				requestedPathname: APP_TEST_ROUTES.index,
				templateRoute: {
					role: 'page',
					kind: 'exact',
					pathname: APP_TEST_ROUTES.index,
					filePath: INDEX_TEMPLATE_FILE,
				},
				params: {},
				query: {},
			};

			try {
				const response = await matcher.handleMatch(match);
				expect(response.status).toBe(500);
				expect(errorSpy).toHaveBeenCalled();
			} finally {
				errorSpy.mockRestore();
			}
		});

		it('should pass message and stack to the custom 500 page in development', async () => {
			vi.stubEnv('NODE_ENV', 'development');

			const renderError = new Error('page render failed');
			const throwingFactory = createRouteRendererFactoryWithThrowingPage(
				routeRendererFactory,
				INDEX_TEMPLATE_FILE,
				renderError,
			);
			const { factory: factoryWithStub500, execute } = createRouteRendererFactoryWithStub500(
				throwingFactory,
				appConfig.absolutePaths.error500TemplatePath,
			);
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory: factoryWithStub500,
				fileSystemResponseFactory,
			});
			const match: RouteMatch = {
				requestedPathname: APP_TEST_ROUTES.index,
				templateRoute: {
					role: 'page',
					kind: 'exact',
					pathname: APP_TEST_ROUTES.index,
					filePath: INDEX_TEMPLATE_FILE,
				},
				params: {},
				query: {},
			};

			await matcher.handleMatch(match);

			expect(execute).toHaveBeenCalledWith({
				file: appConfig.absolutePaths.error500TemplatePath,
				props: {
					status: 500,
					message: 'page render failed',
					stack: renderError.stack,
				},
				locals: {},
			});
		});

		it('should omit error details from the custom 500 page in production', async () => {
			vi.stubEnv('NODE_ENV', 'production');

			const renderError = new Error('page render failed');
			const throwingFactory = createRouteRendererFactoryWithThrowingPage(
				routeRendererFactory,
				INDEX_TEMPLATE_FILE,
				renderError,
			);
			const { factory: factoryWithStub500, execute } = createRouteRendererFactoryWithStub500(
				throwingFactory,
				appConfig.absolutePaths.error500TemplatePath,
			);
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory: factoryWithStub500,
				fileSystemResponseFactory,
			});
			const match: RouteMatch = {
				requestedPathname: APP_TEST_ROUTES.index,
				templateRoute: {
					role: 'page',
					kind: 'exact',
					pathname: APP_TEST_ROUTES.index,
					filePath: INDEX_TEMPLATE_FILE,
				},
				params: {},
				query: {},
			};

			await matcher.handleMatch(match);

			expect(execute).toHaveBeenCalledWith({
				file: appConfig.absolutePaths.error500TemplatePath,
				props: {
					status: 500,
				},
				locals: {},
			});
		});

		it('should return the built-in HTML 500 when a matched route throws and the custom 500 template is missing', async () => {
			const renderError = new Error('page render failed');
			const throwingFactory = createRouteRendererFactoryWithThrowingPage(
				routeRendererFactory,
				INDEX_TEMPLATE_FILE,
				renderError,
			);
			const factoryWithout500 = createRouteRendererFactoryWithMissing500Template(
				throwingFactory,
				appConfig.absolutePaths.error500TemplatePath,
			);
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory: factoryWithout500,
				fileSystemResponseFactory,
			});
			const match: RouteMatch = {
				requestedPathname: APP_TEST_ROUTES.index,
				templateRoute: {
					role: 'page',
					kind: 'exact',
					pathname: APP_TEST_ROUTES.index,
					filePath: INDEX_TEMPLATE_FILE,
				},
				params: {},
				query: {},
			};

			const response = await matcher.handleMatch(match);

			expect(response.status).toBe(500);
			expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
			expect(await response.text()).toContain('eco-error-page__title">Something went wrong</h1>');
		});

		it('should fall back to the built-in HTML 500 when the custom 500 template render throws', async () => {
			const renderError = new Error('page render failed');
			const templateError = new Error('500 template render failed');
			const throwingFactory = createRouteRendererFactoryWithThrowingPage(
				routeRendererFactory,
				INDEX_TEMPLATE_FILE,
				renderError,
			);
			const { factory: factoryWithThrowing500 } = createRouteRendererFactoryWithStub500(
				throwingFactory,
				appConfig.absolutePaths.error500TemplatePath,
				{ executeError: templateError },
			);
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory: factoryWithThrowing500,
				fileSystemResponseFactory,
			});
			const match: RouteMatch = {
				requestedPathname: APP_TEST_ROUTES.index,
				templateRoute: {
					role: 'page',
					kind: 'exact',
					pathname: APP_TEST_ROUTES.index,
					filePath: INDEX_TEMPLATE_FILE,
				},
				params: {},
				query: {},
			};

			const response = await matcher.handleMatch(match);

			expect(response.status).toBe(500);
			expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
			expect(await response.text()).toContain('eco-error-page__title">Something went wrong</h1>');
		});

		it('should return custom HTML 500 when the custom 404 template render throws', async () => {
			const templateError = new Error('404 template render failed');
			const { factory: throwing404Factory } = createRouteRendererFactoryWithStub404(
				routeRendererFactory,
				appConfig.absolutePaths.error404TemplatePath,
				{ executeError: templateError },
			);
			const { factory: factoryWithStub500 } = createRouteRendererFactoryWithStub500(
				throwing404Factory,
				appConfig.absolutePaths.error500TemplatePath,
			);
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory: factoryWithStub500,
				fileSystemResponseFactory,
			});

			const response = await matcher.handleNoMatch('/missing-page');

			expect(response.status).toBe(500);
			expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
			expect(await response.text()).toContain('<h1>500 - Internal Server Error</h1>');
		});

		it('should render registered error views when filesystem pages are absent', async () => {
			const appConfigWithoutErrorPages = withErrorPageTemplatePaths(appConfig, {
				404: path.join(appConfig.rootDir, 'missing-404.ts'),
				500: path.join(appConfig.rootDir, 'missing-500.ts'),
			});
			const renderToResponse = vi.fn(
				async (_view, props, context) =>
					new Response(`<h1>${context.status} ${props.message ?? 'registered'}</h1>`),
			);
			const view = Object.assign(() => null, {
				config: { identity: { integration: 'fixture', file: '/src/views/error.tsx' } },
			});
			const routeRendererFactory = {
				getPageRenderer: vi.fn(),
				getExplicitViewRenderer: vi.fn(() => ({
					renderExplicitView: renderToResponse,
					executeExplicitView: vi.fn(),
				})),
			};
			const matcher = new FileSystemResponseMatcher({
				appConfig: appConfigWithoutErrorPages,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory,
				errorPageLoaders: {
					notFound: async () => ({ default: view as never }),
					serverError: async () => ({ default: view as never }),
				},
				fileSystemResponseFactory,
			});

			const notFoundResponse = await matcher.handleNoMatch('/missing-page');
			expect(notFoundResponse.status).toBe(404);
			expect(await notFoundResponse.text()).toContain('404 registered');

			const throwingPageFactory = createRouteRendererFactoryWithThrowingPage(
				routeRendererFactory,
				INDEX_TEMPLATE_FILE,
				new Error('page failed'),
			);
			const failingMatcher = new FileSystemResponseMatcher({
				appConfig: appConfigWithoutErrorPages,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory: throwingPageFactory,
				errorPageLoaders: {
					notFound: async () => {
						throw new Error('not-found view failed');
					},
					serverError: async () => ({ default: view as never }),
				},
				fileSystemResponseFactory,
			});
			const match: RouteMatch = {
				requestedPathname: APP_TEST_ROUTES.index,
				templateRoute: {
					kind: 'exact',
					role: 'page',
					pathname: APP_TEST_ROUTES.index,
					filePath: INDEX_TEMPLATE_FILE,
				},
				params: {},
				query: {},
			};

			const serverErrorResponse = await failingMatcher.handleMatch(match);
			expect(serverErrorResponse.status).toBe(500);
			expect(await serverErrorResponse.text()).toContain('500 registered');
		});

		it('should fall back to default 404 when the custom 404 template cannot be resolved', async () => {
			const appConfigWithout404Template = withErrorPageTemplatePaths(appConfig, {
				404: path.join(appConfig.rootDir, 'missing-404.ts'),
			});
			const missing404Factory = createRouteRendererFactoryWithMissing404Template(
				appConfigWithout404Template.absolutePaths.error404TemplatePath,
			);
			const matcher = new FileSystemResponseMatcher({
				appConfig: appConfigWithout404Template,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory: missing404Factory,
				fileSystemResponseFactory,
			});

			const response = await matcher.handleNoMatch('/missing-page');

			expect(response.status).toBe(404);
			expect(await response.text()).toContain('eco-error-page__title">Not Found</h1>');
		});
	});

	describe('props hook', () => {
		const hookLog = path.join(appDir, 'props-hook.log');
		const recordLine = `const record = (hook, value) => appendFileSync(${JSON.stringify(hookLog)}, \`\${JSON.stringify({ hook, value })}\\n\`);`;
		/** What the fixture Pages recorded for `hook`, in order. */
		function recorded(hook: string): unknown[] {
			if (!existsSync(hookLog)) return [];
			return readFileSync(hookLog, 'utf8')
				.split('\n')
				.filter(Boolean)
				.map((line) => JSON.parse(line) as { hook: string; value: unknown })
				.filter((entry) => entry.hook === hook)
				.map((entry) => entry.value);
		}
		const requestPropsFile = path.join(appDir, 'src/pages/request-props/[slug].ts');
		const staticPropsFile = path.join(appDir, 'src/pages/static-props.ts');
		mkdirSync(path.dirname(requestPropsFile), { recursive: true });
		writeFileSync(
			requestPropsFile,
			[
				"import { appendFileSync } from 'node:fs';",
				"import { createMiddleware, eco } from '@ecopages/core';",
				'',
				recordLine,
				'',
				"const session = createMiddleware((_ctx, next) => next({ session: { userId: 'u1', token: 'tok-secret' } }));",
				'',
				'export default eco.page({',
				"	cache: 'dynamic',",
				'	middleware: [session],',
				'	props: async ({ request, params, query, locals }) => {',
				"		record('request-props', {",
				'			url: request.url,',
				'			params,',
				'			query,',
				'			userId: locals.session.userId,',
				'		});',
				'		return { userId: locals.session.userId, slug: String(params.slug) };',
				'	},',
				'	render: (props) => {',
				"		record('render', Object.keys(props).sort());",
				'		return `<p data-user="${props.userId}">${props.slug}</p>`;',
				'	},',
				'});',
				'',
			].join('\n'),
		);
		const guardedFile = path.join(appDir, 'src/pages/guarded.ts');
		writeFileSync(
			guardedFile,
			[
				"import { appendFileSync } from 'node:fs';",
				"import { createGuard, eco } from '@ecopages/core';",
				"import { HttpError } from '@ecopages/core/errors';",
				'',
				recordLine,
				'',
				'const guard = createGuard((ctx, next) => {',
				"	const refuse = ctx.request.headers.get('x-refuse');",
				"	if (refuse === '401') throw HttpError.Unauthorized();",
				"	if (refuse === '403') return new Response(null, { status: 403 });",
				'	return next();',
				'});',
				'',
				'export default eco.page({',
				"	cache: 'dynamic',",
				'	middleware: [guard],',
				"	props: async () => (record('props', true), {}),",
				"	render: () => (record('render', true), '<p>guarded</p>'),",
				'});',
				'',
			].join('\n'),
		);
		writeFileSync(
			staticPropsFile,
			[
				"import { appendFileSync } from 'node:fs';",
				"import { eco } from '@ecopages/core';",
				'',
				recordLine,
				'',
				'export default eco.page({',
				'	props: async (context) => {',
				"		record('static-props', Object.keys(context).sort());",
				"		return { label: 'static' };",
				'	},',
				'	render: (props) => {',
				"		record('render', Object.keys(props).sort());",
				'		return `<p>${props.label}</p>`;',
				'	},',
				'});',
				'',
			].join('\n'),
		);

		it.each([401, 403])('answers with the %i of a guard and runs neither props nor render', async (status) => {
			rmSync(hookLog, { force: true });
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory,
				fileSystemResponseFactory,
			});
			const match: RouteMatch = {
				requestedPathname: '/guarded',
				templateRoute: { role: 'page', kind: 'exact', pathname: '/guarded', filePath: guardedFile },
				params: {},
				query: {},
			};
			const open = (refuse: string) =>
				matcher.handleMatch(
					match,
					new Request('http://localhost:3000/guarded', { headers: { 'x-refuse': refuse } }),
				);

			expect((await open(String(status))).status).toBe(status);
			expect([...recorded('props'), ...recorded('render')]).toEqual([]);
			expect((await open('')).status).toBe(200);
			expect([...recorded('props'), ...recorded('render')]).toEqual([true, true]);
		});

		it("gives a Dynamic Page's props the request, Params, Query and Locals, and render only what props returned", async () => {
			rmSync(hookLog, { force: true });
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory,
				fileSystemResponseFactory,
			});
			const match: RouteMatch = {
				requestedPathname: '/request-props/a',
				templateRoute: {
					role: 'page',
					kind: 'dynamic',
					pathname: '/request-props/[slug]',
					filePath: requestPropsFile,
				},
				params: { slug: 'a' },
				query: { tab: 'x' },
			};

			const response = await matcher.handleMatch(
				match,
				new Request('http://localhost:3000/request-props/a?tab=x'),
			);

			const html = await response.text();
			expect(response.status).toBe(200);
			expect(html).toContain('<p data-user="u1">a</p>');
			expect(html).not.toContain('tok-secret');
			expect(recorded('render')).toEqual([['params', 'query', 'slug', 'userId']]);
			expect(recorded('request-props')).toEqual([
				{
					url: 'http://localhost:3000/request-props/a?tab=x',
					params: { slug: 'a' },
					query: { tab: 'x' },
					userId: 'u1',
				},
			]);
		});

		it("gives a Static Page's props the build context only, render no locals, and does not run props on a cache hit", async () => {
			rmSync(hookLog, { force: true });
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory,
				fileSystemResponseFactory,
				cacheService: new PageCacheService({ store: new MemoryCacheStore(), enabled: true }),
				defaultCacheStrategy: 'static',
			});
			const match: RouteMatch = {
				requestedPathname: '/static-props',
				templateRoute: { role: 'page', kind: 'exact', pathname: '/static-props', filePath: staticPropsFile },
				params: {},
				query: {},
			};

			const first = await matcher.handleMatch(match, new Request('http://localhost:3000/static-props'));
			const second = await matcher.handleMatch(match, new Request('http://localhost:3000/static-props'));

			expect(first.headers.get('X-Cache')).toBe('MISS');
			expect(second.headers.get('X-Cache')).toBe('HIT');
			expect(await second.text()).toContain('<p>static</p>');
			expect(recorded('static-props')).toEqual([['appConfig', 'params', 'runtimeOrigin']]);
			expect(recorded('render')).toEqual([['label', 'params', 'query']]);
		});
	});

	describe('cache tags from Params', () => {
		const productFile = path.join(appDir, 'src/pages/tagged-products/[slug].ts');
		const staticTaggedFile = path.join(appDir, 'src/pages/tagged-static.ts');
		const propsTaggedFile = path.join(appDir, 'src/pages/tagged-from-props/[slug].ts');
		mkdirSync(path.dirname(productFile), { recursive: true });
		mkdirSync(path.dirname(propsTaggedFile), { recursive: true });
		writeFileSync(
			productFile,
			[
				"import { eco } from '@ecopages/core';",
				'',
				'export default eco.page({',
				'	cache: ({ params }) => ({ revalidate: 3600, tags: [`product:${params.slug}`] }),',
				'	render: ({ params }) => `<p>${params.slug}</p>`,',
				'});',
				'',
			].join('\n'),
		);
		writeFileSync(
			staticTaggedFile,
			[
				"import { eco } from '@ecopages/core';",
				'',
				'export default eco.page({',
				"	cache: { revalidate: 60, tags: ['static'] },",
				"	render: () => '<p>static</p>',",
				'});',
				'',
			].join('\n'),
		);
		writeFileSync(
			propsTaggedFile,
			[
				"import { eco } from '@ecopages/core';",
				'',
				'export default eco.page({',
				'	props: async ({ params }) => ({ category: `category-of-${params.slug}` }),',
				'	cache: ({ props }) => ({ revalidate: 60, tags: [props.category] }),',
				'	render: ({ category }) => `<p>${category}</p>`,',
				'});',
				'',
			].join('\n'),
		);

		function createMatcher(defaultCacheStrategy: 'static' | 'dynamic' = 'static') {
			const cacheService = new PageCacheService({ store: new MemoryCacheStore(), enabled: true });
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory,
				fileSystemResponseFactory,
				cacheService,
				defaultCacheStrategy,
			});
			return { cacheService, matcher };
		}

		function productMatch(slug: string): RouteMatch {
			return {
				requestedPathname: `/tagged-products/${slug}`,
				templateRoute: {
					role: 'page',
					kind: 'dynamic',
					pathname: '/tagged-products/[slug]',
					filePath: productFile,
				},
				params: { slug },
				query: {},
			};
		}

		async function xCache(matcher: FileSystemResponseMatcher, match: RouteMatch): Promise<string | null> {
			const response = await matcher.handleMatch(match);
			return response.headers.get('X-Cache');
		}

		it('drops only the page whose Params produced the invalidated tag', async () => {
			const { cacheService, matcher } = createMatcher();
			expect(await xCache(matcher, productMatch('a'))).toBe('MISS');
			expect(await xCache(matcher, productMatch('b'))).toBe('MISS');
			expect(await xCache(matcher, productMatch('a'))).toBe('HIT');
			expect(await xCache(matcher, productMatch('b'))).toBe('HIT');

			await cacheService.invalidateByTags(['product:a']);

			expect(await xCache(matcher, productMatch('a'))).toBe('MISS');
			expect(await xCache(matcher, productMatch('b'))).toBe('HIT');
		});

		it('caches a function Page even when the app default strategy is dynamic', async () => {
			const { matcher } = createMatcher('dynamic');
			const response = await matcher.handleMatch(productMatch('a'));
			expect(response.headers.get('X-Cache')).toBe('MISS');
			expect(response.headers.get('Cache-Control')).toBe('public, max-age=0, s-maxage=3600, must-revalidate');
			expect(await xCache(matcher, productMatch('a'))).toBe('HIT');
		});

		it('tags from the props the Page resolved', async () => {
			const { cacheService, matcher } = createMatcher();
			const match = (slug: string): RouteMatch => ({
				requestedPathname: `/tagged-from-props/${slug}`,
				templateRoute: {
					role: 'page',
					kind: 'dynamic',
					pathname: '/tagged-from-props/[slug]',
					filePath: propsTaggedFile,
				},
				params: { slug },
				query: {},
			});
			await matcher.handleMatch(match('a'));
			await matcher.handleMatch(match('b'));

			await cacheService.invalidateByTags(['category-of-a']);

			expect(await xCache(matcher, match('a'))).toBe('MISS');
			expect(await xCache(matcher, match('b'))).toBe('HIT');
		});

		it('keeps a static cache object working', async () => {
			const { cacheService, matcher } = createMatcher();
			const match: RouteMatch = {
				requestedPathname: '/tagged-static',
				templateRoute: { role: 'page', kind: 'exact', pathname: '/tagged-static', filePath: staticTaggedFile },
				params: {},
				query: {},
			};
			expect(await xCache(matcher, match)).toBe('MISS');
			expect(await xCache(matcher, match)).toBe('HIT');

			expect(await cacheService.invalidateByTags(['static'])).toBe(1);

			expect(await xCache(matcher, match)).toBe('MISS');
		});
	});

	describe('error page that is a Dynamic Page with props', () => {
		const dynamic404File = path.join(appDir, 'src/pages/404.dynamic-props.ts');
		mkdirSync(path.dirname(dynamic404File), { recursive: true });
		writeFileSync(
			dynamic404File,
			[
				"import { eco } from '@ecopages/core';",
				'',
				'export default eco.page({',
				"	cache: 'dynamic',",
				'	props: async ({ request }) => ({ path: new URL(request.url).pathname }),',
				'	render: (props) => `<h1>custom 404 ${props.path}</h1>`,',
				'});',
				'',
			].join('\n'),
		);

		it('fails the page with an error naming it, then answers with the server-error page once, without recursion', async () => {
			const configWithDynamic404 = withErrorPageTemplatePaths(appConfig, {
				404: dynamic404File,
				500: path.join(appDir, 'missing-500.ts'),
			});
			const matcher = new FileSystemResponseMatcher({
				appConfig: configWithDynamic404,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory,
				fileSystemResponseFactory,
			});
			const errors = vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger);

			try {
				const response = await matcher.handleNoMatch('/missing-page');
				const body = await response.text();

				expect(response.status).toBe(500);
				expect(body).toContain('eco-error-page__title">Something went wrong</h1>');
				expect(body).not.toContain('custom 404');
				const logged = errors.mock.calls.map((call) => call.map(String).join(' ')).join('\n');
				expect(logged).toContain('404.dynamic-props.ts');
				expect(logged).toContain('The 404 error page');
				expect(logged).toContain("has cache: 'dynamic' and props");
			} finally {
				errors.mockRestore();
			}
		});
	});

	describe('internal transpile output', () => {
		it('should inspect page modules through the owning route renderer', async () => {
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory,
				fileSystemResponseFactory,
			});

			const loadPageModule = vi.fn(async () => ({}));
			(matcher as any).routeRendererFactory = {
				getPageRenderer: vi.fn(() => ({
					loadPageModule,
				})),
			};

			await (matcher as any).importPageModule(INDEX_TEMPLATE_FILE);

			expect((matcher as any).routeRendererFactory.getPageRenderer).toHaveBeenCalledWith(INDEX_TEMPLATE_FILE);
			expect(loadPageModule).toHaveBeenCalledWith(INDEX_TEMPLATE_FILE);
		});

		it('reuses the inspected page module during render without a second load', async () => {
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory,
				fileSystemResponseFactory,
			});

			const pageModule = { default: { cache: 'static' as const, middleware: [] } };
			const loadPageModule = vi.fn(async () => pageModule);
			const execute = vi.fn(async (options: { pageModule?: unknown }) => {
				expect(options.pageModule).toBe(pageModule);
				return {
					body: '<html></html>',
					metadata: { title: 'Page', description: 'Page description' },
					cacheStrategy: 'static' as const,
				};
			});
			(matcher as any).routeRendererFactory = {
				getPageRenderer: vi.fn(() => ({
					loadPageModule,
					execute,
				})),
			};

			const match: RouteMatch = {
				requestedPathname: APP_TEST_ROUTES.index,
				templateRoute: {
					role: 'page',
					kind: 'exact',
					pathname: APP_TEST_ROUTES.index,
					filePath: INDEX_TEMPLATE_FILE,
				},
				params: {},
				query: {},
			};
			await matcher.handleMatch(match);

			expect(loadPageModule).toHaveBeenCalledTimes(1);
			expect(execute).toHaveBeenCalledTimes(1);
		});
	});

	describe('Dynamic Page decision', () => {
		const match: RouteMatch = {
			requestedPathname: APP_TEST_ROUTES.index,
			templateRoute: {
				role: 'page',
				kind: 'exact',
				pathname: APP_TEST_ROUTES.index,
				filePath: INDEX_TEMPLATE_FILE,
			},
			params: {},
			query: {},
		};

		function renderWith(pageModule: Record<string, unknown>, defaultCacheStrategy?: 'static' | 'dynamic') {
			const matcher = new FileSystemResponseMatcher({
				appConfig,
				assetPrefix: appConfig.absolutePaths.distDir,
				router,
				routeRendererFactory,
				fileSystemResponseFactory,
				cacheService: new PageCacheService({ store: new MemoryCacheStore(), enabled: true }),
				defaultCacheStrategy,
			});
			const execute = vi.fn(async (_options: { locals?: unknown; request?: unknown; nonce?: string }) => ({
				body: '<html></html>',
				metadata: { title: 'Page', description: 'Page description' },
			}));
			(matcher as any).routeRendererFactory = {
				getPageRenderer: vi.fn(() => ({ loadPageModule: vi.fn(async () => pageModule), execute })),
			};
			return {
				execute,
				response: matcher.handleMatch(match, new Request(`http://localhost:3000${match.requestedPathname}`)),
			};
		}

		const setNonce = (context: FileRouteMiddlewareContext, next: () => Promise<Response>) => {
			context.nonce = 'abc123';
			return next();
		};

		it.each([
			['a plain function', setNonce],
			[
				'createMiddleware',
				createMiddleware((context, next) => {
					context.nonce = 'abc123';
					return next();
				}),
			],
		])('renders with the nonce that %s set on its context', async (_kind, middleware) => {
			const { execute, response } = renderWith({
				default: Object.assign(() => null, { cache: 'dynamic', middleware: [middleware] }),
			});

			expect((await response).status).toBe(200);
			expect(execute).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ nonce: 'abc123' }));
		});

		it('reads only the Page component, not a module-level cache export, to give the request and locals', async () => {
			const staticPage = Object.assign(() => null, {});
			const { execute, response } = renderWith({ cache: 'dynamic', default: staticPage });

			expect((await response).status).toBe(200);
			expect(execute.mock.calls[0]?.[0]).toMatchObject({ locals: undefined, request: undefined });
		});

		it('gives a Page that declares cache dynamic its request whatever the module exports', async () => {
			const dynamicPage = Object.assign(() => null, { cache: 'dynamic' as const });
			const { execute, response } = renderWith({ cache: 'static', default: dynamicPage });

			expect((await response).status).toBe(200);
			expect(execute.mock.calls[0]?.[0].request).toBeInstanceOf(Request);
			expect(execute.mock.calls[0]?.[0].locals).toEqual({});
		});

		it("keeps the request and locals off a Page that declares no cache under a 'dynamic' app default, without caching it", async () => {
			const staticPage = Object.assign(() => null, {});
			const { execute, response } = renderWith({ default: staticPage }, 'dynamic');

			expect((await response).headers.get('X-Cache')).toBe('DISABLED');
			expect(execute.mock.calls[0]?.[0]).toMatchObject({ locals: undefined, request: undefined });
		});
	});
});
