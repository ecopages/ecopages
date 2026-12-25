import type { IntegrationRuntimeContext, ServeIntegration } from '@ecopages/core/integration';
import type { EcoBuildPlugin, ServerRequirement } from '@ecopages/core/integration/build';
import type { ReactNode } from 'react';
import type { ReplaceBrowserModule } from '../client-graph/boundary-plugin.ts';
import type { ReactBuildHooks, ReactServeOptions } from '../serve.ts';

type AppConfig = IntegrationRuntimeContext['appConfig'];

/**
 * What `reactPlugin({ serverComponents })` takes: the build and serve code of `@ecopages/react-server`.
 *
 * @remarks
 * The React Integration names no module of that package, so an app without the option neither installs nor loads it.
 */
export interface ReactServerComponents {
	/** The serve module a production start loads in place of `@ecopages/react/serve`. */
	module: string;
	/** The JSON options of `module`, around those of the React serve half. */
	serveOptions(react: ReactServeOptions): unknown;
	createServeIntegration(react: ReactServeOptions, build: ReactBuildHooks): ServeIntegration<ReactNode>;
	plugins(app: AppConfig): EcoBuildPlugin[];
	/**
	 * The source the browser gets in place of a module, which React's builds load instead of the author's. `plugins` has to
	 * do the same for a module that another Integration's build loads.
	 */
	replaceBrowserModule(app: AppConfig, ...module: Parameters<ReplaceBrowserModule>): ReturnType<ReplaceBrowserModule>;
	/** The browser plugins for the packages development bundles as vendors, a linked workspace package among them. */
	vendorPlugins(app: AppConfig): EcoBuildPlugin[];
	/** Modules the production server graph needs beyond what the routes import. */
	serverModules(app: AppConfig): string[];
	/** Runs in a production build once the browser scripts are written. */
	browserBuilt(app: AppConfig, outputs: readonly string[]): Promise<void> | void;
	/** What the app declares that the browser calls, so it needs a server to answer. */
	serverRequirements(app: AppConfig): ServerRequirement[];
}
