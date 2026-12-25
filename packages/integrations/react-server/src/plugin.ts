/**
 * The config option that adds server parts and functions to the React Integration.
 *
 * @module
 */

import { assertTrustedOrigins } from '@ecopages/core/integration';
import type { ReactServerComponents } from '@ecopages/react';
import { createBrowserStubPlugin, createServerIdentityPlugin, readBrowserStub } from './build/transform-plugin.ts';
import { assertNoServerCode, writeCallableFunctions } from './build/callable-functions.ts';
import { assertMatchingReact } from './build/flight-module.ts';
import { findServerFunctions, writeFunctionRegistry } from './build/function-registry.ts';
import type { ServerFunctionsOptions } from './runtime/endpoint.ts';
import { assertFunctionLimits } from './runtime/function-limits.ts';
import { createServeIntegration } from './serve.ts';

export type ServerComponentsOptions = {
	/** What holds for every call to a `serverFunction()` and every refresh. */
	functions?: ServerFunctionsOptions;
};

/**
 * Adds `serverComponent()` and `serverFunction()` to a React app.
 *
 * @example
 * ```ts
 * reactPlugin({ router: ecoRouter(), serverComponents: serverComponents() })
 * ```
 */
export function serverComponents(options: ServerComponentsOptions = {}): ReactServerComponents {
	assertTrustedOrigins('functions.allowedOrigins', options.functions?.allowedOrigins);
	assertFunctionLimits(options.functions);
	return {
		module: '@ecopages/react-server/serve',
		serveOptions: (react) => ({ react, ...options }),
		createServeIntegration: (react, build) =>
			createServeIntegration(
				{ react, ...options },
				{
					...build,
					findFunction: (app, id) => findServerFunctions(app).find((entry) => entry.id === id),
				},
			),
		plugins: (app) => {
			assertMatchingReact();
			return [createServerIdentityPlugin(app), createBrowserStubPlugin(app)];
		},
		replaceBrowserModule: readBrowserStub,
		vendorPlugins: (app) => [createBrowserStubPlugin(app)],
		serverModules: (app) => [writeFunctionRegistry(app)],
		browserBuilt: (app, outputs) => {
			assertNoServerCode(outputs);
			writeCallableFunctions(app, outputs);
		},
		serverRequirements: (app) =>
			findServerFunctions(app).map(({ file, exportName, kind }) => ({
				source: file,
				reason:
					kind === 'function'
						? `declares the server function ${exportName}`
						: `declares ${exportName}, a server component with "refresh"`,
			})),
	};
}
