import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EcoPagesAppConfig } from '../../../config/internal-types.ts';
import type { RouteMatch, RouteRegistry, TemplateRoute } from '../../../router/server/route-registry.ts';
import { createGeneratedFile } from '../../../types/generated-file.ts';
import { GeneratedFileRouteHandler } from './generated-file-route-handler.ts';
import type { RequestPath } from '../../../router/server/request-path.ts';
import { matchUrl, requestPathOf } from '../../../router/server/request-path.test-utils.ts';

const roots: string[] = [];

afterEach(() => {
	vi.unstubAllEnvs();
	for (const root of roots.splice(0)) fileSystem.remove(root);
});

function tempOutput(): string {
	const outputDir = fileSystem.mkdtemp(path.join(fileSystem.tempDir(), 'eco-generated-files-'));
	roots.push(outputDir);
	return outputDir;
}

const notesRoute = {
	pathname: '/notes/[name].txt',
	kind: 'dynamic',
	role: 'file',
	filePath: '/app/notes/[name].txt.file.ts',
	paramNames: ['name'],
} as const satisfies TemplateRoute;

const listedNotes = createGeneratedFile({
	paths: async () => [{ params: { name: 'listed' } }],
	content: ({ params }) => `note ${String(params.name)}`,
});

/** Routes `/<prefix>/<name>.<ext>` to `route`, as the Route Registry does for one Generated File. */
function routerFor(route: TemplateRoute): RouteRegistry {
	const [, prefix] = route.pathname.split('/');
	const router = {
		templateRoutes: [route],
		appConfig: {},
		origin: 'http://localhost:3000',
		matchPath: ({ segments }: RequestPath): RouteMatch | null => {
			if (route.kind === 'exact') {
				return `/${segments.join('/')}` === route.pathname
					? { requestedPathname: route.pathname, templateRoute: route, params: {}, query: {} }
					: null;
			}
			if (segments[0] !== prefix || segments.length !== 2) return null;
			const extension = path.extname(route.pathname);
			const name = String(segments[1]);
			return name.endsWith(extension)
				? {
						requestedPathname: `/${segments.join('/')}`,
						templateRoute: route,
						params: { [route.paramNames[0]!]: name.slice(0, -extension.length) },
						query: {},
					}
				: null;
		},
	};
	return router as unknown as RouteRegistry;
}

function createHandler(
	module: Record<string, unknown> | (() => Record<string, unknown>),
	options: { route?: TemplateRoute; outputDir?: string } = {},
): GeneratedFileRouteHandler {
	const router = routerFor(options.route ?? notesRoute);
	return new GeneratedFileRouteHandler({
		importServerModule: async () => (typeof module === 'function' ? module() : module),
		staticOutputDir: options.outputDir ?? '/app/dist/client',
		appConfig: { appRuntime: { router, origin: 'http://localhost:3000' } } as unknown as EcoPagesAppConfig,
		notFound: async (request) => new Response(request.method === 'HEAD' ? null : 'app 404 page', { status: 404 }),
	});
}

function matchFor(route: TemplateRoute, url: string): RouteMatch {
	const match = matchUrl(routerFor(route), url);
	if (!match) throw new Error(`no match for ${url}`);
	return match;
}

async function writeWith(
	declared: unknown,
	options: { route?: TemplateRoute; existing?: Record<string, string>; owned?: boolean } = {},
): Promise<string> {
	const route = options.route ?? notesRoute;
	const outputDir = tempOutput();
	for (const [file, content] of Object.entries(options.existing ?? {})) {
		fileSystem.write(path.join(outputDir, file), content);
	}
	const router = routerFor(route);
	if (options.owned === false) router.matchPath = () => null;
	await createHandler({ default: declared }, { route, outputDir }).writeFiles(router, 'http://localhost:3000');
	return outputDir;
}

