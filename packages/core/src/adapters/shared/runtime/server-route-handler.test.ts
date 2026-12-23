import { describe, expect, it, vi } from 'vitest';
import { ServerRouteHandler } from './server-route-handler';
import type { RouteRegistry } from '../../../router/server/route-registry.ts';
import type { ExplicitStaticRouteMatcher } from '../http/explicit-static-route-matcher.ts';
import type { FileSystemResponseMatcher } from '../http/fs-server-response-matcher.ts';
import type { EndpointRequestContext, EndpointRouteHandler } from '../http/endpoint-route-handler.ts';
import { requestPathOf } from '../../../router/server/request-path.test-utils.ts';
import type { GeneratedFileRouteHandler } from '../http/generated-file-route-handler.ts';
import type { IHmrManager } from '../../../types/contracts.ts';
import { HttpError } from '../../../errors/http-error.ts';

function createMockDependencies() {
	const HmrManager = {
		isEnabled: vi.fn(() => true),
		broadcast: vi.fn(),
	} as unknown as IHmrManager;

	const Router = {
		matchPath: vi.fn(() => null),
		pagePathOf: vi.fn((): string | undefined => undefined),
		origin: 'http://localhost:3000',
		appConfig: {
			basePath: '',
			appRuntime: {
				build: { hmr: HmrManager },
			},
		},
	} as unknown as RouteRegistry;

	const FileSystemResponseMatcher = {
		handleMatch: vi.fn(() => Promise.resolve(new Response('Matched Content'))),
		handleNoMatch: vi.fn(() => Promise.resolve(new Response('Not Found', { status: 404 }))),
		renderServerError: vi.fn(() => Promise.resolve(new Response('Internal Server Error', { status: 500 }))),
	} as unknown as FileSystemResponseMatcher;

	const EndpointRouteHandler = {
		handleMatch: vi.fn(() => Promise.resolve(new Response('Endpoint Content'))),
	} as unknown as EndpointRouteHandler;

	const GeneratedFileRouteHandler = {
		handleMatch: vi.fn(() => Promise.resolve(new Response('Generated File'))),
		answerFile: vi.fn(() => Promise.resolve(new Response('Generated File'))),
	} as unknown as GeneratedFileRouteHandler;

	return {
		Router,
		FileSystemResponseMatcher,
		EndpointRouteHandler,
		GeneratedFileRouteHandler,
		HmrManager,
	};
}

const endpointMatch = {
	requestedPathname: '/api/users',
	templateRoute: {
		pathname: '/api/users',
		kind: 'exact',
		role: 'endpoint',
		filePath: '/src/pages/api/users.api.ts',
	},
	params: {},
	query: {},
} satisfies NonNullable<ReturnType<RouteRegistry['matchPath']>>;

/** Handles `request` served at the origin root, where its pathname is its Site Path. */
function respond(handler: ServerRouteHandler, request: Request, requestContext: EndpointRequestContext) {
	return handler.handleResponse(request, requestContext, requestPathOf(request));
}

