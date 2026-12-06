import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EcoPagesAppConfig } from '../../../config/internal-types.ts';
import type { RouteRegistry } from '../../../router/server/route-registry.ts';
import type { StaticGenerationRendererResolver } from '../../../route-renderer/route-renderer.ts';
import type { StaticSiteGenerator } from '../../../static-site-generator/static-site-generator.ts';
import { ServerStaticBuilder } from './server-static-builder.ts';

const events: string[] = [];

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
		dependencies: {
			router: RouteRegistry;
			routeRendererFactory: StaticGenerationRendererResolver;
			importServerModule: () => Promise<unknown>;
		},
		keepGoing: boolean | undefined,
	): Promise<void>;
};

function createBuilder(needsServerBundle = false): ServerStaticBuilder {
	const appConfig = { rootDir: '/app', distDir: 'dist', integrations: [] } as unknown as EcoPagesAppConfig;
	const staticSiteGenerator = {
		run: vi.fn(async () => {
			events.push('generate');
		}),
	} as unknown as StaticSiteGenerator;
	const builder = new ServerStaticBuilder({
		appConfig,
		runtime: {} as never,
		staticSiteGenerator,
		serveOptions: {},
		needsServerBundle,
		logger: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() } as never,
	});
	vi.spyOn(builder as unknown as ManifestStep, 'writeServerGraphDeployManifest').mockImplementation(() => {
		events.push('manifest');
	});
	return builder;
}

async function build(builder: ServerStaticBuilder, ...pages: Array<() => unknown>): Promise<void> {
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
		{ router, routeRendererFactory, importServerModule: vi.fn() },
		true,
	);
}

afterEach(() => {
	events.length = 0;
});

describe('ServerStaticBuilder with a Page that needs a server', () => {
	it('emits the server graph and files once, and writes its deploy manifest last when a Page needs a server', async () => {
		await build(createBuilder(), () => Object.assign(() => '', { cache: 'dynamic' }));

		expect(events).toEqual(['emit', 'files', 'load', 'generate', 'manifest']);
	});

	it('leaves a static build alone: no deploy manifest and no second emit', async () => {
		await build(createBuilder(), () => Object.assign(() => '', { cache: 'static' }));

		expect(events).toEqual(['emit', 'files', 'load', 'generate']);
	});

	it.each([false, true])('fails on a later Page even when the server graph is already needed (%s)', async (known) => {
		const brokenPage = new Error('Page module failed to load');
		await expect(
			build(
				createBuilder(known),
				() => Object.assign(() => '', { cache: 'dynamic' }),
				() => {
					throw brokenPage;
				},
			),
		).rejects.toBe(brokenPage);
		expect(events).toEqual(['emit', 'files', 'load', 'load']);
	});
});
