import { parentPort } from 'node:worker_threads';
import { loadEcoPagesConfig } from '@ecopages/core/config';
import {
	resolveIntegrationDependencies,
	restoreProductionBrowserBuild,
	setupAppRuntimeIntegrations,
	setupAppRuntimePlugins,
	teardownAppRuntimeIntegrations,
} from '@ecopages/core/build';
import { requireAppRuntime } from '@ecopages/core/integration';
import { RouteRendererFactory } from '@ecopages/core/integration';
import type { PageParams, PageQuery } from '@ecopages/core';
import type {
	LitStaticRenderResult,
	LitStaticRenderWorkerInitMessage,
	LitStaticRenderWorkerRequestMessage,
	LitStaticRenderWorkerResponseMessage,
} from './lit-static-render-protocol.ts';
import { toLitStaticRenderErrorMessage } from './lit-static-render-error.ts';
import { toLitStaticRenderResult } from './lit-static-render-result.ts';

type LoadedAppConfig = Awaited<ReturnType<typeof loadEcoPagesConfig>>;

let appConfig: LoadedAppConfig | null = null;
let routeRendererFactory: RouteRendererFactory | null = null;
let appBrowserBuildRestore: Promise<void> | undefined;
let activeRenders = 0;
let shutdownRequested = false;
let resolveRendersIdle: (() => void) | undefined;

/**
 * Loads app config in the worker isolate and bootstraps rendering.
 *
 * @remarks
 * Processor `.setup()` is skipped here because the main thread already prepared disk artifacts
 * before static export started the Lit worker (`ECOPAGES_LIT_STATIC_RENDER_WORKER`). Integrations
 * still need setup in this isolate before route renderers are created. Its `'browser-build'` runtime resolves their
 * global scripts once {@link restoreAppBrowserBuild} has restored the browser build.
 */
async function initializeWorker(message: LitStaticRenderWorkerInitMessage): Promise<void> {
	appConfig = await loadEcoPagesConfig({
		configFile: message.configModulePath,
		directories: message.directories,
		globalScriptResolution: 'browser-build',
	});
	const runtime = requireAppRuntime(appConfig);
	runtime.serverGraph = message.serverGraph;
	runtime.sourceKeys.adoptPackageFolders(message.sourceKeyPackages);
	runtime.origin = message.runtimeOrigin;
	runtime.staticGenerationActive = true;

	await setupAppRuntimePlugins({
		appConfig,
	});
	await setupAppRuntimeIntegrations({ appConfig });

	routeRendererFactory = new RouteRendererFactory({
		appConfig,
	});
}

/**
 * Restores the production app-wide browser build once, before the first render.
 *
 * @remarks
 * Static export starts the worker before the main thread builds the app browser client and writes its asset ledger,
 * so the worker restores the ledger on its first render instead of at init. It reads the ledger of the build it
 * renders for, whose directories the main thread passed at init, so an older build in the configured output cannot
 * leak in. A Lit Page then links the same outputs as every other Page. The ledger stays unsealed: the export
 * still processes the dependencies only rendering reveals. Each Integration's global scripts are resolved after the
 * restore, not at init, so the worker never bundles them on its own into `dist/`.
 */
function restoreAppBrowserBuild(config: LoadedAppConfig): Promise<void> {
	appBrowserBuildRestore ??= (async () => {
		await restoreProductionBrowserBuild(config, { seal: false });
		await resolveIntegrationDependencies({ appConfig: config });
	})();
	return appBrowserBuildRestore;
}

async function renderPage(filePath: string, params: PageParams, query?: PageQuery): Promise<LitStaticRenderResult> {
	if (!routeRendererFactory || !appConfig) {
		throw new Error('Lit static render worker is not initialized');
	}
	await restoreAppBrowserBuild(appConfig);

	const result = await routeRendererFactory.getPageRenderer(filePath).execute({
		file: filePath,
		params,
		query,
	});

	return toLitStaticRenderResult(result);
}

async function shutdownWorker(): Promise<void> {
	shutdownRequested = true;
	if (activeRenders > 0) {
		await new Promise<void>((resolve) => {
			resolveRendersIdle = resolve;
		});
	}

	try {
		if (appConfig) {
			await teardownAppRuntimeIntegrations({ appConfig });
		}
		postMessage({ type: 'shutdown-complete' });
	} catch (error) {
		const errorMessage = error instanceof Error ? error.message : String(error);
		postMessage({ type: 'error', message: errorMessage });
	} finally {
		parentPort?.close();
	}
}

function postMessage(message: LitStaticRenderWorkerResponseMessage): void {
	parentPort?.postMessage(message);
}

if (!parentPort) {
	throw new Error('Lit static render worker must be started as a worker thread');
}

parentPort.on('message', async (message: LitStaticRenderWorkerRequestMessage) => {
	try {
		if (message.type === 'init') {
			await initializeWorker(message);
			postMessage({ type: 'ready' });
			return;
		}

		if (message.type === 'shutdown') {
			await shutdownWorker();
			return;
		}

		if (message.type === 'render') {
			if (shutdownRequested) {
				throw new Error('Lit static render worker is shutting down');
			}

			activeRenders += 1;
			try {
				const result = await renderPage(message.filePath, message.params, message.query);
				postMessage({ type: 'result', id: message.id, ...result });
			} finally {
				activeRenders -= 1;
				if (activeRenders === 0) {
					resolveRendersIdle?.();
					resolveRendersIdle = undefined;
				}
			}
		}
	} catch (error) {
		postMessage(toLitStaticRenderErrorMessage(error, message.type === 'render' ? message.id : undefined));
	}
});
