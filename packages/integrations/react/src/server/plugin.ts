/**
 * The build half of server components and functions, which the React Integration adds for its option.
 *
 * @module
 */

import { assertTrustedOrigins, type IntegrationRuntimeContext } from '@ecopages/core/integration';
import type { EcoBuildPlugin, ServerRequirement } from '@ecopages/core/integration/build';
import type { ReactBuildHooks, ReactServeOptions } from '../serve.ts';
import { createBrowserStubPlugin, createServerIdentityPlugin, readBrowserStub } from './build/transform-plugin.ts';
import { assertNoServerCode, writeCallableFunctions } from './build/callable-functions.ts';
import { assertMatchingReact } from './build/flight-module.ts';
import { createServerImportGuardPlugin } from './build/import-guard.ts';
import { findServerFunctions, writeFunctionRegistry } from './build/function-registry.ts';
import { assertFunctionLimits, type ServerFunctionsOptions } from './runtime/function-limits.ts';
import { createServeIntegration } from './serve.ts';

type AppConfig = IntegrationRuntimeContext['appConfig'];

/** What `reactPlugin({ experimental: { serverComponents } })` adds to the React Integration. */
export type ServerComponents = ReturnType<typeof createServerComponents>;

/** @param functions - What holds for every call to a `serverFunction()` and every refresh. */
export function createServerComponents(functions: ServerFunctionsOptions = {}) {
	assertTrustedOrigins('experimental.serverComponents.allowedOrigins', functions.allowedOrigins);
	assertFunctionLimits(functions);
	return {
		/** The serve module a production start loads in place of `@ecopages/react/serve`. */
		module: '@ecopages/react/server/serve',
		serveOptions: (react: ReactServeOptions) => ({ react, functions }),
		createServeIntegration: (react: ReactServeOptions, build: ReactBuildHooks) =>
			createServeIntegration(
				{ react, functions },
				{
					...build,
					findFunction: (app, id) => findServerFunctions(app).find((entry) => entry.id === id),
				},
			),
		plugins(app: AppConfig): EcoBuildPlugin[] {
			assertMatchingReact();
			return [createServerIdentityPlugin(app), createBrowserStubPlugin(app), createServerImportGuardPlugin(true)];
		},
		/**
		 * The source the browser gets in place of a module, which React's builds load instead of the author's. `plugins`
		 * does the same for a module that another Integration's build loads.
		 */
		replaceBrowserModule: readBrowserStub,
		/** The browser plugins for the packages development bundles as vendors, a linked workspace package among them. */
		vendorPlugins: (app: AppConfig): EcoBuildPlugin[] => [
			createBrowserStubPlugin(app),
			createServerImportGuardPlugin(true),
		],
		/** Modules the production server graph needs beyond what the routes import. */
		serverModules: (app: AppConfig): string[] => [writeFunctionRegistry(app)],
		/** Runs in a production build once the browser scripts are written. */
		browserBuilt(app: AppConfig, outputs: readonly string[]): void {
			assertNoServerCode(outputs);
			writeCallableFunctions(app, outputs);
		},
		/** What the app declares that the browser calls, so it needs a server to answer. */
		serverRequirements: (app: AppConfig): ServerRequirement[] =>
			findServerFunctions(app).map(({ file, exportName, kind }) => ({
				source: file,
				reason:
					kind === 'function'
						? `declares the server function ${exportName}`
						: `declares ${exportName}, a server component with "refresh"`,
			})),
	};
}