describe('GeneratedFileRouteHandler in development', () => {
	const request = (url: string, init?: RequestInit) =>
		createHandler({ default: listedNotes }).handleMatch(
			matchFor(notesRoute, url),
			new Request(url, init),
			requestPathOf(url),
		);

	it('answers a listed path with its content, the content type of its extension and an ETag', async () => {
		const response = await request('http://localhost/notes/listed.txt');

		expect(response.status).toBe(200);
		expect(await response.text()).toBe('note listed');
		expect(response.headers.get('Content-Type')).toBe('text/plain');
		expect(response.headers.get('ETag')).toMatch(/^".+"$/u);
	});

	it('reads the file of an exact route by its Site Path, and nothing for a dynamic route or no match', async () => {
		const route: TemplateRoute = {
			pathname: '/404.html',
			kind: 'exact',
			role: 'file',
			filePath: '/app/404.html.file.ts',
			paramNames: [],
		};
		const exact = createHandler({ default: createGeneratedFile({ content: () => 'generated 404' }) }, { route });

		expect(await exact.readFile('/404.html')).toBe('generated 404');
		expect(await exact.readFile('/403.html')).toBeUndefined();
		expect(await createHandler({ default: listedNotes }).readFile('/notes/listed.txt')).toBeUndefined();
	});

	it('ignores the query string, which never reaches content', async () => {
		const plain = await request('http://localhost/notes/listed.txt');
		const queried = await request('http://localhost/notes/listed.txt?q=other');

		expect(await queried.text()).toBe('note listed');
		expect(queried.headers.get('ETag')).toBe(plain.headers.get('ETag'));
	});

	it('answers a percent-encoded spelling of a listed path', async () => {
		expect(await (await request('http://localhost/notes/%6cisted.txt')).text()).toBe('note listed');
	});

	it.each(['GET', 'HEAD'])('answers a %s of a path it does not list with the app 404', async (method) => {
		const response = await request('http://localhost/notes/unlisted.txt', { method });

		expect(response.status).toBe(404);
		expect(await response.text()).toBe(method === 'HEAD' ? '' : 'app 404 page');
	});

	it('refuses a method other than GET or HEAD', async () => {
		const response = await request('http://localhost/notes/listed.txt', { method: 'POST' });

		expect(response.status).toBe(405);
		expect(response.headers.get('Allow')).toBe('GET, HEAD');
	});

	it('answers a listed path, and nothing for an unlisted one, for Markdown negotiation', async () => {
		const handler = createHandler({ default: listedNotes });
		const listed = 'http://localhost/notes/listed.txt';
		const unlisted = 'http://localhost/notes/unlisted.txt';

		expect(
			await (
				await handler.answerFile(matchFor(notesRoute, listed), new Request(listed), requestPathOf(listed))
			)?.text(),
		).toBe('note listed');
		expect(
			await handler.answerFile(matchFor(notesRoute, unlisted), new Request(unlisted), requestPathOf(unlisted)),
		).toBeUndefined();
	});
});

describe('GeneratedFileRouteHandler in production', () => {
	it('serves the written file without importing the module, and answers a missing one with 404', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const outputDir = tempOutput();
		fileSystem.write(path.join(outputDir, 'notes/listed.txt'), 'note written');
		const handler = createHandler(
			() => {
				throw new Error('a production start never imports a Generated File');
			},
			{ outputDir },
		);
		const listed = 'http://localhost/notes/listed.txt';
		const missing = 'http://localhost/notes/missing.txt';

		const response = await handler.handleMatch(
			matchFor(notesRoute, listed),
			new Request(listed),
			requestPathOf(listed),
		);

		expect(await response.text()).toBe('note written');
		expect(
			(await handler.handleMatch(matchFor(notesRoute, missing), new Request(missing), requestPathOf(missing)))
				.status,
		).toBe(404);
		expect(
			await handler.answerFile(matchFor(notesRoute, missing), new Request(missing), requestPathOf(missing)),
		).toBeUndefined();
	});
});

describe('GeneratedFileRouteHandler in development and production', () => {
	it('answers with the same bytes, content type and ETag that production serves from the written file', async () => {
		const url = 'http://localhost/notes/listed.txt';
		const outputDir = await writeWith(listedNotes);
		const dev = await createHandler({ default: listedNotes }).handleMatch(
			matchFor(notesRoute, url),
			new Request(url),
			requestPathOf(url),
		);
		vi.stubEnv('NODE_ENV', 'production');
		const start = await createHandler({}, { outputDir }).handleMatch(
			matchFor(notesRoute, url),
			new Request(url),
			requestPathOf(url),
		);

		expect(await start.text()).toBe(await dev.text());
		expect(start.headers.get('Content-Type')).toBe(dev.headers.get('Content-Type'));
		expect(start.headers.get('ETag')).toBe(dev.headers.get('ETag'));
	});
});

