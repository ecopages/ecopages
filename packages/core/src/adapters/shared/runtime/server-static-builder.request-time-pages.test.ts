import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EcoPagesAppConfig } from '../../../config/internal-types.ts';
import type { RouteRegistry } from '../../../router/server/route-registry.ts';
import type { StaticGenerationRendererResolver } from '../../../route-renderer/route-renderer.ts';
import type { StaticSiteGenerator } from '../../../static-site-generator/static-site-generator.ts';
import type { ServerRequirement } from '../../../build/server-requirements.ts';
import { ServerStaticBuilder } from './server-static-builder.ts';

const events: string[] = [];

let distDir = '';

beforeEach(() => {
	distDir = mkdtempSync(path.join(tmpdir(), 'ecopages-export-'));
});

vi.mock('../../../build/cache/pages-unified-graph-build.ts', () => ({
	shouldBuildPagesUnifiedGraph: () => true,
	emitProductionServerModules: vi.fn(async () => {
		events.push('emit');
	}),
}));
vi.mock('../../../build/app-build-manifest-runtime.ts', () => ({
	setupAppRuntimeIntegrations: vi.fn(async () => {}),
}));
vi.mock('../../../build/production-route-list.ts', () => ({ writeProductionRouteList: vi.fn() }));
vi.mock('../../../build/copy-server-files.ts', () => ({
	copyDeclaredServerFiles: vi.fn(async () => {
		events.push('files');
	}),
}));
vi.mock('../../../build/production-asset-ledger.ts', () => ({ writeProductionAssetLedger: vi.fn() }));
vi.mock('../../../html-pages/html-page-module-script-state.ts', () => ({
	getPrebuiltHtmlPageModuleScriptUrls: vi.fn(async () => []),
}));

type ManifestStep = { writeServerGraphDeployManifest(): void };
type BuildStep = {
	buildPreparedExport(
		baseUrl: string,
		force: boolean,
		dependencies: Parameters<ServerStaticBuilder['build']>[1],
		keepGoing: boolean | undefined,
	): Promise<void>;
};

function createBuilder(
	serverRoutes: string[] = [],
	output: 'auto' | 'static' = 'auto',
	declared: ServerRequirement[] = [],
): ServerStaticBuilder {
	const appConfig = {
		rootDir: '/app',
		distDir: 'dist',
		integrations: [{ name: 'orders', listServerRequirements: () => declared }],
		build: { standalone: false, output },
		absolutePaths: { distDir },
	} as unknown as EcoPagesAppConfig;
	const staticSiteGenerator = {
		run: vi.fn(async () => {
			events.push('generate');
		}),
		writeDefaults: vi.fn(() => {
			events.push('defaults');
		}),
	} as unknown as StaticSiteGenerator;
	const builder = new ServerStaticBuilder({
		appConfig,
		runtime: {} as never,
		staticSiteGenerator,
		serveOptions: {},
		serverRoutes,
		logger: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() } as never,
	});
	vi.spyOn(builder as unknown as ManifestStep, 'writeServerGraphDeployManifest').mockImplementation(() => {
		events.push('manifest');
	});
	return builder;
}

async function build(builder: ServerStaticBuilder, ...pages: Array<() => unknown>): Promise<void> {
	await buildWith(
		builder,
		async () => {
			events.push('generated files');
		},
		...pages,
	);
}

async function buildWith(
	builder: ServerStaticBuilder,
	writeGeneratedFiles: () => Promise<void>,
	...pages: Array<() => unknown>
): Promise<void> {
	const router = {
		templateRoutes: pages.map((_, index) => ({
			pathname: `/page-${index}`,
			kind: 'exact',
			role: 'page',
			filePath: `src/pages/page-${index}.tsx`,
		})),
	} as unknown as RouteRegistry;
	const routeRendererFactory = {
		getPageRenderer: () => ({
			loadPageModule: async (filePath: string) => {
				const index = router.templateRoutes.findIndex((route) => route.filePath === filePath);
				events.push('load');
				return { default: pages[index]!() };
			},
		}),
	} as unknown as StaticGenerationRendererResolver;
	await (builder as unknown as BuildStep).buildPreparedExport(
		'http://localhost:3000',
		false,
		{ router, routeRendererFactory, importServerModule: vi.fn(), writeGeneratedFiles },
		true,
	);
}

