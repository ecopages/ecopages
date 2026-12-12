import { path } from '@ecopages/file-system/path';
import { joinBasePath } from '../../utils/base-path.ts';
import type { EcoComponent, EcoComponentConfig, ResolvedLazyTrigger } from '../../types/contracts.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import type {
	AssetDefinition,
	AssetProcessingIntegration,
	AssetResolver,
	ProcessedAsset,
} from '../../assets/asset-processing-service/index.ts';
import { resolveAssetProcessingIntegration } from '../../assets/asset-processing-service/asset-processing-integration.ts';
import { prepareAssetDependencies } from '../../assets/asset-processing-service/asset-resolver.ts';
import { getAssetDependencyKey } from '../../assets/asset-processing-service/asset-dependency-keys.ts';
import { contentHash } from '../../utils/content-hash.ts';
import { isProductionRuntime } from '../../utils/runtime.ts';
import { fileAssetPath } from '../../assets/asset-processing-service/file-asset-source.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import { isBundleableScript } from '../../assets/asset-processing-service/bundleable-script.ts';
import { AssetFactory } from '../../assets/asset-processing-service/index.ts';
import { buildResolvedLazyTriggers, type ResolvedLazyGroup } from './lazy-trigger-planning.ts';
import { collectComponentDependencies } from './component-dependency-collection.ts';
import { ComponentDeclarationStore } from './component-declarations.ts';
import { getComponentOwner } from '../../eco/component-identity.ts';
import { findConsecutivePlainStylesheets, packagePageDependencies } from './page-dependency-bundling.ts';
import { appLogger } from '../../global/app-logger.ts';
import { getStylesheetKinds } from '../../plugins/stylesheet-kinds.ts';
import type { LazyGroup } from './lazy-entry-collection.ts';
import {
	getResolvedLazyTriggers,
	setPendingLazyClientAssets,
	setResolvedLazyTriggers,
} from '../../eco/component-internal-state.ts';

export const DEPENDENCY_ERRORS = {
	INVALID_STYLESHEET_ENTRY: 'Invalid stylesheet dependency entry: expected src or content',
	INVALID_SCRIPT_ENTRY:
		'Invalid script dependency entry: expected `src`, a file in a `.script.ts`, or `content`, an authored classic script',
	LAZY_SCRIPT_MISSING_SRC:
		'A lazy script dependency entry in dependencies.scripts requires a `src` file and cannot carry `content`',
} as const;

function resolveLazyScripts(appConfig: EcoPagesAppConfig, componentDir: string, scripts: string[]): string {
	const getSafeFileName = (filepath: string): string => {
		const EXTENSIONS_TO_JS = ['ts', 'tsx'];
		const safe = filepath.replace(new RegExp(`\\.(${EXTENSIONS_TO_JS.join('|')})$`), '.js');
		return safe.startsWith('./') ? safe.slice(2) : safe;
	};

	const baseDir = componentDir.split(appConfig.srcDir)[1] ?? '';
	const resolvedPaths = scripts.map((script) => {
		const relativePath = [AssetFactory.RESOLVED_ASSETS_DIR, baseDir, getSafeFileName(script)]
			.filter(Boolean)
			.join('/')
			.replace(/\/+/g, '/');

		return joinBasePath(appConfig.basePath, `/${relativePath.replace(/^\/+/, '')}`);
	});

	return resolvedPaths.join(',');
}

const pendingLazyGroupsByConfig = new WeakMap<NonNullable<EcoComponent['config']>, Map<string, LazyGroup>>();
function isLazyClientScript(dep: AssetDefinition): boolean {
	return dep.kind === 'script' && Boolean(dep.attributes?.['data-eco-lazy-key']);
}

/**
 * The runs of stylesheets a sealed start warns about at most, once each, per {@link DependencyResolverService}: one per
 * integration renderer, so a process with several integrations can log this many for each.
 */
export const MAX_UNRECORDED_LIST_WARNINGS = 64;

