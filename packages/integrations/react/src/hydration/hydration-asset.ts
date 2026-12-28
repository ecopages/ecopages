/**
 * Hydration asset creation service for React integration.
 *
 * Builds the asset definitions required for client-side React rendering, at the page level and the component
 * island level: two static bootstraps, shared by every Page, and the Page and island modules they import.
 *
 * @module
 */

import { path } from '@ecopages/file-system/path';
import type { EcoComponentConfig } from '@ecopages/core';
import { contentHash, isProductionRuntime } from '@ecopages/core/integration';
import type { PageClientBuildEntry } from '@ecopages/core/integration';
import {
	APP_BROWSER_CLIENT_BUNDLE_ID,
	AssetFactory,
	locateFileAssetSource,
	requireAppRuntime,
	type AssetDefinition,
	type ProcessedAsset,
} from '@ecopages/core/integration';
import { EARLY_CLICK_RECORDER, EARLY_CLICKS_ATTRIBUTE } from '@ecopages/core/internal/server';
import type {
	AssetProcessingIntegration,
	AssetResolver,
	FileAssetSource,
	IntegrationRuntimeContext,
	ScriptAsset,
	SourceKeys,
} from '@ecopages/core/integration';
import {
	ISLAND_BOOTSTRAP_PACKAGE,
	ISLAND_BOOTSTRAP_SCRIPT_ID,
	ISLAND_HMR_SETUP_PACKAGE,
	ISLAND_MODULE_ATTRIBUTE,
	LATE_ISLAND_BOOTSTRAP_PACKAGE,
	LATE_ISLAND_BOOTSTRAP_SCRIPT_ID,
	LATE_ISLAND_MODULE_ATTRIBUTE,
	PAGE_BOOTSTRAP_PACKAGE,
	PAGE_BOOTSTRAP_SCRIPT_ID,
	PAGE_HMR_SETUP_PACKAGE,
	ROUTER_PAGE_BOOTSTRAP_PACKAGE,
} from '../bundling/bootstrap-package-paths.ts';
import type { HmrPageMetadataCache } from '../hmr/page-metadata-cache.ts';
import { REACT_REFRESH_SETUP_PACKAGE, usesReactRefresh } from '../hmr/react-refresh-packages.ts';
import {
	REACT_ISLAND_PROFILE,
	REACT_PAGE_PROFILE,
	REACT_PLUGIN_NAME,
	type ReactBundleProfileInput,
} from '../plugin/react.constants.ts';

/**
 * Configuration for the HydrationAssetService.
 */
export interface HydrationAssetServiceConfig {
	/** The app's source keys: entry names and component keys hash them, so they survive a moved project. */
	sourceKeys: SourceKeys;
	srcDir: string;
	/** Whether the Page bootstrap runs the client router. */
	hasRouter?: boolean;
	assetResolver: AssetResolver;
	assetProcessingIntegration?: AssetProcessingIntegration;
	hmrPageMetadataCache?: HmrPageMetadataCache;
	/** The app config, whose asset ledger records the outputs of the island modules. */
	appConfig?: IntegrationRuntimeContext['appConfig'];
}

/**
 * Derives the stable component key used by asset grouping and host selectors.
 *
 * @remarks
 * The key identifies the component entry. Individual SSR instances receive a
 * separate component ID, so repeated uses share browser assets without sharing
 * a React root.
 *
 * @param sourceKey - Source key of the React component file (`SourceKeys`), the same from any folder the app moves to.
 * @param config - Optional component identity used to distinguish entries.
 * @returns Stable key used in selectors and asset names.
 */
export function getIslandComponentKey(sourceKey: string, config?: EcoComponentConfig): string {
	return BigInt(`0x${contentHash(`${sourceKey}:${config?.identity?.id ?? ''}`, 16)}`).toString(10);
}

type IslandInput = { file: string; config?: EcoComponentConfig };

/** Whether the Island waits for a trigger, with its code. */
const isLateIsland = ({ config }: IslandInput): boolean => typeof config?.island === 'object';