afterEach(() => {
	events.length = 0;
	rmSync(distDir, { recursive: true, force: true });
});

describe('ServerStaticBuilder hashed asset indexes', () => {
	it.each([
		['static', false],
		['auto', true],
	] as const)("keeps them out of the export only with build.output: 'static' (%s)", async (output, kept) => {
		mkdirSync(path.join(distDir, 'assets', 'styles'), { recursive: true });
		const indexes = ['assets', 'assets/styles'].map((folder) =>
			path.join(distDir, folder, '.ecopages-hashed-assets'),
		);
		for (const index of indexes) writeFileSync(index, '[]');

		await build(createBuilder([], output), () => Object.assign(() => '', { cache: 'static' }));

		expect(indexes.map((index) => existsSync(index))).toEqual([kept, kept]);
	});
});

describe('ServerStaticBuilder with a Page that needs a server', () => {
	it('emits the server graph and files once, and writes its deploy manifest last when a Page needs a server', async () => {
		await build(createBuilder(), () => Object.assign(() => '', { cache: 'dynamic' }));

		expect(events).toEqual(['emit', 'files', 'load', 'generate', 'generated files', 'defaults', 'manifest']);
	});

	it('leaves a static build alone: no deploy manifest and no second emit', async () => {
		await build(createBuilder(), () => Object.assign(() => '', { cache: 'static' }));

		expect(events).toEqual(['emit', 'files', 'load', 'generate', 'generated files', 'defaults']);
	});

	it('writes no deploy manifest when a Generated File fails', async () => {
		const failure = new Error('src/pages/llms.txt.file.ts: content failed');

		await expect(
			buildWith(
				createBuilder(['GET /api/health']),
				async () => {
					throw failure;
				},
				() => Object.assign(() => '', { cache: 'static' }),
			),
		).rejects.toBe(failure);
		expect(events).toEqual(['emit', 'files', 'load', 'generate']);
	});

	it("fails a build.output: 'static' app with a Page that needs a server, naming the file", async () => {
		await expect(
			build(createBuilder([], 'static'), () => Object.assign(() => '', { cache: 'dynamic' })),
		).rejects.toThrow(
			/build\.output is 'static'[\s\S]*src\/pages\/page-0\.tsx is a Page that renders at request time/u,
		);
		expect(events).not.toContain('generate');
	});

	it('needs a server for a static site when an Integration names what the app declares for one', async () => {
		const page = () => Object.assign(() => '', { cache: 'static' });
		const declared = [{ source: 'src/orders.ts', reason: 'declares cancelOrder, which the browser calls' }];

		await build(createBuilder([], 'auto', declared), page);
		expect(events.at(-1)).toBe('manifest');

		await expect(build(createBuilder([], 'static', declared), page)).rejects.toThrow(
			`- src/orders.ts declares cancelOrder, which the browser calls (Integration "orders")\n`,
		);
	});

	it('writes the deploy manifest for an app whose only request-time route is a dynamic app.static() view', async () => {
		const liveView = Object.assign(() => '', { cache: 'dynamic' as const });
		await (createBuilder() as unknown as BuildStep).buildPreparedExport(
			'http://localhost:3000',
			false,
			{
				router: { templateRoutes: [] } as unknown as RouteRegistry,
				routeRendererFactory: {} as StaticGenerationRendererResolver,
				importServerModule: vi.fn(),
				staticRoutes: [{ path: '/live', loader: async () => ({ default: liveView }) }],
				writeGeneratedFiles: async () => {
					events.push('generated files');
				},
			},
			true,
		);

		expect(events).toEqual(['emit', 'files', 'generate', 'generated files', 'defaults', 'manifest']);
	});

	it.each([[[]], [['GET /api/health']]])(
		'fails on a later Page even when the server graph is already needed (%j)',
		async (serverRoutes) => {
			const brokenPage = new Error('Page module failed to load');
			await expect(
				build(
					createBuilder(serverRoutes),
					() => Object.assign(() => '', { cache: 'dynamic' }),
					() => {
						throw brokenPage;
					},
				),
			).rejects.toBe(brokenPage);
			expect(events).toEqual(['emit', 'files', 'load', 'load']);
		},
	);
});