export class DependencyResolverService {
	private appConfig: EcoPagesAppConfig;
	private assetResolver: AssetResolver;
	private readonly assetProcessingIntegration?: AssetProcessingIntegration;
	private readonly declarations: ComponentDeclarationStore;
	/** The runs of stylesheets a sealed start already warned about ({@link warnUnrecordedPackagedList}). */
	private readonly warnedPackagedLists = new Set<string>();

	private getAssetProcessingIntegration(name: string): AssetProcessingIntegration | undefined {
		return resolveAssetProcessingIntegration(name, this.assetProcessingIntegration, this.appConfig.integrations);
	}

	/**
	 * Creates the dependency resolver used by route and component rendering.
	 *
	 * @remarks
	 * The resolver stays intentionally separate from HTML rendering so component
	 * dependency collection, lazy trigger grouping, and processed-asset generation
	 * can evolve without changing renderer implementations.
	 *
	 * Authored inline scripts are checked by the build runtime's parser (`BuildRuntime.checkInlineScript`) when one is
	 * attached at construction; a sealed start has none and serves them as the build checked them.
	 */
	constructor(
		appConfig: EcoPagesAppConfig,
		assetResolver: AssetResolver,
		assetProcessingIntegration?: AssetProcessingIntegration,
	) {
		this.appConfig = appConfig;
		this.assetResolver = assetResolver;
		this.assetProcessingIntegration = assetProcessingIntegration;
		const runtime = requireAppRuntime(appConfig);
		this.declarations = new ComponentDeclarationStore({
			keys: runtime.sourceKeys,
			checkInlineScript: runtime.build?.checkInlineScript,
			resolveLazyScripts: (componentDir, scripts) => this.resolveLazyScripts(componentDir, scripts),
			errors: {
				invalidStylesheetEntry: DEPENDENCY_ERRORS.INVALID_STYLESHEET_ENTRY,
				invalidScriptEntry: DEPENDENCY_ERRORS.INVALID_SCRIPT_ENTRY,
				lazyScriptMissingSrc: DEPENDENCY_ERRORS.LAZY_SCRIPT_MISSING_SRC,
			},
		});
	}

	/**
	 * Resolves one dependency path relative to the component that declared it.
	 */
	resolveDependencyPath(componentDir: string, pathUrl: string): string {
		return path.join(path.resolve(this.appConfig.rootDir, componentDir), pathUrl);
	}

	/**
	 * Maps lazy script source entries to deterministic fallback public URLs
	 * used when bundling output URLs are unavailable.
	 */
	resolveLazyScripts(componentDir: string, scripts: string[]): string {
		return resolveLazyScripts(this.appConfig, componentDir, scripts);
	}

	/**
	 * Collects and processes component dependencies (styles, scripts, modules).
	 *
	 * @remarks
	 * Lazy client entries are held on the component config so the page client
	 * build can emit them in the same grouped Rolldown graph as islands.
	 * Route preparation may already have resolved trigger ids; those stay on
	 * the config so later SSR can stamp `data-eco-trigger` onto serialized HTML.
	 */
	async processComponentDependencies(
		components: Array<EcoComponent | Partial<EcoComponent> | undefined | null>,
		integrationName: string,
	): Promise<ProcessedAsset[]> {
		return this.processPreparedDependencies(components, integrationName, false);
	}

	/**
	 * Processes dependencies from a component list that already came from a prepared graph walk.
	 *
	 * @remarks
	 * With `declarationOrder`, the result follows the order of the collected dependencies, as the asset ledger
	 * records them (see {@link AssetResolver.processDependenciesInDeclarationOrder}).
	 */
	async processPreparedComponentDependencies(
		components: Array<EcoComponent | Partial<EcoComponent> | undefined | null>,
		integrationName: string,
		declarationOrder = false,
	): Promise<ProcessedAsset[]> {
		return this.processPreparedDependencies(components, integrationName, true, declarationOrder);
	}

