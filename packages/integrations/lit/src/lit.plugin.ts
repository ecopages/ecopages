import {
	CUSTOM_ELEMENT_SSR_PRELOAD_CACHE_SCOPES,
	invalidateCustomElementScriptPreload,
	requireAppRuntime,
	type IntegrationRuntimeContext,
} from '@ecopages/core/integration';
/**
 * This module contains the Lit plugin
 * @module
 */

import {
	IntegrationPlugin,
	type StaticExportContext,
	type StaticExportRelease,
} from '@ecopages/core/integration/build';
import { path } from '@ecopages/file-system/path';
import { LIT_PLUGIN_NAME } from './lit.constants.ts';
import { LitStaticRenderSession } from './lit-static-render-session.ts';
import { createServeIntegration, type LitOptions } from './serve.ts';

export type { LitOptions } from './serve.ts';

/**
 * The name of the Lit plugin
 */
export const PLUGIN_NAME = LIT_PLUGIN_NAME;

/**
 * The build half of the Lit Integration, around the serve half of `@ecopages/lit/serve`.
 *
 * @remarks
 * Owns the {@link LitStaticRenderSession} for static-export worker SSR. Serving
 * leaves the session unset so every Lit Page renders in-process. The serve half's renderer
 * reads the session when a Page renders, so a renderer built before
 * {@link staticExport} still observes the session once export assigns it.
 */
export class LitPlugin extends IntegrationPlugin {
	private readonly session: { current: LitStaticRenderSession | null };

	constructor(options: LitOptions = {}) {
		const session: { current: LitStaticRenderSession | null } = { current: null };
		super({
			serve: { module: '@ecopages/lit/serve', options },
			serveIntegration: createServeIntegration(options, { getRenderSession: () => session.current ?? undefined }),
		});
		this.session = session;
	}

	override hmr(context: IntegrationRuntimeContext): void {
		super.hmr(context);
		const manager = context.runtime.build?.hmr;
		if (!manager) return;
		const { customElementSsrPreloadScopes: preloadScopes, sourceKeys } = context.runtime;
		manager.onScriptEntrypointChanged?.((scriptPath) => {
			const scriptKey = sourceKeys.find(scriptPath);
			if (scriptKey === undefined) return;
			invalidateCustomElementScriptPreload(preloadScopes, scriptKey, CUSTOM_ELEMENT_SSR_PRELOAD_CACHE_SCOPES.lit);
		});
	}

	override async teardown(): Promise<void> {
		await this.session.current?.dispose();
		this.session.current = null;
		await super.teardown();
	}

	/**
	 * Starts the render worker for this export and returns a release that stops it.
	 *
	 * @remarks
	 * Serving never starts this session. Static export owns the worker for the duration of the export and
	 * releases it afterwards, so an in-process export leaves no worker thread running.
	 *
	 * The session is published only once its worker has started: the export boots while the browser graph
	 * prebuild runs, and a render that saw a half-started session would fail instead of rendering in-process.
	 */
	override async staticExport(context: StaticExportContext): Promise<StaticExportRelease> {
		const configModulePath = context.appConfig.absolutePaths.configModule ?? context.appConfig.absolutePaths.config;
		if (!configModulePath) {
			throw new Error('[ecopages][lit] Lit static export requires appConfig.absolutePaths.config');
		}

		const session = new LitStaticRenderSession();
		try {
			await session.ensureWorker({
				configModulePath,
				runtimeOrigin: context.baseUrl,
				directories: {
					distDir: path.resolve(context.appConfig.rootDir, context.appConfig.distDir),
					workDir: context.appConfig.absolutePaths.workDir,
				},
				serverGraph: requireAppRuntime(context.appConfig).serverGraph,
				sourceKeyPackages: requireAppRuntime(context.appConfig).sourceKeys.packageFolders(),
			});
		} catch (error) {
			await session.dispose();
			throw error;
		}
		this.session.current = session;

		return async () => {
			await session.dispose();
			if (this.session.current === session) {
				this.session.current = null;
			}
		};
	}
}

/**
 * Factory function to create a Lit plugin instance
 * @param options Configuration options for the Lit plugin
 * @returns A new LitPlugin instance
 */
export function litPlugin(options?: LitOptions): LitPlugin {
	return new LitPlugin(options);
}
