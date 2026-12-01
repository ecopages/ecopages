import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HttpError } from '../../../errors/http-error.ts';
import { appLogger } from '../../../global/app-logger.ts';
import type { RouteMatch, RouteRegistry } from '../../../router/server/route-registry.ts';
import type { RenderContext } from '../../../types/contracts.ts';
import type { EcoPagesAppConfig } from '../../../config/internal-types.ts';
import { ApiRequestPipeline } from './api-request-pipeline.ts';
import { defineGet } from './define-api-handler.ts';
import { EndpointRouteHandler, findExplicitRoutesOnEndpoints } from './endpoint-route-handler.ts';

const match: RouteMatch = {
	requestedPathname: '/posts/7',
	templateRoute: { pathname: '/posts/[id]', kind: 'dynamic', role: 'endpoint', filePath: '/app/posts/[id].api.ts' },
	params: { id: '7' },
	query: {},
};

function createHandler(module: Record<string, unknown>, router?: RouteRegistry) {
	return new EndpointRouteHandler({
		apiRequestPipeline: new ApiRequestPipeline({
			getRenderContext: () => ({}) as RenderContext,
			getCacheService: () => null,
		}),
		importServerModule: async () => module,
		staticOutputDir: '/app/dist/client',
		appConfig: { appRuntime: { router, origin: 'http://localhost' } } as unknown as EcoPagesAppConfig,
		notFound: async () => new Response('app 404 page', { status: 404 }),
	});
}

describe('EndpointRouteHandler', () => {
	it('keeps the status of an HttpError when no app.onError handler is registered', async () => {
		const handler = createHandler({
			GET: defineGet({
				handler: () => {
					throw HttpError.NotFound('No post');
				},
			}),
		});

		const response = await handler.handleMatch(match, new Request('http://localhost/posts/7'), {});

		expect(response.status).toBe(404);
	});

	it('answers a load error with a logged 500 when no app.onError handler is registered', async () => {
		const error = vi.spyOn(appLogger, 'error').mockReturnValue(appLogger);
		const handler = createHandler({});

		const response = await handler.handleMatch(match, new Request('http://localhost/posts/7'), {});

		expect(response.status).toBe(500);
		expect(String(error.mock.calls[0]?.[1])).toContain('/app/posts/[id].api.ts defines the endpoint "/posts/[id]"');
	});
});

describe('EndpointRouteHandler in development, for an endpoint that lists paths', () => {
	const notesMatch = (name: string): RouteMatch => ({
		requestedPathname: `/notes/${name}.txt`,
		templateRoute: {
			pathname: '/notes/[name].txt',
			kind: 'dynamic',
			role: 'endpoint',
			filePath: '/app/notes/[name].txt.api.ts',
		},
		params: { name },
		query: {},
	});
	const notes = {
		paths: () => [{ params: { name: 'listed' } }],
		GET: defineGet({ handler: ({ params }) => new Response(`note ${String(params.name)}`) }),
	};
	/** Routes `/notes/<name>.txt` to the endpoint, as the Route Registry does. */
	const notesRouter = {
		appConfig: {},
		matchRequest: (_href: string, segments: readonly string[]) =>
			segments[0] === 'notes' ? notesMatch(String(segments[1]).replace(/\.txt$/u, '')) : null,
	} as unknown as RouteRegistry;

	it('runs the handler for a listed path', async () => {
		const response = await createHandler(notes, notesRouter).handleMatch(
			notesMatch('listed'),
			new Request('http://localhost/notes/listed.txt'),
			{},
		);

		expect(response.status).toBe(200);
		expect(await response.text()).toBe('note listed');
	});

	it('runs the handler for a percent-encoded spelling of a listed path, whose Params match it', async () => {
		const response = await createHandler(notes, notesRouter).handleMatch(
			notesMatch('listed'),
			new Request('http://localhost/notes/%6cisted.txt'),
			{},
		);

		expect(response.status).toBe(200);
	});

	it.each(['GET', 'HEAD'])(
		'answers a %s for a path it does not list with the app 404, as production does',
		async (method) => {
			const response = await createHandler(notes, notesRouter).handleMatch(
				notesMatch('unlisted'),
				new Request('http://localhost/notes/unlisted.txt', { method }),
				{},
			);

			expect(response.status).toBe(404);
			expect(await response.text()).toBe('app 404 page');
		},
	);
});