	/**
	 * Returns the scripts that processing `components` would bundle, without processing anything.
	 *
	 * @remarks
	 * Each script is prepared as asset processing prepares it, so its dependency key is the one rendering later looks
	 * up in `AppRuntime.processedAssets`. The production prebuild hands them to the app-wide browser build.
	 */
	collectBundleableScripts(
		components: Array<EcoComponent | Partial<EcoComponent> | undefined | null>,
		integrationName: string,
		skipNestedComponents: boolean,
	): AssetDefinition[] {
		const { dependencies } = this.collectDependencies(components, integrationName, skipNestedComponents);
		const eagerDeps = this.packageDependencies(dependencies, integrationName).filter(
			(dep) => !isLazyClientScript(dep),
		);
		return prepareAssetDependencies(
			eagerDeps,
			this.getAssetProcessingIntegration(integrationName),
			requireAppRuntime(this.appConfig).sourceKeys,
		).filter(isBundleableScript);
	}

	/** Returns the stylesheet files processing `components` would deliver to the Page, without processing anything. */
	collectDeliveredStylesheets(
		components: Array<EcoComponent | Partial<EcoComponent> | undefined | null>,
		integrationName: string,
		skipNestedComponents: boolean,
	): string[] {
		const { dependencies } = this.collectDependencies(components, integrationName, skipNestedComponents);
		const keys = requireAppRuntime(this.appConfig).sourceKeys;
		const files = new Set<string>();
		for (const dependency of dependencies) {
			if (dependency.kind === 'stylesheet' && dependency.source === 'file') {
				files.add(fileAssetPath(keys, dependency));
			}
		}
		return [...files];
	}

	private bundlesPageDependencies(integrationName: string): boolean {
		return (
			this.appConfig.integrations?.find((integration) => integration.name === integrationName)
				?.bundlesPageDependencies ?? false
		);
	}

	private packageDependencies(dependencies: AssetDefinition[], integrationName: string): AssetDefinition[] {
		return packagePageDependencies(
			dependencies,
			this.bundlesPageDependencies(integrationName),
			requireAppRuntime(this.appConfig).sourceKeys,
			getStylesheetKinds(this.appConfig),
		);
	}

	/**
	 * Collects lazy client entries from prepared graph nodes without processing eager assets.
	 *
	 * @remarks Nodes without lazy scripts hold no lazy entries, so a list without any is not collected.
	 */
	prepareLazyClientDependencies(
		components: Array<EcoComponent | Partial<EcoComponent> | undefined | null>,
		integrationName: string,
	): AssetDefinition[] {
		const declaresLazyScripts = components.some(
			(component) => component?.config && (this.declarations.get(component.config)?.lazyScripts.length ?? 0) > 0,
		);
		if (!declaresLazyScripts) return [];
		const { dependencies, lazyScriptsByConfig } = this.collectDependencies(components, integrationName, true);
		const lazyDependencies = dependencies.filter(isLazyClientScript);
		this.storePendingLazyClientDependencies(lazyScriptsByConfig, lazyDependencies);
		return lazyDependencies;
	}

