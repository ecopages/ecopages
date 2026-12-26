import type { BuildEnvironment, BuildOptions, BuildTranspileOptions } from '../contracts/build-contracts.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { getNodeEnvironment } from '../../environment.ts';
import { BASE_PATH_ENV, BASE_URL_ENV } from '../../utils/base-path.ts';

export function resolveTranspileOptions(environment: BuildEnvironment): BuildTranspileOptions {
	return {
		target: environment === 'browser' ? 'browser' : 'node',
		format: 'esm',
		sourcemap: 'none',
	};
}

/**
 * Replaces `import.meta.env.NODE_ENV` and `process.env.NODE_ENV` with the current Node environment, and
 * `process.env.__ECOPAGES_BASE_PATH__` with the app's `basePath`, and `process.env.__ECOPAGES_BASE_URL__` with
 * `globalThis.location.origin`, in browser code. Any other variable of `process.env` is `undefined` there.
 *
 * @remarks
 * CommonJS packages such as React pick their development or production build from `process.env.NODE_ENV`. Defining it
 * for every browser build gives the app-wide build, route builds and the development vendor graph the same choice;
 * Rolldown would otherwise choose by `minify`. The Base Path constant is what `getBasePath()` reads, so a component
 * renders the same path on the server and after hydration. The `baseUrl` constant, which `getBaseUrl()` reads, is the
 * page's own origin instead of the recorded `baseUrl`: a start can serve the same bundles on another origin
 * (`ECOPAGES_BASE_URL`), and `ecopages dev` learns its origin only once it binds. Absolute URLs built from it can
 * therefore differ between the server render and the browser.
 *
 * A browser has no `process`, and packages read settings from `process.env` in code both sides run. The object in its
 * place lets them take their default, and holds no other value of the server.
 */
function createBrowserEnvironmentDefines(appConfig: EcoPagesAppConfig): Record<string, string> {
	const nodeEnvironment = JSON.stringify(getNodeEnvironment() ?? 'development');
	return {
		'import.meta.env.NODE_ENV': nodeEnvironment,
		'process.env.NODE_ENV': nodeEnvironment,
		[`process.env.${BASE_PATH_ENV}`]: JSON.stringify(appConfig.basePath),
		[`process.env.${BASE_URL_ENV}`]: 'globalThis.location.origin',
		'process.env': JSON.stringify({ NODE_ENV: getNodeEnvironment() ?? 'development' }),
	};
}

export function resolveBuildEnvironmentOptions(
	environment: BuildEnvironment,
	appConfig: EcoPagesAppConfig,
): Omit<BuildOptions, 'entrypoints'> {
	return {
		environment,
		root: appConfig.rootDir,
		...resolveTranspileOptions(environment),
		minify: false,
		...(environment === 'browser' ? { define: createBrowserEnvironmentDefines(appConfig) } : {}),
		...(environment === 'server' ? { externalPackages: true } : {}),
	};
}