describe('EndpointRouteHandler.exportStaticResponses', () => {
	const route = {
		pathname: '/docs/[slug].md',
		kind: 'dynamic',
		role: 'endpoint',
		filePath: '/app/docs/[slug].md.api.ts',
	} as const;
	const roots: string[] = [];

	afterEach(() => {
		for (const root of roots.splice(0)) fileSystem.remove(root);
	});

	async function exportWith(options: {
		module?: Record<string, unknown>;
		owned?: boolean;
		existing?: string;
	}): Promise<string> {
		const outputDir = fileSystem.mkdtemp(path.join(fileSystem.tempDir(), 'eco-endpoint-export-'));
		roots.push(outputDir);
		if (options.existing) fileSystem.write(path.join(outputDir, options.existing), 'already here');
		const router = {
			templateRoutes: [route],
			appConfig: {},
			matchRequest: () =>
				options.owned === false
					? null
					: {
							requestedPathname: '/docs/intro.md',
							templateRoute: route,
							params: { slug: 'intro' },
							query: {},
						},
		} as unknown as RouteRegistry;
		const handler = new EndpointRouteHandler({
			apiRequestPipeline: new ApiRequestPipeline({
				getRenderContext: () => ({}) as RenderContext,
				getCacheService: () => null,
			}),
			importServerModule: async () =>
				options.module ?? {
					paths: () => [{ params: { slug: 'intro' } }],
					GET: defineGet({ handler: () => new Response('# Intro') }),
				},
			staticOutputDir: outputDir,
			appConfig: {} as EcoPagesAppConfig,
			notFound: async () => new Response(null, { status: 404 }),
		});
		await handler.exportStaticResponses(router, 'http://localhost:3000');
		return outputDir;
	}

	it('writes the response of each listed path', async () => {
		const outputDir = await exportWith({});

		expect(fileSystem.readFileSync(path.join(outputDir, 'docs/intro.md'))).toBe('# Intro');
	});

	it.each([
		['a path the registry does not route to this endpoint', { owned: false }, 'is not a file path owned'],
		[
			'a list that names one file twice',
			{
				module: {
					paths: () => [{ params: { slug: 'intro' } }, { params: { slug: 'intro' } }],
					GET: defineGet({ handler: () => new Response('# Intro') }),
				},
			},
			'more than once',
		],
		['a file already in the output', { existing: 'docs/intro.md' }, 'collides with'],
		[
			'a response that is not HTTP 200',
			{
				module: {
					paths: () => [{ params: { slug: 'intro' } }],
					GET: defineGet({ handler: () => new Response('gone', { status: 404 }) }),
				},
			},
			'requires HTTP 200, got 404',
		],
		[
			'a GET handler with middleware',
			{
				module: {
					paths: () => [{ params: { slug: 'intro' } }],
					GET: defineGet({ middleware: [(_context, next) => next()], handler: () => new Response('x') }),
				},
			},
			'without middleware or a schema',
		],
		[
			'a paths export that is not a function',
			{ module: { paths: [], GET: defineGet({ handler: () => new Response('x') }) } },
			'must be a function',
		],
	])('refuses %s', async (_name, options, message) => {
		await expect(exportWith(options)).rejects.toThrow(message);
	});
});

describe('findExplicitRoutesOnEndpoints', () => {
	const routes = [
		{ pathname: '/blog/[slug]/comments', filePath: '/app/blog/[slug]/comments.api.ts', role: 'endpoint' as const },
		{ pathname: '/docs/[...path]', filePath: '/app/docs/[...path].api.ts', role: 'endpoint' as const },
		{ pathname: '/about', filePath: '/app/about.tsx', role: 'page' as const },
	];

	it.each([
		{ path: '/blog/:slug/comments', file: '/app/blog/[slug]/comments.api.ts' },
		{ path: '/blog/[id]/comments', file: '/app/blog/[slug]/comments.api.ts' },
		{ path: '/docs/*', file: '/app/docs/[...path].api.ts' },
		{ path: '/docs/[...rest]', file: '/app/docs/[...path].api.ts' },
	])('treats $path as the pathname of $file', ({ path, file }) => {
		const [warning] = findExplicitRoutesOnEndpoints([{ method: 'POST', path }], routes);

		expect(warning).toContain(`POST ${path}`);
		expect(warning).toContain(file);
	});

	it.each(['/blog/:slug', '/blog/:slug/comments/:id', '/docs/:path', '/about'])('does not warn for %s', (path) => {
		expect(findExplicitRoutesOnEndpoints([{ method: 'GET', path }], routes)).toEqual([]);
	});
});
