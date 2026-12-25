import { describe, expect, it } from 'vitest';
import type { StaticRoute, ViewLoader } from '../types/contracts.ts';
import type { TemplateRoute } from '../router/server/route-registry.ts';
import { assertStaticOutput, listServerRequirements, type ServerRequirementsInput } from './server-requirements.ts';

const view = (options: Record<string, unknown> = {}) => Object.assign(() => '', options);

function staticRoute(path: string, page: unknown, filePath?: string): StaticRoute {
	const loader = Object.assign(async () => ({ default: page }), { filePath }) as unknown as ViewLoader;
	return { path, loader };
}

function list(input: Partial<ServerRequirementsInput> & { pages?: Record<string, unknown> }) {
	const pages = input.pages ?? {};
	return listServerRequirements({
		templateRoutes:
			input.templateRoutes ??
			Object.keys(pages).map(
				(filePath) => ({ role: 'page', filePath }) satisfies Pick<TemplateRoute, 'role' | 'filePath'>,
			),
		serverRoutes: input.serverRoutes ?? [],
		integrationRequirements: input.integrationRequirements ?? new Map(),
		staticRoutes: input.staticRoutes ?? [],
		loadPage: async (filePath) => pages[filePath],
		defaultCacheStrategy: input.defaultCacheStrategy,
	});
}

describe('listServerRequirements', () => {
	it('needs nothing for static Pages, static app.static() views and Generated Files', async () => {
		const requirements = await list({
			templateRoutes: [
				{ role: 'page', filePath: '/app/src/pages/index.tsx' },
				{ role: 'file', filePath: '/app/src/pages/llms.txt.file.ts' },
				{ role: 'file', filePath: '/app/src/pages/docs/[...slug].md.file.ts' },
			],
			pages: { '/app/src/pages/index.tsx': view() },
			staticRoutes: [staticRoute('/about', view({ cache: 'static' }))],
		});

		expect(requirements).toEqual([]);
	});

	it('names each route that needs a server, by file or by registration', async () => {
		const requirements = await list({
			templateRoutes: [
				{ role: 'endpoint', filePath: '/app/src/pages/health.api.ts' },
				{ role: 'page', filePath: '/app/src/pages/live.tsx' },
				{ role: 'page', filePath: '/app/src/pages/gated.tsx' },
			],
			pages: {
				'/app/src/pages/live.tsx': view({ cache: 'dynamic' }),
				'/app/src/pages/gated.tsx': view({ middleware: [() => undefined] }),
			},
			serverRoutes: ['GET /api/users', 'WebSocket /ws'],
		});

		expect(requirements.map(({ source }) => source)).toEqual([
			'GET /api/users',
			'WebSocket /ws',
			'/app/src/pages/health.api.ts',
			'/app/src/pages/live.tsx',
			'/app/src/pages/gated.tsx',
		]);
	});

	it('needs a server for what an Integration says the app declares, and names the Integration', async () => {
		const integrationRequirements = new Map([
			['quiet', []],
			['orders', [{ source: '/app/src/orders.ts', reason: 'declares cancelOrder, which the browser calls' }]],
		]);

		expect(await list({ integrationRequirements })).toEqual([
			{
				source: '/app/src/orders.ts',
				reason: 'declares cancelOrder, which the browser calls (Integration "orders")',
			},
		]);
	});

	it('needs a server for a dynamic app.static() view, named by its file', async () => {
		const requirements = await list({
			staticRoutes: [
				staticRoute('/live', view({ cache: 'dynamic' }), '/app/src/views/live-view.kita.tsx'),
				staticRoute('/fresh', view({ cache: { revalidate: 60 } })),
			],
		});

		expect(requirements).toEqual([
			{
				source: '/app/src/views/live-view.kita.tsx',
				reason: 'is the view of app.static("/live"), which renders at request time: it is dynamic, revalidating or uses middleware',
			},
			{ source: 'app.static("/fresh")', reason: expect.stringContaining('app.static("/fresh")') },
		]);
	});

	it("applies the app's default Cache Strategy to Pages and views that declare none", async () => {
		const requirements = await list({
			templateRoutes: [
				{ role: 'page', filePath: '/app/src/pages/index.tsx' },
				{ role: 'file', filePath: '/app/src/pages/llms.txt.file.ts' },
			],
			pages: { '/app/src/pages/index.tsx': view(), '/app/src/pages/llms.txt.file.ts': view() },
			staticRoutes: [staticRoute('/about', view())],
			defaultCacheStrategy: 'dynamic',
		});

		expect(requirements.map(({ source }) => source)).toEqual(['/app/src/pages/index.tsx', 'app.static("/about")']);
	});
});

describe('assertStaticOutput', () => {
	const requirement = {
		source: '/app/src/pages/health.api.ts',
		reason: 'is an endpoint, which answers at request time',
	};

	it("fails a 'static' app that needs a server, naming each route", () => {
		expect(() => assertStaticOutput('static', [requirement])).toThrow(
			"build.output is 'static', but these parts of the app need a server:\n- /app/src/pages/health.api.ts is an endpoint, which answers at request time",
		);
	});

	it.each([
		['auto', [requirement]],
		['static', []],
	] as const)('lets %s output with %j through', (output, requirements) => {
		expect(() => assertStaticOutput(output, requirements)).not.toThrow();
	});
});
