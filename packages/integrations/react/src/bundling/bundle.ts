/**
 * Bundle configuration service for React integration.
 *
 * Encapsulates all build plugin creation and bundle options
 * for client-side React component builds.
 *
 * @module
 */

import {
	type ClientGraphBoundaryEntry,
	createClientGraphBoundaryPlugin,
	createForeignBoundaryPlugin,
	createForeignJsxScope,
	createReactModuleSource,
} from '../client-graph/boundary-plugin.ts';
import { createForeignModuleReader } from '../client-graph/foreign-module.ts';
import { findJsxExtensionOwner, getHostScopedJsxOwnershipPlugins } from '@ecopages/core/build';
import { findIntegrationForFile, isProductionRuntime } from '@ecopages/core/serve';
import type { EcoBuildPlugin, IntegrationRuntimeContext } from '@ecopages/core/integration';

/**
 * Configuration for the BundleService.
 */
export interface BundleServiceConfig {
	rootDir: string;
	appConfig: IntegrationRuntimeContext['appConfig'];
	hostIntegrationName: string;
	getMdxLoaderPlugin?: () => EcoBuildPlugin;
}

/**
 * Manages bundle configuration and plugin creation for React page/component builds.
 */
export class BundleService {
	private readonly config: BundleServiceConfig;
	private readonly foreignJsxOverridePlugin: EcoBuildPlugin | undefined;
	/**
	 * @remarks
	 * One instance for every entry: its options do not depend on the entry, and core merges the entries of a
	 * build by plugin identity, so a fresh instance per entry would run its transform once per React page.
	 */
	private readonly foreignBoundaryPlugin: EcoBuildPlugin;
	private mdxLoaderPlugin: EcoBuildPlugin | null | undefined;

	constructor(config: BundleServiceConfig) {
		this.config = config;
		const projectRoot = config.appConfig?.absolutePaths?.projectDir ?? config.rootDir;
		const integrations = config.appConfig?.integrations ?? [];
		const isForeignFile = (filePath: string) => {
			const owner = findIntegrationForFile(integrations, filePath);
			return owner !== undefined && owner.name !== config.hostIntegrationName;
		};
		const foreignModuleOf = createForeignModuleReader({
			rootDir: config.appConfig?.rootDir ?? config.rootDir,
			integrationOf: (filePath) => findIntegrationForFile(integrations, filePath)?.name,
		});
		const reactModuleSource = createReactModuleSource({ projectRoot, isForeignFile, foreignModuleOf });
		[this.foreignJsxOverridePlugin] = getHostScopedJsxOwnershipPlugins(
			config.appConfig,
			config.hostIntegrationName,
			{
				name: 'react-renderer-foreign-jsx-override',
				scope: createForeignJsxScope({
					projectRoot,
					hostIntegrationName: config.hostIntegrationName,
					reactModuleSource,
					findForeignOwner: (filePath) => {
						const owner = findJsxExtensionOwner(config.appConfig, filePath);
						return owner === config.hostIntegrationName ? undefined : owner;
					},
				}),
			},
		);
		this.foreignBoundaryPlugin = createForeignBoundaryPlugin({ projectRoot, isForeignFile, foreignModuleOf });
	}

	/**
	 * Creates bundle options for a page or component entry.
	 *
	 * @remarks
	 * React, React DOM and the router are ordinary packages of the build, so the bundler resolves and shares them
	 * like any other import.
	 *
	 * @param componentName - Generated unique component name for output naming
	 * @returns Bundle options object for the build adapter
	 */
	async createBundleOptions(
		componentName: string,
		entrypoint?: ClientGraphBoundaryEntry,
		groupedEntrypoints?: readonly ClientGraphBoundaryEntry[],
	): Promise<Record<string, unknown>> {
		return {
			mainFields: ['module', 'browser', 'main'],
			naming: `${componentName}.[ext]`,
			...(isProductionRuntime() && {
				minify: true,
				treeshaking: true,
			}),
			plugins: this.createClientBuildPlugins({ entrypoint, groupedEntrypoints }),
		};
	}

	private createClientBuildPlugins(options: {
		entrypoint?: ClientGraphBoundaryEntry;
		groupedEntrypoints?: readonly ClientGraphBoundaryEntry[];
	}): EcoBuildPlugin[] {
		const graphBoundaryPlugin = createClientGraphBoundaryPlugin({
			projectRoot: this.config.appConfig?.absolutePaths?.projectDir ?? this.config.rootDir,
			absWorkingDir: this.config.rootDir,
			entrypoint: options.entrypoint,
			groupedEntrypoints: options.groupedEntrypoints,
		});

		const mdxPlugin = this.getMdxLoaderPlugin();
		return [
			...(this.foreignJsxOverridePlugin ? [this.foreignJsxOverridePlugin] : []),
			graphBoundaryPlugin,
			this.foreignBoundaryPlugin,
			...(mdxPlugin ? [mdxPlugin] : []),
		];
	}

	private getMdxLoaderPlugin(): EcoBuildPlugin | undefined {
		if (this.mdxLoaderPlugin === undefined) {
			this.mdxLoaderPlugin = this.config.getMdxLoaderPlugin?.() ?? null;
		}
		return this.mdxLoaderPlugin ?? undefined;
	}
}
