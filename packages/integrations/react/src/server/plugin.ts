/**
 * The build half of server components and functions, which the React Integration adds for its option.
 *
 * @module
 */

import { assertTrustedOrigins, type IntegrationRuntimeContext } from '@ecopages/core/integration';
import type { EcoBuildPlugin, EcoBuildPluginBuilder, ServerRequirement } from '@ecopages/core/integration/build';
import type { Documents } from './build/document-script.ts';
import type { ReactBuildHooks, ReactServeOptions } from '../serve.ts';
import { createBrowserStubPlugin, createServerIdentityPlugin, readBrowserStub } from './build/transform-plugin.ts';
import { assertNoServerCode, writeCallableFunctions } from './build/callable-functions.ts';
import { assertMatchingReact } from './build/react-version.ts';
import { createServerEnvironmentPlugin, SERVER_ENVIRONMENT } from './build/server-environment.ts';
import { findDeclaringImport, readModuleOutline } from './build/find-calls.ts';
import { createServerImportGuardPlugin } from './build/import-guard.ts';
import { findServerFunctions, writeFunctionRegistry, type RegisteredFunction } from './build/function-registry.ts';
import { assertFunctionLimits, type ServerFunctionsOptions } from './runtime/function-limits.ts';
import { createServeIntegration } from './serve.ts';

type AppConfig = IntegrationRuntimeContext['appConfig'];

/** What `reactPlugin({ experimental: { serverComponents } })` adds to the React Integration. */
export type ServerComponents = ReturnType<typeof createServerComponents>;

/**
 * @param functions - What holds for every call to a `serverFunction()` and every refresh.
 * @param documents - The documents React compiles, which a server component may render.
 */
export function createServerComponents(functions: ServerFunctionsOptions, documents: Documents) {
	assertTrustedOrigins('experimental.serverComponents.allowedOrigins', functions.allowedOrigins);
	assertFunctionLimits(functions);
	let callable: RegisteredFunction[] = [];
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
			return [
				createServerEnvironmentPlugin(app, documents),
				createServerIdentityPlugin(app, documents),
				createBrowserStubPlugin(app, documents),
				createServerImportGuardPlugin(true),
			];
		},
		/**
		 * The imports of a module that declares server components or functions load as copies, and so do theirs, up to a
		 * `'use client'` module.
		 */
		importQuery(file: string, source: string, query: string): string {
			if (findDeclaringImport(file, source)) return SERVER_ENVIRONMENT;
			return query !== '' && readModuleOutline(file, source).directive ? '' : query;
		},
		/**
		 * The source the browser gets in place of a module, which React's builds load instead of the author's. `plugins`
		 * does the same for a module that another Integration's build loads.
		 */
		replaceBrowserModule: (
			app: AppConfig,
			build: Pick<EcoBuildPluginBuilder, 'addWatchFile' | 'resolve' | 'entrypoints'>,
			file: string,
			source: string,
		) => readBrowserStub(app, build, file, source, documents),
		/** The browser plugins for the packages development bundles as vendors, a linked workspace package among them. */
		vendorPlugins: (app: AppConfig): EcoBuildPlugin[] => [
			createBrowserStubPlugin(app, documents),
			createServerImportGuardPlugin(true),
		],
		/** Modules the production server graph needs beyond what the routes import. */
		serverModules: (app: AppConfig): string[] => [writeFunctionRegistry(app)],
		/** Runs in a production build once the browser scripts are written. */
		browserBuilt(app: AppConfig, outputs: readonly string[]): void {
			assertNoServerCode(outputs);
			callable = writeCallableFunctions(app, outputs);
		},
		/** What the scripts of {@link browserBuilt} call, so the app needs a server to answer. */
		serverRequirements: (): ServerRequirement[] =>
			callable.map(({ file, exportName, kind }) => ({
				source: file,
				reason:
					kind === 'function'
						? `declares the server function ${exportName}`
						: `declares ${exportName}, a server component with "refresh"`,
			})),
	};
}
