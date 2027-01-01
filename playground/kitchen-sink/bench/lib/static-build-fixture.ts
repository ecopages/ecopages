/**
 * Bootstrap helpers for static-build benchmarks.
 *
 * Uses the real kitchen-sink project (`createKitchenSinkConfig` / `eco.config.ts`)
 * with isolated dist/work dirs so bench runs do not clobber a developer's normal
 * `dist/` or `.eco/` output. Sources, routes, integrations, and processors are
 * unchanged — only artifact output paths differ.
 */

import path from 'node:path';
import { setupAppRuntimePlugins } from '../../../../packages/core/src/build/build-adapter';
import { emitProductionServerModules } from '../../../../packages/core/src/build/cache/pages-unified-graph-build';
import { NodeServerAdapter } from '../../../../packages/core/src/adapters/node/server-adapter';
import { NodeRuntimeHost } from '../../../../packages/core/src/adapters/node/runtime-host';
import { NodeHttpRequestBridge } from '../../../../packages/core/src/adapters/node/http-request-bridge';
import {
	createBuildHost,
	prepareExportDirectory,
} from '../../../../packages/core/src/adapters/shared/runtime/server-static-builder';
import { RouteRegistry } from '../../../../packages/core/src/router/server/route-registry';
import { requireAppRuntime } from '../../../../packages/core/src/config/assembly/app-runtime';
import { RouteRendererFactory } from '../../../../packages/core/src/route-renderer/route-renderer';
import { StaticSiteGenerator } from '../../../../packages/core/src/static-site-generator/static-site-generator';
import type { EcoPagesAppConfig } from '../../../../packages/core/src/config/internal-types';
import type { EcoPageComponent, EcoPageFile } from '../../../../packages/core/src/types/public-types';
import { loadKitchenSinkConfig } from './kitchen-sink-fixture';

/** Isolated artifact dirs under kitchen-sink; sources remain the full app tree. */
export const STATIC_BUILD_BENCH_SCOPE = '__bench-static-build__';
const BENCH_DIST_DIR = path.join('dist', STATIC_BUILD_BENCH_SCOPE);
const BENCH_WORK_DIR = path.join('.eco', STATIC_BUILD_BENCH_SCOPE);

let cachedBenchAdapter:
	| {
			configKey: string;
			adapter: NodeServerAdapter;
	  }
	| undefined;
let cachedGenerationStack:
	| {
			configKey: string;
			stack: {
				appConfig: EcoPagesAppConfig;
				router: RouteRegistry;
				routeRendererFactory: RouteRendererFactory;
				staticSiteGenerator: StaticSiteGenerator;
			};
	  }
	| undefined;

function getBenchConfigKey(appConfig: EcoPagesAppConfig): string {
	return `${appConfig.absolutePaths.distDir}::${appConfig.absolutePaths.workDir}`;
}

/** Kitchen-sink config with bench-scoped artifact dirs (full app, isolated output). */
export async function loadStaticBuildBenchConfig(options: { fresh?: boolean } = {}): Promise<EcoPagesAppConfig> {
	return loadKitchenSinkConfig({
		distDir: BENCH_DIST_DIR,
		workDir: BENCH_WORK_DIR,
		fresh: options.fresh,
	});
}

/** Kitchen-sink config with production `dist/` and `.eco/` paths. */
export async function loadKitchenSinkProductionConfig(options: { fresh?: boolean } = {}): Promise<EcoPagesAppConfig> {
	return loadKitchenSinkConfig({ fresh: options.fresh });
}

/** Drops the cached bench stacks so the next run starts from a new adapter and generation stack. */
export function resetBenchBuildState(): void {
	cachedBenchAdapter = undefined;
	cachedGenerationStack = undefined;
}

export async function bootstrapStaticGenerationStack(appConfig: EcoPagesAppConfig): Promise<{
	appConfig: EcoPagesAppConfig;
	router: RouteRegistry;
	routeRendererFactory: RouteRendererFactory;
	staticSiteGenerator: StaticSiteGenerator;
}> {
	const configKey = getBenchConfigKey(appConfig);
	if (cachedGenerationStack?.configKey === configKey) {
		return cachedGenerationStack.stack;
	}

	const runtimeOrigin = 'http://127.0.0.1:3000';

	requireAppRuntime(appConfig).origin = runtimeOrigin;
	await setupAppRuntimePlugins({ appConfig });

	const moduleLoader = requireAppRuntime(appConfig).moduleLoader;
	const router = new RouteRegistry({
		pagesDir: path.join(appConfig.rootDir, appConfig.srcDir, appConfig.pagesDir),
		appConfig,
		origin: runtimeOrigin,
		templatesExt: appConfig.templatesExt,
		buildMode: true,
		pageModuleAdapter: {
			loadPageModule: async (filePath) => {
				const module = await moduleLoader.importModule<EcoPageFile>(filePath);

				const page = module.default as EcoPageComponent<unknown> | undefined;

				return {
					paths: page?.paths,
					props: page?.props,
				};
			},
		},
	});
	await router.init();

	const routeRendererFactory = new RouteRendererFactory({
		appConfig,
	});
	const staticSiteGenerator = new StaticSiteGenerator({ appConfig });

	const stack = {
		appConfig,
		router,
		routeRendererFactory,
		staticSiteGenerator,
	};
	cachedGenerationStack = { configKey, stack };
	return stack;
}

/**
 * Runs static generation as `ecopages build` does: the output directory is emptied, then the server modules are
 * emitted, so every Page, the dynamic Pages that list their paths included, loads from the server-modules map.
 *
 * @remarks
 * Without the emptying, a bench process renders against the server bundle an earlier process left in the scope, and
 * React Pages fail with a null hook dispatcher.
 */
export async function runStaticSiteGeneration(
	appConfig: EcoPagesAppConfig,
	options?: {
		force?: boolean;
	},
): Promise<void> {
	prepareExportDirectory(appConfig);
	const stack = await bootstrapStaticGenerationStack(appConfig);
	await emitProductionServerModules({ appConfig, router: stack.router });

	await stack.staticSiteGenerator.run({
		router: stack.router,
		baseUrl: 'http://127.0.0.1:3000',
		routeRendererFactory: stack.routeRendererFactory,
		force: options?.force ?? false,
	});
}

export async function getStaticBuildBenchAdapter(appConfig: EcoPagesAppConfig): Promise<NodeServerAdapter> {
	const configKey = getBenchConfigKey(appConfig);
	if (cachedBenchAdapter?.configKey === configKey) {
		return cachedBenchAdapter.adapter;
	}

	const adapter = new NodeServerAdapter({
		appConfig,
		runtime: requireAppRuntime(appConfig),
		runtimeHost: new NodeRuntimeHost(new NodeHttpRequestBridge()),
		serveOptions: { hostname: '127.0.0.1', port: 0 },
		options: { watch: false },
		host: createBuildHost(),
	});

	cachedBenchAdapter = { configKey, adapter };
	return adapter;
}

/** Runs `buildStatic` on a fresh output directory, as `ecopages build` prepares it. */
export async function runBuildStatic(appConfig: EcoPagesAppConfig, options?: { force?: boolean }): Promise<void> {
	prepareExportDirectory(appConfig);
	const adapter = await getStaticBuildBenchAdapter(appConfig);
	await adapter.buildStatic({ preview: false, force: options?.force ?? false });
}

export async function loadStaticBuildBenchConfigWithScope(scope: string): Promise<EcoPagesAppConfig> {
	return loadKitchenSinkConfig({
		distDir: path.join('dist', scope),
		workDir: path.join('.eco', scope),
	});
}