describe('ServerRouteHandler', () => {
	describe('handleResponse', () => {
		describe('page path redirects', () => {
			const pageMatch = {
				...endpointMatch,
				requestedPathname: '/docs/intro',
				templateRoute: { ...endpointMatch.templateRoute, role: 'page', pathname: '/docs/[slug]' },
			} satisfies NonNullable<ReturnType<RouteRegistry['matchPath']>>;

			function createPageHandler(pagePath: string | undefined, basePath = '') {
				const dependencies = createMockDependencies();
				dependencies.Router.appConfig.basePath = basePath;
				vi.spyOn(dependencies.Router, 'matchPath').mockReturnValue(pageMatch);
				vi.spyOn(dependencies.Router, 'pagePathOf').mockReturnValue(pagePath);
				const handler = new ServerRouteHandler({
					router: dependencies.Router,
					fileSystemResponseMatcher: dependencies.FileSystemResponseMatcher,
					endpointRouteHandler: dependencies.EndpointRouteHandler,
					generatedFileRouteHandler: dependencies.GeneratedFileRouteHandler,
				});
				return { handler, ...dependencies };
			}

			it('redirects a Page request to its page path with a 308 that keeps the query', async () => {
				const { handler, FileSystemResponseMatcher } = createPageHandler('/docs/intro/');

				const response = await respond(handler, new Request('http://localhost/docs/intro?tab=1'), {});

				expect(response.status).toBe(308);
				expect(response.headers.get('Location')).toBe('/docs/intro/?tab=1');
				expect(FileSystemResponseMatcher.handleMatch).not.toHaveBeenCalled();
			});

			it('renders a Page requested at its page path', async () => {
				const { handler } = createPageHandler('/docs/intro/');

				const response = await respond(handler, new Request('http://localhost/docs/intro/'), {});

				expect([response.status, await response.text()]).toEqual([200, 'Matched Content']);
			});

			it('puts the Base Path before the page path it redirects to', async () => {
				const { handler } = createPageHandler('/docs/intro/', '/sub');

				const response = await handler.handleResponse(
					new Request('http://localhost/sub/docs/intro'),
					{},
					requestPathOf('http://localhost/docs/intro'),
				);

				expect(response.headers.get('Location')).toBe('/sub/docs/intro/');
			});

			it('leaves a route with no page path alone', async () => {
				const { handler } = createPageHandler(undefined);

				const response = await respond(handler, new Request('http://localhost/docs/intro'), {});

				expect(response.status).toBe(200);
			});

			it.each([
				{ url: 'http://localhost/about', location: '/about/' },
				{ url: 'http://localhost//about?x=1', location: '/about/?x=1' },
			] as const)('redirects $url, an app.static route, to its page path', async ({ url, location }) => {
				const { Router, FileSystemResponseMatcher, EndpointRouteHandler, GeneratedFileRouteHandler } =
					createMockDependencies();
				const handleMatch = vi.fn(async () => new Response('Static Content'));
				const handler = new ServerRouteHandler({
					router: Router,
					fileSystemResponseMatcher: FileSystemResponseMatcher,
					endpointRouteHandler: EndpointRouteHandler,
					generatedFileRouteHandler: GeneratedFileRouteHandler,
					explicitStaticRouteMatcher: {
						match: vi.fn(() => ({ route: { path: '/about', loader: vi.fn() }, params: {} })),
						handleMatch,
					} as unknown as ExplicitStaticRouteMatcher,
				});

				const response = await respond(handler, new Request(url), {});

				expect([response.status, response.headers.get('Location')]).toEqual([308, location]);
				expect(handleMatch).not.toHaveBeenCalled();
			});

			it('resolves the page path a request is redirected to without rendering it', () => {
				const { Router, FileSystemResponseMatcher, EndpointRouteHandler, GeneratedFileRouteHandler } =
					createMockDependencies();
				const handleMatch = vi.fn(async () => new Response('Static Content'));
				const explicitMatch = vi.fn((): unknown => ({
					route: { path: '/about', loader: vi.fn() },
					params: {},
					claimsFileExtension: false,
				}));
				const handler = new ServerRouteHandler({
					router: Router,
					fileSystemResponseMatcher: FileSystemResponseMatcher,
					endpointRouteHandler: EndpointRouteHandler,
					generatedFileRouteHandler: GeneratedFileRouteHandler,
					explicitStaticRouteMatcher: {
						match: explicitMatch,
						handleMatch,
					} as unknown as ExplicitStaticRouteMatcher,
				});

				expect(handler.resolvePagePath(requestPathOf('http://localhost/about'))).toBe('/about/');
				explicitMatch.mockReturnValueOnce({
					route: { path: '/feed.xml' },
					params: {},
					claimsFileExtension: true,
				});
				expect(handler.resolvePagePath(requestPathOf('http://localhost/feed.xml'))).toBeUndefined();
				explicitMatch.mockReturnValue(null);
				expect(handler.resolvePagePath(requestPathOf('http://localhost/missing'))).toBeUndefined();
				vi.mocked(Router.matchPath).mockReturnValue(pageMatch);
				vi.mocked(Router.pagePathOf).mockReturnValue('/docs/intro/');
				expect(handler.resolvePagePath(requestPathOf('http://localhost/docs/intro'))).toBe('/docs/intro/');
				expect(Router.pagePathOf).toHaveBeenCalledWith(pageMatch.templateRoute, '/docs/intro');
				vi.mocked(Router.matchPath).mockReturnValue(endpointMatch);
				vi.mocked(Router.pagePathOf).mockReturnValue(undefined);
				expect(handler.resolvePagePath(requestPathOf('http://localhost/api/users'))).toBeUndefined();
				expect(handleMatch).not.toHaveBeenCalled();
			});

			it('serves an app.static route that claims a file extension as named', async () => {
				const { Router, FileSystemResponseMatcher, EndpointRouteHandler, GeneratedFileRouteHandler } =
					createMockDependencies();
				const handleMatch = vi.fn(async () => new Response('<rss />'));
				const handler = new ServerRouteHandler({
					router: Router,
					fileSystemResponseMatcher: FileSystemResponseMatcher,
					endpointRouteHandler: EndpointRouteHandler,
					generatedFileRouteHandler: GeneratedFileRouteHandler,
					explicitStaticRouteMatcher: {
						match: vi.fn(() => ({
							route: { path: '/feeds/:name.xml', loader: vi.fn() },
							params: { name: 'main' },
							claimsFileExtension: true,
						})),
						handleMatch,
					} as unknown as ExplicitStaticRouteMatcher,
				});

				const response = await respond(handler, new Request('http://localhost/feeds/main.xml'), {});

				expect([response.status, await response.text()]).toEqual([200, '<rss />']);
				expect(handleMatch).toHaveBeenCalledOnce();
			});
		});

		it('hands a matched endpoint route to the endpoint handler with the request context', async () => {
			const { Router, FileSystemResponseMatcher, EndpointRouteHandler, GeneratedFileRouteHandler } =
				createMockDependencies();
			const handler = new ServerRouteHandler({
				router: Router,
				fileSystemResponseMatcher: FileSystemResponseMatcher,
				endpointRouteHandler: EndpointRouteHandler,
				generatedFileRouteHandler: GeneratedFileRouteHandler,
			});
			vi.spyOn(Router, 'matchPath').mockReturnValueOnce(endpointMatch);
			const request = new Request('http://localhost/api/users');
			const requestContext = { errorHandler: () => new Response('handled'), serverInstance: {} };

			const response = await respond(handler, request, requestContext);

			expect(await response.text()).toBe('Endpoint Content');
			expect(EndpointRouteHandler.handleMatch).toHaveBeenCalledExactlyOnceWith(
				endpointMatch,
				request,
				requestContext,
			);
			expect(FileSystemResponseMatcher.handleMatch).not.toHaveBeenCalled();
			expect(FileSystemResponseMatcher.handleNoMatch).not.toHaveBeenCalled();
		});

		it.each([
			['the abort reason', (reason: Error) => reason],
			['an error the abort caused', (reason: Error) => new Error('render failed', { cause: reason })],
		])('renders no error page for an app.static view that fails with %s', async (_name, toFailure) => {
			const { Router, FileSystemResponseMatcher, EndpointRouteHandler, GeneratedFileRouteHandler } =
				createMockDependencies();
			const reason = new Error('left');
			const failure = toFailure(reason);
			const handler = new ServerRouteHandler({
				router: Router,
				fileSystemResponseMatcher: FileSystemResponseMatcher,
				endpointRouteHandler: EndpointRouteHandler,
				generatedFileRouteHandler: GeneratedFileRouteHandler,
				explicitStaticRouteMatcher: {
					match: vi.fn(() => ({ route: { path: '/about', loader: vi.fn() }, params: {} })),
					handleMatch: vi.fn().mockRejectedValue(failure),
				} as unknown as ExplicitStaticRouteMatcher,
			});
			const request = new Request('http://localhost/about/', { signal: AbortSignal.abort(reason) });

			await expect(respond(handler, request, {})).rejects.toBe(failure);

			expect(FileSystemResponseMatcher.renderServerError).not.toHaveBeenCalled();
		});

		it('lets an explicit static route win over an endpoint on the same pathname', async () => {
			const { Router, FileSystemResponseMatcher, EndpointRouteHandler, GeneratedFileRouteHandler } =
				createMockDependencies();
			const handler = new ServerRouteHandler({
				router: Router,
				fileSystemResponseMatcher: FileSystemResponseMatcher,
				endpointRouteHandler: EndpointRouteHandler,
				generatedFileRouteHandler: GeneratedFileRouteHandler,
				explicitStaticRouteMatcher: {
					match: vi.fn(() => ({ route: { path: '/api/users', loader: vi.fn() }, params: {} })),
					handleMatch: vi.fn(async () => new Response('Static Content')),
				} as unknown as ExplicitStaticRouteMatcher,
			});
			vi.spyOn(Router, 'matchPath').mockReturnValue(endpointMatch);

			const response = await respond(handler, new Request('http://localhost/api/users/'), {});

			expect(await response.text()).toBe('Static Content');
			expect(EndpointRouteHandler.handleMatch).not.toHaveBeenCalled();
		});

		it('keeps dotted Page paths routable and sends an unmatched asset path to the fallback', async () => {
			const { Router, FileSystemResponseMatcher, EndpointRouteHandler, GeneratedFileRouteHandler } =
				createMockDependencies();
			const handler = new ServerRouteHandler({
				router: Router,
				fileSystemResponseMatcher: FileSystemResponseMatcher,
				endpointRouteHandler: EndpointRouteHandler,
				generatedFileRouteHandler: GeneratedFileRouteHandler,
			});
			const routeMatch = {
				requestedPathname: '/v1.2',
				templateRoute: { pathname: '/v1.2', kind: 'exact', role: 'page', filePath: '/src/pages/v1.2.tsx' },
				params: {},
				query: {},
			} satisfies NonNullable<ReturnType<RouteRegistry['matchPath']>>;
			const matchPath = vi.spyOn(Router, 'matchPath').mockReturnValueOnce(routeMatch);

			const routeRequest = new Request('http://localhost/v1.2');
			const routeResponse = await respond(handler, routeRequest, {});
			expect(routeResponse.status).toBe(200);
			expect(await routeResponse.text()).toBe('Matched Content');
			expect(matchPath).toHaveBeenCalledWith(
				{ pathname: '/v1.2', segments: ['v1.2'] },
				expect.any(URLSearchParams),
			);
			expect(routeResponse.headers.has('Vary')).toBe(false);
			expect(FileSystemResponseMatcher.handleMatch).toHaveBeenCalledExactlyOnceWith(routeMatch, routeRequest);

			const assetRequest = new Request('http://localhost/assets/app.js', {
				headers: { 'Accept-Encoding': 'gzip', 'If-None-Match': '"asset-etag"' },
			});
			const assetResponse = await respond(handler, assetRequest, {});

			expect(assetResponse.status).toBe(404);
			expect(await assetResponse.text()).toBe('Not Found');
			expect(FileSystemResponseMatcher.handleNoMatch).toHaveBeenCalledWith('/assets/app.js', assetRequest);
		});

		it.each([
			['text/markdown', 'Endpoint Content'],
			['text/markdown;q=0.3, text/html;q=0.7', 'Matched Content'],
			['text/html;q=0.2, text/*;q=0.8', 'Endpoint Content'],
			['text/markdown;q=0, text/*;q=0.9', 'Matched Content'],
			['text/markdown, text/html', 'Matched Content'],
			['text/markdown, text/html;charset=utf-8', 'Matched Content'],
			['text/html;level=1;q=0.9, text/markdown;q=0.5', 'Matched Content'],
			['*/*', 'Matched Content'],
			[null, 'Matched Content'],
		])('negotiates a Page with a Markdown twin for Accept %s', async (accept, expected) => {
			const { Router, FileSystemResponseMatcher, EndpointRouteHandler, GeneratedFileRouteHandler } =
				createMockDependencies();
			const handler = new ServerRouteHandler({
				router: Router,
				fileSystemResponseMatcher: FileSystemResponseMatcher,
				endpointRouteHandler: EndpointRouteHandler,
				generatedFileRouteHandler: GeneratedFileRouteHandler,
			});
			vi.spyOn(Router, 'matchPath').mockImplementation(({ pathname }) => {
				if (pathname === '/docs/intro.md') {
					return {
						...endpointMatch,
						requestedPathname: pathname,
						templateRoute: { ...endpointMatch.templateRoute, pathname: '/docs/[...slug].md' },
					};
				}
				if (pathname !== '/docs/intro') return null;
				return {
					...endpointMatch,
					requestedPathname: pathname,
					templateRoute: { ...endpointMatch.templateRoute, role: 'page', pathname: '/docs/[...slug]' },
				};
			});
			const withBody = (body: string) =>
				Promise.resolve(new Response(body, { headers: { Vary: 'Accept-Encoding' } }));
			vi.spyOn(FileSystemResponseMatcher, 'handleMatch').mockImplementation(() => withBody('Matched Content'));
			vi.spyOn(EndpointRouteHandler, 'handleMatch').mockImplementation(() => withBody('Endpoint Content'));

			const response = await respond(
				handler,
				new Request('http://localhost/docs/intro?x=1', {
					headers: accept ? { Accept: accept } : undefined,
				}),
				{},
			);

			expect(await response.text()).toBe(expected);
			expect(response.headers.get('Vary')).toBe('Accept-Encoding, Accept');
			if (expected === 'Endpoint Content') {
				expect(vi.mocked(EndpointRouteHandler.handleMatch).mock.calls[0]?.[1].url).toBe(
					'http://localhost/docs/intro.md?x=1',
				);
			}
		});

		it('gives a Markdown twin under a Base Path the public URL and matches its Site Path', async () => {
			const { Router, FileSystemResponseMatcher, EndpointRouteHandler, GeneratedFileRouteHandler } =
				createMockDependencies();
			Router.appConfig.basePath = '/sub';
			const handler = new ServerRouteHandler({
				router: Router,
				fileSystemResponseMatcher: FileSystemResponseMatcher,
				endpointRouteHandler: EndpointRouteHandler,
				generatedFileRouteHandler: GeneratedFileRouteHandler,
			});
			vi.spyOn(Router, 'matchPath').mockImplementation(({ pathname }) => {
				if (pathname !== '/docs/intro' && pathname !== '/docs/intro.md') return null;
				const role = pathname.endsWith('.md') ? 'endpoint' : 'page';
				return {
					...endpointMatch,
					requestedPathname: pathname,
					templateRoute: { ...endpointMatch.templateRoute, role, pathname },
				};
			});

			await handler.handleResponse(
				new Request('http://localhost/sub/docs/intro?x=1', { headers: { Accept: 'text/markdown' } }),
				{},
				requestPathOf('http://localhost/docs/intro?x=1'),
			);

			expect(vi.mocked(EndpointRouteHandler.handleMatch).mock.calls[0]?.[1].url).toBe(
				'http://localhost/sub/docs/intro.md?x=1',
			);
		});

		it.each([
			['text/markdown', 'Endpoint Content'],
			['text/html', 'Matched Content'],
		])('negotiates the home page with /index.md for Accept %s', async (accept, expected) => {
			const { Router, FileSystemResponseMatcher, EndpointRouteHandler, GeneratedFileRouteHandler } =
				createMockDependencies();
			const handler = new ServerRouteHandler({
				router: Router,
				fileSystemResponseMatcher: FileSystemResponseMatcher,
				endpointRouteHandler: EndpointRouteHandler,
				generatedFileRouteHandler: GeneratedFileRouteHandler,
			});
			vi.spyOn(Router, 'matchPath').mockImplementation(({ pathname }) => {
				if (pathname !== '/' && pathname !== '/index.md') return null;
				const role = pathname === '/' ? 'page' : 'endpoint';
				return {
					...endpointMatch,
					requestedPathname: pathname,
					templateRoute: { ...endpointMatch.templateRoute, role, pathname },
				};
			});
			vi.spyOn(FileSystemResponseMatcher, 'handleMatch').mockImplementation(() =>
				Promise.resolve(new Response('Matched Content')),
			);
			vi.spyOn(EndpointRouteHandler, 'handleMatch').mockImplementation(() =>
				Promise.resolve(new Response('Endpoint Content')),
			);

			const response = await respond(
				handler,
				new Request('http://localhost/', { headers: { Accept: accept } }),
				{},
			);

			expect(await response.text()).toBe(expected);
			expect(response.headers.get('Vary')).toBe('Accept');
		});

		it('keeps Vary: Accept on the error response of a path that has a Markdown twin', async () => {
			const { Router, FileSystemResponseMatcher, EndpointRouteHandler, GeneratedFileRouteHandler } =
				createMockDependencies();
			const handler = new ServerRouteHandler({
				router: Router,
				fileSystemResponseMatcher: FileSystemResponseMatcher,
				endpointRouteHandler: EndpointRouteHandler,
				generatedFileRouteHandler: GeneratedFileRouteHandler,
			});
			vi.spyOn(Router, 'matchPath').mockImplementation(({ pathname }) => {
				if (pathname !== '/docs/intro' && pathname !== '/docs/intro.md') return null;
				return {
					...endpointMatch,
					requestedPathname: pathname,
					templateRoute: { ...endpointMatch.templateRoute, role: 'page', pathname },
				};
			});
			vi.spyOn(FileSystemResponseMatcher, 'handleMatch').mockRejectedValue(HttpError.NotFound('No page'));

			const response = await respond(handler, new Request('http://localhost/docs/intro'), {});

			expect(response.status).toBe(404);
			expect(response.headers.get('Vary')).toBe('Accept');
		});

		describe('the not-found Markdown twin', () => {
			const notFoundTwinMatch = {
				...endpointMatch,
				requestedPathname: '/404.md',
				templateRoute: { ...endpointMatch.templateRoute, role: 'file', pathname: '/404.md' },
			} as const;

			function setup(options: { twin: boolean }) {
				const deps = createMockDependencies();
				const handler = new ServerRouteHandler({
					router: deps.Router,
					fileSystemResponseMatcher: deps.FileSystemResponseMatcher,
					endpointRouteHandler: deps.EndpointRouteHandler,
					generatedFileRouteHandler: deps.GeneratedFileRouteHandler,
				});
				vi.spyOn(deps.Router, 'matchPath').mockImplementation(({ pathname }) =>
					options.twin && pathname === '/404.md' ? notFoundTwinMatch : null,
				);
				vi.mocked(deps.GeneratedFileRouteHandler.answerFile).mockResolvedValue(
					new Response('# Not found', {
						headers: { 'Content-Type': 'text/markdown', ETag: '"abc"', 'Cache-Control': 'public' },
					}),
				);
				return { ...deps, handler };
			}

			it('answers a missing path with /404.md and status 404 when the request prefers Markdown', async () => {
				const { handler, GeneratedFileRouteHandler } = setup({ twin: true });

				const response = await respond(
					handler,
					new Request('http://localhost/missing', { headers: { Accept: 'text/markdown' } }),
					{},
				);

				expect(response.status).toBe(404);
				expect(await response.text()).toBe('# Not found');
				expect(response.headers.get('Content-Type')).toBe('text/markdown');
				expect(response.headers.get('Vary')).toBe('Accept');
				expect(response.headers.get('ETag')).toBeNull();
				expect(response.headers.get('Cache-Control')).toBe('no-cache');
				expect(GeneratedFileRouteHandler.answerFile).toHaveBeenCalledWith(
					notFoundTwinMatch,
					expect.objectContaining({ url: 'http://localhost/404.md' }),
					{ pathname: '/404.md', segments: ['404.md'] },
				);
			});

			it('keeps the HTML not-found page, with Vary: Accept, for a browser', async () => {
				const { handler, GeneratedFileRouteHandler } = setup({ twin: true });

				const response = await respond(
					handler,
					new Request('http://localhost/missing', { headers: { Accept: 'text/html,*/*;q=0.8' } }),
					{},
				);

				expect(response.status).toBe(404);
				expect(await response.text()).toBe('Not Found');
				expect(response.headers.get('Vary')).toBe('Accept');
				expect(GeneratedFileRouteHandler.answerFile).not.toHaveBeenCalled();
			});

			it('leaves the not-found page alone when no Generated File writes /404.md', async () => {
				const { handler } = setup({ twin: false });

				const response = await respond(
					handler,
					new Request('http://localhost/missing', { headers: { Accept: 'text/markdown' } }),
					{},
				);

				expect(await response.text()).toBe('Not Found');
				expect(response.headers.get('Vary')).toBeNull();
			});

			it("never replaces an endpoint's own 404", async () => {
				const { handler, Router, EndpointRouteHandler } = setup({ twin: true });
				vi.mocked(Router.matchPath).mockImplementation(({ pathname }) =>
					pathname === '/404.md' ? notFoundTwinMatch : endpointMatch,
				);
				vi.mocked(EndpointRouteHandler.handleMatch).mockResolvedValue(
					new Response('{"error":"missing"}', { status: 404 }),
				);

				const response = await respond(
					handler,
					new Request('http://localhost/api/users', { headers: { Accept: 'text/markdown' } }),
					{},
				);

				expect(await response.text()).toBe('{"error":"missing"}');
			});

			it("keeps a Markdown twin endpoint's own 404 for a Page path", async () => {
				const { handler, Router, EndpointRouteHandler } = setup({ twin: true });
				vi.mocked(Router.matchPath).mockImplementation(({ pathname }) => {
					if (pathname === '/404.md') return notFoundTwinMatch;
					const role = pathname.endsWith('.md') ? 'endpoint' : 'page';
					return {
						...endpointMatch,
						requestedPathname: pathname,
						templateRoute: { ...endpointMatch.templateRoute, role, pathname },
					};
				});
				vi.mocked(EndpointRouteHandler.handleMatch).mockResolvedValue(
					new Response('# No such doc', { status: 404 }),
				);

				const response = await respond(
					handler,
					new Request('http://localhost/docs/x', { headers: { Accept: 'text/markdown' } }),
					{},
				);

				expect(response.status).toBe(404);
				expect(await response.text()).toBe('# No such doc');
				expect(response.headers.get('Vary')).toBe('Accept');
			});

			it('only varies the 404 of a method other than GET and HEAD', async () => {
				const { handler, GeneratedFileRouteHandler } = setup({ twin: true });

				const response = await respond(
					handler,
					new Request('http://localhost/missing', {
						method: 'POST',
						headers: { Accept: 'text/markdown', Origin: 'http://localhost' },
					}),
					{},
				);

				expect(await response.text()).toBe('Not Found');
				expect(response.headers.get('Vary')).toBe('Accept');
				expect(GeneratedFileRouteHandler.answerFile).not.toHaveBeenCalled();
			});

			it('serves the twin under a Base Path, at the public URL of /404.md', async () => {
				const { handler, Router, GeneratedFileRouteHandler } = setup({ twin: true });
				Router.appConfig.basePath = '/sub';

				const response = await handler.handleResponse(
					new Request('http://localhost/sub/missing', { headers: { Accept: 'text/markdown' } }),
					{},
					requestPathOf('http://localhost/missing'),
				);

				expect(response.status).toBe(404);
				expect(await response.text()).toBe('# Not found');
				expect(GeneratedFileRouteHandler.answerFile).toHaveBeenCalledWith(
					notFoundTwinMatch,
					expect.objectContaining({ url: 'http://localhost/sub/404.md' }),
					{ pathname: '/404.md', segments: ['404.md'] },
				);
			});

			it('keeps the HTML not-found page, with Vary: Accept, when the twin does not answer 200', async () => {
				const { handler, GeneratedFileRouteHandler } = setup({ twin: true });
				vi.mocked(GeneratedFileRouteHandler.answerFile).mockResolvedValue(
					new Response('gone', { status: 500 }),
				);

				const response = await respond(
					handler,
					new Request('http://localhost/missing', { headers: { Accept: 'text/markdown' } }),
					{},
				);

				expect(response.status).toBe(404);
				expect(await response.text()).toBe('Not Found');
				expect(response.headers.get('Vary')).toBe('Accept');
			});

			it("answers a Generated File route's 404 with the twin", async () => {
				const { handler, Router, GeneratedFileRouteHandler } = setup({ twin: true });
				const docsTwinMatch = {
					...endpointMatch,
					requestedPathname: '/docs/missing.md',
					templateRoute: {
						...endpointMatch.templateRoute,
						role: 'file',
						kind: 'catch-all',
						pathname: '/docs/[...slug].md',
					},
				} as const;
				vi.mocked(Router.matchPath).mockImplementation(({ pathname }) =>
					pathname === '/404.md' ? notFoundTwinMatch : pathname === '/docs/missing.md' ? docsTwinMatch : null,
				);
				vi.mocked(GeneratedFileRouteHandler.handleMatch).mockResolvedValue(
					new Response('Not Found', { status: 404 }),
				);

				const response = await respond(
					handler,
					new Request('http://localhost/docs/missing.md', { headers: { Accept: 'text/markdown' } }),
					{},
				);

				expect(response.status).toBe(404);
				expect(await response.text()).toBe('# Not found');
				expect(response.headers.get('Vary')).toBe('Accept');
			});
		});

		it('hands a matched Generated File to its handler', async () => {
			const { Router, FileSystemResponseMatcher, EndpointRouteHandler, GeneratedFileRouteHandler } =
				createMockDependencies();
			const handler = new ServerRouteHandler({
				router: Router,
				fileSystemResponseMatcher: FileSystemResponseMatcher,
				endpointRouteHandler: EndpointRouteHandler,
				generatedFileRouteHandler: GeneratedFileRouteHandler,
			});
			const fileMatch = {
				...endpointMatch,
				requestedPathname: '/llms.txt',
				templateRoute: { ...endpointMatch.templateRoute, role: 'file', pathname: '/llms.txt' },
			} as const;
			vi.spyOn(Router, 'matchPath').mockReturnValueOnce(fileMatch);
			const request = new Request('http://localhost/llms.txt');

			const response = await respond(handler, request, {});

			expect(await response.text()).toBe('Generated File');
			expect(GeneratedFileRouteHandler.handleMatch).toHaveBeenCalledWith(fileMatch, request, {
				pathname: '/llms.txt',
				segments: ['llms.txt'],
			});
			expect(EndpointRouteHandler.handleMatch).not.toHaveBeenCalled();
		});

		it.each([
			[true, 'Generated File'],
			[false, 'Matched Content'],
		])(
			'answers Accept: text/markdown with a Generated File twin only when it writes the file (%s)',
			async (exists, expected) => {
				const { Router, FileSystemResponseMatcher, EndpointRouteHandler, GeneratedFileRouteHandler } =
					createMockDependencies();
				const handler = new ServerRouteHandler({
					router: Router,
					fileSystemResponseMatcher: FileSystemResponseMatcher,
					endpointRouteHandler: EndpointRouteHandler,
					generatedFileRouteHandler: GeneratedFileRouteHandler,
				});
				vi.spyOn(Router, 'matchPath').mockImplementation(({ pathname }) => {
					const role = pathname.endsWith('.md') ? 'file' : 'page';
					return {
						...endpointMatch,
						requestedPathname: pathname,
						templateRoute: { ...endpointMatch.templateRoute, role, pathname },
					};
				});
				vi.mocked(GeneratedFileRouteHandler.answerFile).mockResolvedValue(
					exists ? new Response('Generated File') : undefined,
				);

				const response = await respond(
					handler,
					new Request('http://localhost/docs/internal/notes', { headers: { Accept: 'text/markdown' } }),
					{},
				);

				expect(response.status).toBe(200);
				expect(await response.text()).toBe(expected);
				expect(response.headers.get('Vary')).toBe('Accept');
				expect(new URL(vi.mocked(GeneratedFileRouteHandler.answerFile).mock.calls[0]![1].url).pathname).toBe(
					'/docs/internal/notes.md',
				);
			},
		);

		it("renders the app's server error, with Vary: Accept, when a Generated File twin fails in development", async () => {
			const { Router, FileSystemResponseMatcher, EndpointRouteHandler, GeneratedFileRouteHandler } =
				createMockDependencies();
			const handler = new ServerRouteHandler({
				router: Router,
				fileSystemResponseMatcher: FileSystemResponseMatcher,
				endpointRouteHandler: EndpointRouteHandler,
				generatedFileRouteHandler: GeneratedFileRouteHandler,
			});
			vi.spyOn(Router, 'matchPath').mockImplementation(({ pathname }) => {
				const role = pathname.endsWith('.md') ? 'file' : 'page';
				return {
					...endpointMatch,
					requestedPathname: pathname,
					templateRoute: { ...endpointMatch.templateRoute, role, pathname },
				};
			});
			const failure = new Error('paths failed');
			vi.mocked(GeneratedFileRouteHandler.answerFile).mockRejectedValue(failure);

			const response = await respond(
				handler,
				new Request('http://localhost/docs/guide', { headers: { Accept: 'text/markdown' } }),
				{},
			);

			expect(response.status).toBe(500);
			expect(response.headers.get('Vary')).toBe('Accept');
			expect(FileSystemResponseMatcher.renderServerError).toHaveBeenCalledWith('/docs/guide.md', failure);
		});

		it('keeps a Page without a Markdown twin as HTML for a client that prefers Markdown', async () => {
			const { Router, FileSystemResponseMatcher, EndpointRouteHandler, GeneratedFileRouteHandler } =
				createMockDependencies();
			const handler = new ServerRouteHandler({
				router: Router,
				fileSystemResponseMatcher: FileSystemResponseMatcher,
				endpointRouteHandler: EndpointRouteHandler,
				generatedFileRouteHandler: GeneratedFileRouteHandler,
			});
			vi.spyOn(Router, 'matchPath').mockImplementation(({ pathname }) => {
				if (pathname !== '/about') return null;
				return {
					...endpointMatch,
					requestedPathname: pathname,
					templateRoute: { ...endpointMatch.templateRoute, role: 'page', pathname: '/about' },
				};
			});

			const response = await respond(
				handler,
				new Request('http://localhost/about', { headers: { Accept: 'text/markdown' } }),
				{},
			);

			expect(await response.text()).toBe('Matched Content');
			expect(EndpointRouteHandler.handleMatch).not.toHaveBeenCalled();
		});

		it.each([
			{
				name: 'a generic error',
				url: 'http://localhost/boom/',
				path: '/boom',
				error: new Error('Intentional server error'),
			},
			{
				name: 'HttpError.NotFound',
				url: 'http://localhost/posts/missing/',
				path: '/posts/missing',
				error: HttpError.NotFound('Post not found'),
			},
		])('renders a server error when an explicit static route throws $name', async ({ url, path, error }) => {
			const { Router, FileSystemResponseMatcher, EndpointRouteHandler, GeneratedFileRouteHandler } =
				createMockDependencies();
			const handler = new ServerRouteHandler({
				router: Router,
				fileSystemResponseMatcher: FileSystemResponseMatcher,
				endpointRouteHandler: EndpointRouteHandler,
				generatedFileRouteHandler: GeneratedFileRouteHandler,
				explicitStaticRouteMatcher: {
					match: vi.fn(() => ({ route: { path, loader: vi.fn() }, params: {} })),
					handleMatch: vi.fn(async () => {
						throw error;
					}),
				} as unknown as ExplicitStaticRouteMatcher,
			});

			await respond(handler, new Request(url), {});

			expect(FileSystemResponseMatcher.handleMatch).not.toHaveBeenCalled();
			expect(FileSystemResponseMatcher.renderServerError).toHaveBeenCalledWith(new URL(url).pathname, error);
		});
	});

	describe('handleNoMatch', () => {
		it('should broadcast error if handleNoMatch throws', async () => {
			const { Router, FileSystemResponseMatcher, EndpointRouteHandler, GeneratedFileRouteHandler, HmrManager } =
				createMockDependencies();
			const handler = new ServerRouteHandler({
				router: Router,
				fileSystemResponseMatcher: FileSystemResponseMatcher,
				endpointRouteHandler: EndpointRouteHandler,
				generatedFileRouteHandler: GeneratedFileRouteHandler,
			});

			FileSystemResponseMatcher.handleNoMatch = vi.fn(() => {
				throw new Error('Test Error');
			});

			const request = new Request('http://localhost/unknown');
			const response = await handler.handleNoMatch(request, requestPathOf(request));

			expect(response.status).toBe(500);
			expect(FileSystemResponseMatcher.renderServerError).toHaveBeenCalled();
			expect(HmrManager.broadcast).toHaveBeenCalledWith({ type: 'error', message: 'Test Error' });
		});
	});
});
