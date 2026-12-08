import { describe, expect, it, vi } from 'vitest';
import { ServerRouteHandler } from './server-route-handler';
import type { RouteRegistry } from '../../../router/server/route-registry.ts';
import type { ExplicitStaticRouteMatcher } from '../http/explicit-static-route-matcher.ts';
import type { FileSystemResponseMatcher } from '../http/fs-server-response-matcher.ts';
import type { EndpointRouteHandler } from '../http/endpoint-route-handler.ts';
import type { GeneratedFileRouteHandler } from '../http/generated-file-route-handler.ts';
import type { IHmrManager } from '../../../types/contracts.ts';
import { HttpError } from '../../../errors/http-error.ts';

function createMockDependencies() {
	const HmrManager = {
		isEnabled: vi.fn(() => true),
		broadcast: vi.fn(),
	} as unknown as IHmrManager;

	const Router = {
		matchRequest: vi.fn(() => null),
		origin: 'http://localhost:3000',
		appConfig: {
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
} satisfies NonNullable<ReturnType<RouteRegistry['matchRequest']>>;

describe('ServerRouteHandler', () => {
	describe('handleResponse', () => {
		it('hands a matched endpoint route to the endpoint handler with the request context', async () => {
			const { Router, FileSystemResponseMatcher, EndpointRouteHandler, GeneratedFileRouteHandler } =
				createMockDependencies();
			const handler = new ServerRouteHandler({
				router: Router,
				fileSystemResponseMatcher: FileSystemResponseMatcher,
				endpointRouteHandler: EndpointRouteHandler,
				generatedFileRouteHandler: GeneratedFileRouteHandler,
			});
			vi.spyOn(Router, 'matchRequest').mockReturnValueOnce(endpointMatch);
			const request = new Request('http://localhost/api/users');
			const requestContext = { errorHandler: () => new Response('handled'), serverInstance: {} };

			const response = await handler.handleResponse(request, requestContext);

			expect(await response.text()).toBe('Endpoint Content');
			expect(EndpointRouteHandler.handleMatch).toHaveBeenCalledExactlyOnceWith(
				endpointMatch,
				request,
				requestContext,
			);
			expect(FileSystemResponseMatcher.handleMatch).not.toHaveBeenCalled();
			expect(FileSystemResponseMatcher.handleNoMatch).not.toHaveBeenCalled();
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
			vi.spyOn(Router, 'matchRequest').mockReturnValue(endpointMatch);

			const response = await handler.handleResponse(new Request('http://localhost/api/users'), {});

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
			} satisfies NonNullable<ReturnType<RouteRegistry['matchRequest']>>;
			const matchRequest = vi.spyOn(Router, 'matchRequest').mockReturnValueOnce(routeMatch);

			const routeRequest = new Request('http://localhost/v1.2');
			const routeResponse = await handler.handleResponse(routeRequest, {});
			expect(routeResponse.status).toBe(200);
			expect(await routeResponse.text()).toBe('Matched Content');
			expect(matchRequest).toHaveBeenCalledWith('http://localhost/v1.2', ['v1.2']);
			expect(routeResponse.headers.has('Vary')).toBe(false);
			expect(FileSystemResponseMatcher.handleMatch).toHaveBeenCalledExactlyOnceWith(routeMatch, routeRequest);

			const assetRequest = new Request('http://localhost/assets/app.js', {
				headers: { 'Accept-Encoding': 'gzip', 'If-None-Match': '"asset-etag"' },
			});
			const assetResponse = await handler.handleResponse(assetRequest, {});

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
			vi.spyOn(Router, 'matchRequest').mockImplementation((url) => {
				const { pathname } = new URL(url);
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
			const respond = (body: string) =>
				Promise.resolve(new Response(body, { headers: { Vary: 'Accept-Encoding' } }));
			vi.spyOn(FileSystemResponseMatcher, 'handleMatch').mockImplementation(() => respond('Matched Content'));
			vi.spyOn(EndpointRouteHandler, 'handleMatch').mockImplementation(() => respond('Endpoint Content'));

			const response = await handler.handleResponse(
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

		it('keeps Vary: Accept on the error response of a path that has a Markdown twin', async () => {
			const { Router, FileSystemResponseMatcher, EndpointRouteHandler, GeneratedFileRouteHandler } =
				createMockDependencies();
			const handler = new ServerRouteHandler({
				router: Router,
				fileSystemResponseMatcher: FileSystemResponseMatcher,
				endpointRouteHandler: EndpointRouteHandler,
				generatedFileRouteHandler: GeneratedFileRouteHandler,
			});
			vi.spyOn(Router, 'matchRequest').mockImplementation((url) => {
				const { pathname } = new URL(url);
				if (pathname !== '/docs/intro' && pathname !== '/docs/intro.md') return null;
				return {
					...endpointMatch,
					requestedPathname: pathname,
					templateRoute: { ...endpointMatch.templateRoute, role: 'page', pathname },
				};
			});
			vi.spyOn(FileSystemResponseMatcher, 'handleMatch').mockRejectedValue(HttpError.NotFound('No page'));

			const response = await handler.handleResponse(new Request('http://localhost/docs/intro'), {});

			expect(response.status).toBe(404);
			expect(response.headers.get('Vary')).toBe('Accept');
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
			vi.spyOn(Router, 'matchRequest').mockReturnValueOnce(fileMatch);
			const request = new Request('http://localhost/llms.txt');

			const response = await handler.handleResponse(request, {});

			expect(await response.text()).toBe('Generated File');
			expect(GeneratedFileRouteHandler.handleMatch).toHaveBeenCalledWith(fileMatch, request);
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
				vi.spyOn(Router, 'matchRequest').mockImplementation((url) => {
					const { pathname } = new URL(url);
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

				const response = await handler.handleResponse(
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
			vi.spyOn(Router, 'matchRequest').mockImplementation((url) => {
				const { pathname } = new URL(url);
				const role = pathname.endsWith('.md') ? 'file' : 'page';
				return {
					...endpointMatch,
					requestedPathname: pathname,
					templateRoute: { ...endpointMatch.templateRoute, role, pathname },
				};
			});
			const failure = new Error('paths failed');
			vi.mocked(GeneratedFileRouteHandler.answerFile).mockRejectedValue(failure);

			const response = await handler.handleResponse(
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
			vi.spyOn(Router, 'matchRequest').mockImplementation((url) => {
				const { pathname } = new URL(url);
				if (pathname !== '/about') return null;
				return {
					...endpointMatch,
					requestedPathname: pathname,
					templateRoute: { ...endpointMatch.templateRoute, role: 'page', pathname: '/about' },
				};
			});

			const response = await handler.handleResponse(
				new Request('http://localhost/about', { headers: { Accept: 'text/markdown' } }),
				{},
			);

			expect(await response.text()).toBe('Matched Content');
			expect(EndpointRouteHandler.handleMatch).not.toHaveBeenCalled();
		});

		it.each([
			{
				name: 'a generic error',
				url: 'http://localhost/boom',
				path: '/boom',
				error: new Error('Intentional server error'),
			},
			{
				name: 'HttpError.NotFound',
				url: 'http://localhost/posts/missing',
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

			await handler.handleResponse(new Request(url), {});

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
			const response = await handler.handleNoMatch(request);

			expect(response.status).toBe(500);
			expect(FileSystemResponseMatcher.renderServerError).toHaveBeenCalled();
			expect(HmrManager.broadcast).toHaveBeenCalledWith({ type: 'error', message: 'Test Error' });
		});
	});
});