/**
 * Manages the creation of client-side hydration assets for React pages and component islands.
 *
 * @remarks
 * A Page links one bootstrap, `@ecopages/react/page-bootstrap` or the router's, and its Page module. A Page with
 * islands also links `@ecopages/react/island-bootstrap` and each island's module. The bootstraps are package
 * scripts, the same on every Page; the modules are file entries of the app-wide build, excluded from the HTML and
 * preloaded, and the page data and the Island Hosts carry their URLs.
 */
/** A path segment of a Page named readably: letters, digits, `.` and `-`, with bracketed route params. */
const READABLE_SEGMENT = /^(?:[A-Za-z0-9.-]|\[[A-Za-z0-9.-]+\])+$/;

/** Writes every character of `key` other than a letter, digit, `.` or `-` as `_<hex code>_`, a form that reads back. */
function escapeEntryName(key: string): string {
	return key.replace(/[^A-Za-z0-9.-]/gu, (char) => `_${char.codePointAt(0)!.toString(16)}_`);
}

export class HydrationAssetService {
	private readonly config: HydrationAssetServiceConfig;

	constructor(config: HydrationAssetServiceConfig) {
		this.config = config;
	}

	private getPageBundleName(pageKey: string): string {
		return `ecopages-react-${BigInt(`0x${contentHash(pageKey, 16)}`).toString()}`;
	}

	private getIslandBundleName(sourceKey: string): string {
		return `ecopages-react-island-${BigInt(`0x${contentHash(sourceKey, 16)}`).toString()}`;
	}

