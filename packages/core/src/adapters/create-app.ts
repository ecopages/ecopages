import { finalizeEcoPagesConfig } from '../config/assembly/finalize-config.ts';
import { loadEcoPagesConfig } from '../config/load-eco-config.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { parseCliArgs } from '../utils/parse-cli-args.ts';
import { createNodeApp } from './node/create-app.ts';
import type { EcopagesApp } from './node/create-app.ts';
import {
	assertCliConfigChoice,
	assertDevelopmentRuntime,
	type EcopagesAppOptions,
} from './create-app-from-server-graph.ts';
import { createBuildHost } from './shared/runtime/server-static-builder.ts';
import { createDevHost } from '../dev.ts';

export { EcopagesApp } from './node/create-app.ts';
export type { AppStartInfo, OnAppStartCallback } from './node/create-app.ts';
export type { OnStopCallback } from './node/app-stop.ts';
export type { EcopagesAppOptions } from './create-app-from-server-graph.ts';

async function resolveAppConfig(options: EcopagesAppOptions): Promise<EcoPagesAppConfig> {
	if (options.appConfig) {
		return options.appConfig;
	}

	assertCliConfigChoice(options, undefined);

	if (options.userConfig) {
		return await finalizeEcoPagesConfig(options.userConfig);
	}

	return await loadEcoPagesConfig({ configFile: options.configFile });
}

/**
 * Creates and initializes an EcoPages application instance.
 *
 * @remarks
 * Ecopages reads its command-line options once while creating the app and ignores unknown options.
 * In standard applications, `createApp()` resolves `eco.config.ts` from the project root (or
 * through `ECOPAGES_CONFIG_FILE` or the explicit `configFile` option).
 *
 * `ecopages dev`, `build`, `start` and a preview that builds run `app.ts` from a server graph, which binds this call
 * to `createAppFromServerGraph` from `@ecopages/core/serve`. Run from source, this entry hands the app the build host,
 * so `ecopages preview --serve-only` and hosts outside the CLI can still build, and the dev host to an app whose
 * config holds a dev server graph. `ecopages preview --serve-only` runs `app.ts` from source, and `ecopages types`
 * runs the source entry that writes types. Development requires the dev server graph built by `ecopages dev`.
 * In production, inline handlers answer at once. A route that loads a Page or a handler module uses the server
 * modules `ecopages build` emits into `dist/server`.
 *
 * @example Default usage in `app.ts`
 * ```typescript
 * import { createApp } from '@ecopages/core/create-app';
 *
 * const app = await createApp();
 * app.get('/api/health', (context) => context.response.json({ status: 'ok' }));
 * await app.start();
 * ```
 *
 * @example With a custom config file path
 * ```typescript
 * const app = await createApp({ configFile: 'eco.custom.config.ts' });
 * ```
 *
 * @example In tests or a host outside the ecopages CLI, with inline user config (the CLI builds from the config
 * file, so `userConfig` fails under every `ecopages` command)
 * ```typescript
 * const app = await createApp({
 *   userConfig: {
 *     rootDir: import.meta.dirname,
 *     integrations: [ecopagesJsxPlugin()],
 *   },
 * });
 * ```
 */
export async function createApp(options: EcopagesAppOptions = {}): Promise<EcopagesApp> {
	const cliArgs = parseCliArgs();
	const appConfig = await resolveAppConfig(options);
	assertDevelopmentRuntime(appConfig, cliArgs.dev);
	const devHost = appConfig.appRuntime?.devServerGraph ? createDevHost() : {};
	return createNodeApp({
		appConfig,
		serverOptions: options.serverOptions,
		cliArgs,
		host: { ...createBuildHost(), ...devHost },
		cacheStore: options.cache?.store,
	});
}