describe('GeneratedFileRouteHandler.writeFiles', () => {
	const exactRoute = {
		pathname: '/llms.txt',
		kind: 'exact',
		role: 'file',
		filePath: '/app/llms.txt.file.ts',
		paramNames: [],
	} as const satisfies TemplateRoute;
	const jsonRoute = {
		pathname: '/search-index.json',
		kind: 'exact',
		role: 'file',
		filePath: '/app/search-index.json.file.ts',
		paramNames: [],
	} as const satisfies TemplateRoute;
	const binaryRoute = { ...exactRoute, pathname: '/logo.png', filePath: '/app/logo.png.file.ts' } as const;

	it('writes the file of each listed path', async () => {
		const outputDir = await writeWith(listedNotes);

		expect(fileSystem.readFileSync(path.join(outputDir, 'notes/listed.txt'))).toBe('note listed');
	});

	it('writes an exact route once, with no paths', async () => {
		const outputDir = await writeWith(createGeneratedFile({ content: () => '# Index' }), { route: exactRoute });

		expect(fileSystem.readFileSync(path.join(outputDir, 'llms.txt'))).toBe('# Index');
	});

	it('writes bytes as they are', async () => {
		const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]);
		const outputDir = await writeWith(createGeneratedFile({ content: async () => bytes }), { route: binaryRoute });

		expect([...fileSystem.readFileAsBuffer(path.join(outputDir, 'logo.png'))]).toEqual([...bytes]);
	});

	it.each([
		[
			{ terms: ['a', 'b'], count: 2, nested: { ok: true, skipped: undefined } },
			'{"terms":["a","b"],"count":2,"nested":{"ok":true}}',
		],
		['{"already":"text"}', '{"already":"text"}'],
		[null, 'null'],
	])('writes %j on a .json route as %s', async (content, written) => {
		const outputDir = await writeWith(createGeneratedFile({ content: () => content }), { route: jsonRoute });

		expect(fileSystem.readFileSync(path.join(outputDir, 'search-index.json'))).toBe(written);
	});

	it.each([
		['a Map', new Map([['a', 1]]), 'content returned a Map at $'],
		['a Response', new Response('x'), 'content returned a Response at $'],
		['a function', { build: () => 1 }, 'content returned function at $.build'],
		['a non-finite number', [1, Number.NaN], 'content returned NaN at $[1]'],
		['a class instance', { at: new (class Clock {})() }, 'content returned a Clock at $.at'],
	])('refuses %s on a .json route', async (_name, content, message) => {
		await expect(
			writeWith(createGeneratedFile({ content: () => content as never }), { route: jsonRoute }),
		).rejects.toThrow(`/app/search-index.json.file.ts: ${message}, which is not a JSON value.`);
	});

	it('refuses a circular JSON value', async () => {
		const value: Record<string, unknown> = {};
		value.self = value;

		await expect(
			writeWith(createGeneratedFile({ content: () => value as never }), { route: jsonRoute }),
		).rejects.toThrow('content returned a circular reference at $.self');
	});

	it('refuses a JSON value on a route whose extension is not .json', async () => {
		await expect(
			writeWith(createGeneratedFile({ content: () => ({ a: 1 }) }), { route: exactRoute }),
		).rejects.toThrow(
			'/app/llms.txt.file.ts: content returned an object; a .txt Generated File takes a string or a Uint8Array, and only a .json one takes a JSON value.',
		);
	});

	it.each([
		[
			'a default export that is not eco.file()',
			{ content: () => 'x' },
			'exports eco.file({ content }) as its default export',
		],
		[
			'a dynamic route without paths',
			createGeneratedFile({ content: () => 'x' }),
			'"/notes/[name].txt" has Params, so its eco.file() needs paths',
		],
		[
			'a list that names one file twice',
			createGeneratedFile({
				paths: async () => [{ params: { name: 'a' } }, { params: { name: 'a' } }],
				content: () => 'x',
			}),
			'"paths" lists "/notes/a.txt" more than once',
		],
		[
			'a paths that throws, naming the file',
			createGeneratedFile({
				paths: async () => {
					throw new Error('no index');
				},
				content: () => 'x',
			}),
			'/app/notes/[name].txt.file.ts: paths failed: no index',
		],
	])('refuses %s', async (_name, declared, message) => {
		await expect(writeWith(declared)).rejects.toThrow(message);
	});

	it('refuses paths on an exact route', async () => {
		await expect(
			writeWith(createGeneratedFile({ paths: async () => [{ params: {} }], content: () => 'x' }), {
				route: exactRoute,
			}),
		).rejects.toThrow('"/llms.txt" has no Params, so its eco.file() takes no paths. Remove paths.');
	});

	it('refuses a path the registry does not route to this Generated File', async () => {
		await expect(writeWith(listedNotes, { owned: false })).rejects.toThrow(
			'"/notes/listed.txt" is not a file path owned by this Generated File',
		);
	});

	it.each([
		[
			'a file a Page, a public file or another Generated File already wrote',
			{ 'notes/listed.txt': 'page' },
			'notes/listed.txt',
		],
		['a file where a folder of its path should be', { notes: 'a file' }, 'notes'],
	])('refuses to overwrite %s', async (_name, existing, taken) => {
		const failure = writeWith(listedNotes, { existing });

		await expect(failure).rejects.toThrow('the Generated File "/notes/listed.txt" collides with');
		await expect(failure).rejects.toThrow(taken);
	});
});
