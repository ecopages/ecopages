/**
 * The build half of React's bundle profiles: the plugins a React Page or island module is bundled with.
 *
 * @remarks
 * Only the build imports it. The renderer names a profile ({@link REACT_PAGE_PROFILE}, {@link REACT_ISLAND_PROFILE})
 * and the React plugin maps it to these plugins when core bundles the module.
 *
 * @module
 */

import {
	createClientGraphBoundaryPlugin,
	createForeignBoundaryPlugin,
	type ReplaceBrowserModule,
	createForeignJsxScope,
	createReactModuleSource,
} from '../client-graph/boundary-plugin.ts';
import { createForeignModuleReader } from '@ecopages/core/integration/browser-graph';
import { findJsxExtensionOwner, getHostScopedJsxOwnershipPlugins } from '@ecopages/core/build';
import { findIntegrationForFile, type SourceKeys } from '@ecopages/core/serve';
import { locateFileAssetSource, type BundleProfile, type IntegrationRuntimeContext } from '@ecopages/core/integration';
import { type EcoBuildPlugin } from '@ecopages/core/integration/build';
import { REACT_ISLAND_PROFILE, REACT_PAGE_PROFILE, type ReactBundleProfileInput } from '../plugin/react.constants.ts';

/**
 * Configuration for the BundleService.
 */
export interface BundleServiceConfig {
	rootDir: string;
	appConfig: IntegrationRuntimeContext['appConfig'];
	/** Locates the entries a profile names by source key. */
	sourceKeys: SourceKeys;
	hostIntegrationName: string;
	getMdxLoaderPlugin?: () => EcoBuildPlugin;
	replaceModule?: ReplaceBrowserModule;
}

/**
 * Creates the build plugins of React's bundle profiles.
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
	 * The plugins of a React Page or island profile: the foreign JSX override, the client-graph boundary of its
	 * entries, the foreign boundary and, with MDX enabled, the MDX loader.
	 *
	 * @throws When the profile is not one of React's.
	 */
	createProfilePlugins(profile: BundleProfile): EcoBuildPlugin[] {
		if (profile.id !== REACT_PAGE_PROFILE && profile.id !== REACT_ISLAND_PROFILE) {
			throw new Error(`[ReactPlugin] Unknown bundle profile "${profile.id}".`);
		}
		const { entrypoint, groupedEntrypoints } = profile.input as ReactBundleProfileInput;
		const locate = (sourceKey: string) => locateFileAssetSource(this.config.sourceKeys, sourceKey);
		const graphBoundaryPlugin = createClientGraphBoundaryPlugin({
			projectRoot: this.config.appConfig?.absolutePaths?.projectDir ?? this.config.rootDir,
			absWorkingDir: this.config.rootDir,
			entrypoint: locate(entrypoint),
			groupedEntrypoints: groupedEntrypoints?.map(locate),
			replaceModule: this.config.replaceModule,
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