	/**
	 * The grouped entry name of a Page, from its key, so a start that cannot locate the Page names it as the build did.
	 *
	 * @remarks
	 * The name is one to one with the key. A `.tsx` Page under the source folder whose path holds only letters, digits,
	 * `.`, `-` and bracketed route params is named readably, as before: `/` becomes `__` and `[x]` becomes `_x_`,
	 * which reads back unambiguously since such a path has no `_`. Any other key, such as a view of a linked package or
	 * a path with `_`, `@` or `:`, is `~` and the whole key with every other character written as `_<hex code>_`
	 * ({@link escapeEntryName}), which reads back too, and no readable name holds `~`.
	 */
	private getPageGroupedEntryName(pageKey: string): string {
		const srcKey = path.relative(this.config.sourceKeys.rootDir, this.config.srcDir);
		const inSource = pageKey.startsWith(`${srcKey}/`) ? pageKey.slice(srcKey.length + 1) : undefined;
		const stem = inSource?.endsWith('.tsx') ? inSource.slice(0, -'.tsx'.length) : undefined;
		if (stem !== undefined && stem.split('/').every((segment) => READABLE_SEGMENT.test(segment))) {
			return stem.replace(/\//g, '__').replace(/\[([^\]/]+)\]/g, '_$1_');
		}
		return `~${escapeEntryName(pageKey)}`;
	}

	private getHmrManager() {
		const hmrManager = this.config.appConfig?.appRuntime?.build?.hmr;
		return hmrManager?.isEnabled() ? hmrManager : undefined;
	}

	/**
	 * Creates the package script of one bootstrap, the same asset on every Page.
	 *
	 * @remarks
	 * The tag has one src and one id on every Page, so a navigation that brings a Page with the same bootstrap
	 * reruns it instead of loading it again, and the bootstrap reads the new Page's data.
	 *
	 * @param options.hostAttribute - Links the script only where the document has a host with this attribute: an Island
	 * of the plan can render in place, inside another one that waits, and React must not load for it.
	 */
	private createBootstrapScript(
		importPath: string,
		scriptId: string,
		{ attributes, hostAttribute }: { attributes?: Record<string, string>; hostAttribute?: string } = {},
	): AssetDefinition {
		return AssetFactory.createNodeModuleScript({
			position: 'head',
			...(hostAttribute && { requiredElementAttribute: hostAttribute }),
			importPath,
			name: scriptId,
			bundle: true,
			packageRole: 'keep-separate',
			attributes: {
				type: 'module',
				defer: '',
				'data-eco-rerun': 'true',
				'data-eco-script-id': scriptId,
				'data-eco-persist': 'true',
				...attributes,
			},
		});
	}

	/**
	 * Creates the inline script that records the clicks made on an Island Host before it hydrates.
	 *
	 * @remarks
	 * React records none itself.
	 */
	private createClickRecorderScript(): AssetDefinition {
		return AssetFactory.createInlineScript({
			content: EARLY_CLICK_RECORDER,
			requiredElementAttribute: EARLY_CLICKS_ATTRIBUTE,
			name: 'ecopages-early-clicks',
			attributes: { 'data-eco-script-id': 'ecopages-early-clicks', 'data-eco-persist': 'true' },
		});
	}

	/**
	 * Creates the development script that installs React's DevTools hook for React Refresh, which every Page that
	 * runs React links ahead of its bootstraps.
	 *
	 * @remarks
	 * React DOM connects to the hook when it evaluates, and module scripts evaluate in document order, so the hook
	 * is in place before a bootstrap loads React DOM. Production links no such script, and neither does a watch mode
	 * under a production `NODE_ENV` ({@link usesReactRefresh}).
	 */
	private createRefreshSetupScript(): AssetDefinition {
		return AssetFactory.createNodeModuleScript({
			position: 'head',
			importPath: REACT_REFRESH_SETUP_PACKAGE,
			name: 'ecopages-react-refresh-setup',
			bundle: true,
			packageRole: 'keep-separate',
			attributes: { type: 'module', 'data-eco-persist': 'true' },
		});
	}

	/**
	 * Creates the development script that gives React Pages or Island Hosts their HMR handlers, linked ahead of their
	 * bootstrap.
	 *
	 * @remarks
	 * The handlers and everything they import load only through this script, so production, which links none, builds
	 * none of it.
	 */
	private createHmrSetupScript(kind: 'page' | 'island'): AssetDefinition {
		return AssetFactory.createNodeModuleScript({
			position: 'head',
			importPath: kind === 'page' ? PAGE_HMR_SETUP_PACKAGE : ISLAND_HMR_SETUP_PACKAGE,
			name: `ecopages-react-${kind}-hmr-setup`,
			bundle: true,
			packageRole: 'keep-separate',
			attributes: { type: 'module', 'data-eco-persist': 'true' },
		});
	}

	/**
	 * The bundle options of a Page or island module, which name the React profile its plugins come from.
	 *
	 * @remarks
	 * React, React DOM and the router are ordinary packages of the build, so the bundler resolves and shares them
	 * like any other import.
	 */
	private createBundleOptions(
		componentName: string,
		profile: typeof REACT_PAGE_PROFILE | typeof REACT_ISLAND_PROFILE,
		input: ReactBundleProfileInput,
	): NonNullable<ScriptAsset['bundleOptions']> {
		return {
			naming: `${componentName}.[ext]`,
			...(isProductionRuntime() && { minify: true, treeshaking: true }),
			profile: { integration: REACT_PLUGIN_NAME, id: profile, input },
		};
	}

	/**
	 * Creates the entry of a Page or island module: the file itself, excluded from the HTML and preloaded.
	 *
	 * @remarks
	 * Outside development it is an entry of the app-wide browser build, so React and every other shared module are
	 * chunks it shares with the other entries. In development the dev transform server serves the file at its own
	 * URL, under the `page` role this service registers it with, so React's HMR strategy takes its edits.
	 *
	 * The islands of a page are those its Components declare, and a render can show fewer. An island module is therefore
	 * preloaded only when an Island Host in the HTML names its URL, in the attribute `namedBy`.
	 */
	private createModuleScript(options: {
		source: FileAssetSource;
		entryName: string;
		packageRole: 'page-module' | 'keep-separate';
		bundleOptions: NonNullable<ScriptAsset['bundleOptions']>;
		namedBy?: string;
	}): AssetDefinition {
		const { source, entryName, packageRole, bundleOptions, namedBy } = options;
		return AssetFactory.createFileScript({
			...source,
			name: entryName,
			position: 'head',
			excludeFromHtml: true,
			preload: true,
			...(namedBy && { requiredElementAttribute: namedBy, requiredElementNamesUrl: true }),
			packageRole,
			bundle: true,
			...(this.getHmrManager()
				? { hmrRole: 'page' as const }
				: { groupedBundle: { id: APP_BROWSER_CLIENT_BUNDLE_ID, entryName } }),
			bundleOptions,
			attributes: { type: 'module' },
		});
	}

	/**
	 * Creates the page browser graph dependency declarations for a React page: the Page bootstrap and the Page module.
	 *
	 * @param page - The Page's source key, or its file for a runtime identity ({@link SourceKeys.toKey})
	 *
	 * @remarks
	 * Every name and option comes from the key, so `ecopages start`, which does not locate a view of a package it
	 * never compiled, declares the Page module the build recorded.
	 */
	async createPageBrowserGraphDependencies(page: string): Promise<AssetDefinition[]> {
		const { sourceKeys } = this.config;
		const pageKey = sourceKeys.toKey(page);
		const source = locateFileAssetSource(sourceKeys, pageKey);
		const componentName = this.getPageBundleName(pageKey);
		const hmrManager = this.getHmrManager();
		if (hmrManager && source.filepath) {
			await hmrManager.registerEntrypoint(source.filepath);
			this.config.hmrPageMetadataCache?.markOwnedEntrypoint(source.filepath);
		}

		const bundleOptions = {
			...this.createBundleOptions(componentName, REACT_PAGE_PROFILE, { entrypoint: pageKey }),
			splitting: true,
		};
		const { hasRouter } = this.config;
		return [
			...(hmrManager && usesReactRefresh() ? [this.createRefreshSetupScript()] : []),
			...(hmrManager ? [this.createHmrSetupScript('page')] : []),
			this.createBootstrapScript(
				hasRouter ? ROUTER_PAGE_BOOTSTRAP_PACKAGE : PAGE_BOOTSTRAP_PACKAGE,
				PAGE_BOOTSTRAP_SCRIPT_ID,
				{
					attributes: { 'data-eco-page-bootstrap': hasRouter ? 'eco-router' : 'react' },
				},
			),
			this.createModuleScript({
				source,
				entryName: this.getPageGroupedEntryName(pageKey),
				packageRole: 'page-module',
				bundleOptions,
			}),
		];
	}

	/**
	 * Builds island and lazy-entry browser assets.
	 *
	 * @remarks
	 * Production reads island module URLs from the outputs the app-wide browser build recorded. Development keeps
	 * per-file transform URLs and starts no disk bundle.
	 */
	async buildPageClientAssets(input: {
		islands: IslandInput[];
		lazyEntries?: AssetDefinition[];
	}): Promise<ProcessedAsset[]> {
		if (!this.config.assetResolver) {
			return [];
		}

		const dependencies = [
			...(await this.collectIslandDependencies(this.uniqueIslands(input.islands))),
			...(input.lazyEntries ?? []),
		];
		if (dependencies.length === 0) {
			return [];
		}
		return this.config.assetResolver.processDependencies(dependencies, this.config.assetProcessingIntegration);
	}

	/**
	 * Collects the island bootstrap and island modules of a page for the app-wide browser build.
	 */
	async collectAppBrowserClientBuildEntries(islands: IslandInput[]): Promise<PageClientBuildEntry[]> {
		const dependencies = await this.collectIslandDependencies(this.uniqueIslands(islands));
		return dependencies.map((dependency) => ({ dependency }));
	}

	/**
	 * The bootstraps the islands need and one module per island file, however many components the file declares.
	 *
	 * @remarks
	 * In development every island file of the page is registered in one call, so their closures are crawled
	 * together and their packages join one vendor build before the HTML is sent.
	 */
	private async collectIslandDependencies(uniqueIslands: IslandInput[]): Promise<AssetDefinition[]> {
		if (uniqueIslands.length === 0) return [];

		const { sourceKeys } = this.config;
		const sources = [...new Set(uniqueIslands.map(({ file }) => file))].map((sourceKey) =>
			locateFileAssetSource(sourceKeys, sourceKey),
		);
		const files = sources.flatMap((source) => (source.filepath === undefined ? [] : [source.filepath]));
		const hmrManager = this.getHmrManager();
		if (hmrManager) {
			await hmrManager.registerEntrypoints(files);
			for (const file of files) this.config.hmrPageMetadataCache?.markOwnedEntrypoint(file);
		}
		const groupedEntrypoints = sources.map(({ sourceKey }) => sourceKey).sort();
		const modules = sources.map((source) => {
			const bundleName = this.getIslandBundleName(source.sourceKey);
			return this.createModuleScript({
				source,
				entryName: bundleName,
				packageRole: 'keep-separate',
				namedBy: ISLAND_MODULE_ATTRIBUTE,
				bundleOptions: this.createBundleOptions(bundleName, REACT_ISLAND_PROFILE, {
					entrypoint: source.sourceKey,
					groupedEntrypoints,
				}),
			});
		});
		return [
			this.createClickRecorderScript(),
			...(hmrManager && usesReactRefresh() ? [this.createRefreshSetupScript()] : []),
			...(hmrManager ? [this.createHmrSetupScript('island')] : []),
			...(uniqueIslands.some((island) => !isLateIsland(island))
				? [
						this.createBootstrapScript(ISLAND_BOOTSTRAP_PACKAGE, ISLAND_BOOTSTRAP_SCRIPT_ID, {
							hostAttribute: ISLAND_MODULE_ATTRIBUTE,
						}),
					]
				: []),
			...(uniqueIslands.some(isLateIsland)
				? [
						this.createBootstrapScript(LATE_ISLAND_BOOTSTRAP_PACKAGE, LATE_ISLAND_BOOTSTRAP_SCRIPT_ID, {
							hostAttribute: LATE_ISLAND_MODULE_ATTRIBUTE,
						}),
					]
				: []),
			...modules,
		];
	}

	/**
	 * Resolves the URL of an island module for the Island Host that names it.
	 *
	 * @remarks
	 * In development it is the dev transform URL of the file. Otherwise it is the output the app-wide browser
	 * build recorded for the file, which route preparation has already resolved for every Page and standalone declared
	 * island. A build that recorded none leaves a non-declared host without a module, so it stays server HTML; a
	 * declared `island` throws `ReactRenderError` in `ReactRenderer.buildIslandRootAttributes()`.
	 */
	async resolveIslandModuleUrl(file: string): Promise<string | undefined> {
		const hmrManager = this.getHmrManager();
		const { sourceKeys } = this.config;
		if (hmrManager) return hmrManager.registerEntrypoint(sourceKeys.resolve(file));
		const { appConfig } = this.config;
		if (!appConfig) return undefined;
		return requireAppRuntime(appConfig).processedAssets.lookupEntrySource(sourceKeys.toKey(file))?.srcUrl;
	}

	/**
	 * Keeps one entry per component; a file that declares several island components keeps each of them.
	 *
	 * @remarks
	 * An island's `file` is its identity file: a source key, or the absolute file of a runtime identity, keyed here,
	 * so every later step names the island by its key.
	 */
	private uniqueIslands(islands: IslandInput[]): IslandInput[] {
		const uniqueIslands: IslandInput[] = [];
		const seenKeys = new Set<string>();
		for (const input of islands) {
			const island = { ...input, file: this.config.sourceKeys.toKey(input.file) };
			const key = getIslandComponentKey(island.file, island.config);
			if (seenKeys.has(key)) {
				continue;
			}
			seenKeys.add(key);
			uniqueIslands.push(island);
		}
		return uniqueIslands;
	}
}