	/**
	 * Processes the dependencies `components` declare, packaging them first when the Integration bundles Page
	 * dependencies in production.
	 *
	 * @remarks
	 * Packaging reads the stylesheet sources to decide and build each Page stylesheet bundle, which a deploy may not
	 * hold. So `ecopages build` records the processed result of every list it packages under the list's key
	 * ({@link packagedDependenciesKey}), and a sealed start replays that record instead of packaging: it renders the
	 * stylesheets the build rendered whether or not the source tree is deployed beside `dist/`. A shell, resolved in declaration order,
	 * has a record of its own and is not recorded here.
	 *
	 * A list the build never rendered, such as one a Dynamic Page's `dependencies()` returns for one request, has no
	 * bundle, since a bundle exists only once processed: a sealed start serves each of its dependencies from its own
	 * recorded output, and fails as for any dependency when one is missing; once served, it warns
	 * ({@link warnUnrecordedPackagedList}).
	 */
	private async processPreparedDependencies(
		components: Array<EcoComponent | Partial<EcoComponent> | undefined | null>,
		integrationName: string,
		skipNestedComponents: boolean,
		declarationOrder = false,
	): Promise<ProcessedAsset[]> {
		const { dependencies, lazyScriptsByConfig } = this.collectDependencies(
			components,
			integrationName,
			skipNestedComponents,
		);
		const integration = this.getAssetProcessingIntegration(integrationName);
		const ledger = requireAppRuntime(this.appConfig).processedAssets;
		const bundles = isProductionRuntime() && this.bundlesPageDependencies(integrationName);
		const key =
			bundles && !declarationOrder ? this.packagedDependenciesKey(dependencies, integrationName) : undefined;
		const recorded = key !== undefined && ledger.isSealed ? ledger.lookupPackaged(key) : undefined;
		const packagedDependencies =
			bundles && !ledger.isSealed ? this.packageDependencies(dependencies, integrationName) : dependencies;
		const lazyDeps = packagedDependencies.filter(isLazyClientScript);
		this.storePendingLazyClientDependencies(lazyScriptsByConfig, lazyDeps);
		if (recorded) return recorded;

		const eagerDeps = packagedDependencies.filter((dep) => !isLazyClientScript(dep));
		const assets = declarationOrder
			? await this.assetResolver.processDependenciesInDeclarationOrder(eagerDeps, integration)
			: await this.assetResolver.processDependencies(eagerDeps, integration);
		if (key !== undefined && ledger.isRecordingBuild) ledger.recordPackaged(key, assets);
		if (key !== undefined && ledger.isSealed) this.warnUnrecordedPackagedList(dependencies);
		return assets;
	}

	/** Names one ordered dependency list of `integrationName` for `ProcessedAssetLedger.recordPackaged`. */
	private packagedDependenciesKey(dependencies: AssetDefinition[], integrationName: string): string {
		const { sourceKeys } = requireAppRuntime(this.appConfig);
		const keys = dependencies.map((dependency) => getAssetDependencyKey(dependency, sourceKeys));
		return `${integrationName}:${contentHash(keys.join('\n'), 16)}`;
	}

	/**
	 * Warns, once per run of stylesheets, that a sealed start served a list the build never rendered without the Page
	 * stylesheet the build would have bundled from it.
	 *
	 * @remarks
	 * It runs once each stylesheet of the list was served from its own output, so a list that fails, as one naming a
	 * stylesheet the build never processed does, gives no warning. Only a list with consecutive plain stylesheets could
	 * have been bundled ({@link findConsecutivePlainStylesheets}, the check packaging makes), so any other list is served
	 * as the build would have served it, and gives no warning. The warnings are told apart by those stylesheets, not by
	 * the list, and stop after {@link MAX_UNRECORDED_LIST_WARNINGS} for this resolver: a Dynamic Page can return a new
	 * list for each request, and the resolver keeps every run it warned about.
	 */
	private warnUnrecordedPackagedList(dependencies: AssetDefinition[]): void {
		if (this.warnedPackagedLists.size >= MAX_UNRECORDED_LIST_WARNINGS) return;
		const stylesheets = findConsecutivePlainStylesheets(dependencies, getStylesheetKinds(this.appConfig));
		if (stylesheets.length === 0) return;
		const ledger = requireAppRuntime(this.appConfig).processedAssets;
		const names = stylesheets.map((stylesheet) => ledger.describe(stylesheet)).join(', ');
		if (this.warnedPackagedLists.has(names)) return;
		this.warnedPackagedLists.add(names);
		appLogger.warn(
			`The production build never rendered the Page stylesheets ${names} together, so ecopages start serves each one on its own instead of one bundle. Render the Page in the build, for example as a static Page, for one bundle.`,
		);
	}

	private storePendingLazyClientDependencies(
		lazyScriptsByConfig: Map<NonNullable<EcoComponent['config']>, Map<string, LazyGroup>>,
		lazyDependencies: AssetDefinition[],
	): void {
		for (const [config, lazyGroupsMap] of lazyScriptsByConfig) {
			pendingLazyGroupsByConfig.set(config, lazyGroupsMap);
			const lazyKeys = new Set(
				[...lazyGroupsMap.values()].flatMap((group) => group.scripts.map((script) => script.lazyKey)),
			);
			setPendingLazyClientAssets(
				config,
				lazyDependencies.filter((dependency) => {
					const lazyKey =
						dependency.kind === 'script' ? dependency.attributes?.['data-eco-lazy-key'] : undefined;
					return Boolean(lazyKey && lazyKeys.has(lazyKey));
				}),
			);
		}
	}

	/**
	 * Resolves pending lazy triggers from processed grouped-build URLs.
	 *
	 * @remarks
	 * The pending entries and groups of a config are a function of its declarations, and a config is
	 * shared by every render that includes the component. Resolving does not consume them: a render
	 * that finishes first must not take the entries away from an overlapping render that has already
	 * collected the same component but not yet planned its client assets.
	 */
	applyPendingLazyTriggers(
		processedAssets: ProcessedAsset[],
		configs: Iterable<EcoComponentConfig | undefined>,
	): ResolvedLazyTrigger[] {
		const lazyKeyToOutputUrl = new Map<string, string>();
		for (const dependency of processedAssets) {
			if (dependency.kind !== 'script' || !dependency.srcUrl) {
				continue;
			}
			const lazyKey = dependency.attributes?.['data-eco-lazy-key'];
			if (lazyKey) {
				lazyKeyToOutputUrl.set(lazyKey, dependency.srcUrl);
			}
		}

		const triggers: ResolvedLazyTrigger[] = [];
		for (const config of configs) {
			if (!config) {
				continue;
			}
			const lazyGroupsMap = pendingLazyGroupsByConfig.get(config);
			if (!lazyGroupsMap) {
				const resolvedTriggers = getResolvedLazyTriggers(config);
				if (resolvedTriggers?.length) {
					triggers.push(...resolvedTriggers);
				}
				continue;
			}

			const rawGroups: ResolvedLazyGroup[] = [];
			for (const group of lazyGroupsMap.values()) {
				const resolvedUrls = group.scripts
					.map(({ lazyKey, fallbackUrl }) => lazyKeyToOutputUrl.get(lazyKey) ?? fallbackUrl)
					.filter((url): url is string => Boolean(url && url.length > 0));

				if (resolvedUrls.length === 0) {
					continue;
				}

				rawGroups.push({ lazy: group.lazy, scripts: Array.from(new Set(resolvedUrls)) });
			}

			const resolvedTriggers = buildResolvedLazyTriggers(config, rawGroups);
			setResolvedLazyTriggers(config, resolvedTriggers);
			if (resolvedTriggers?.length) {
				triggers.push(...resolvedTriggers);
			}
		}

		return triggers;
	}

	/**
	 * Whether `component` ships a browser script of its own, which makes its render an Island Host.
	 *
	 * @remarks
	 * It reads the declarations of the component and of its nested components of the same Integration, excluding
	 * Foreign Children: a component without scripts that wraps an island is not an island itself.
	 */
	componentShipsScript(component: EcoComponent | Partial<EcoComponent>, integrationName: string): boolean {
		const visited = new Set<EcoComponentConfig>();
		const shipsScript = (config: EcoComponentConfig | undefined, isRoot: boolean): boolean => {
			if (!config || visited.has(config)) return false;
			visited.add(config);
			if (!isRoot && getComponentOwner(config, integrationName) !== integrationName) return false;
			const declarations = this.declarations.get(config);
			if (!declarations) return false;
			return (
				declarations.declaresScript ||
				(config.dependencies?.components ?? []).some((child) => shipsScript(child?.config, false))
			);
		};
		return shipsScript(component.config, true);
	}

	private collectDependencies(
		components: Array<EcoComponent | Partial<EcoComponent> | undefined | null>,
		integrationName: string,
		skipNestedComponents = false,
	) {
		return collectComponentDependencies({
			components,
			integrationName,
			declarations: this.declarations,
			skipNestedComponents,
		});
	}
}
