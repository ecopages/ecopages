/**
 * React HMR Strategy
 *
 * Handles hot module replacement for React components.
 * Triggers module invalidation on changes to ensure fresh component re-renders.
 *
 * @module
 */

import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';

import { type HmrAction } from '@ecopages/core/integration';
import { HmrStrategy, HmrStrategyType } from '@ecopages/core/integration/build';
import { isRegisteredScriptEntrypoint } from '@ecopages/core/integration/build';
import { DEV_TRANSFORM_URL_PREFIX } from '@ecopages/core/integration/build';
import { isPathInside } from '@ecopages/core/build';
import type {
	DevTransformFileAccess,
	DevTransformVendorEntries,
	EcoBuildPlugin,
} from '@ecopages/core/integration/build';
import { Logger } from '@ecopages/logger';
import type { DefaultHmrContext } from '@ecopages/core/integration';
import {
	createClientGraphBoundaryPlugin,
	createForeignBoundaryPlugin,
	type ReplaceBrowserModule,
} from '../client-graph/boundary-plugin.ts';
import {
	createForeignModuleReader,
	foreignBoundaryVariant,
	type ForeignModule,
} from '@ecopages/core/integration/browser-graph';
import { REACT_PLUGIN_NAME } from '../plugin/react.constants.ts';
import type { ReactRouterAdapter } from '../contracts/router-adapter.ts';
import { getReactBrowserPackages } from '../bundling/bootstrap-package-paths.ts';
import type { HmrPageMetadataCache } from './page-metadata-cache.ts';
import { buildReactDevTransformPlugins, type ReactHmrBuildTarget } from './react-hmr-dev-transform-plugins.ts';
import { exportsOnlyComponents, withRefreshUpdate } from './react-refresh.ts';
import { REACT_REFRESH_PACKAGES, usesReactRefresh } from './react-refresh-packages.ts';
import {
	buildHmrAction,
	collectHmrUpdateUrls,
	ensureWatchedEntrypointOwnership,
	resolveRequestedTargets,
	scanDependencyHits,
	type HmrProcessContext,
} from './hmr-strategy-process.ts';

const appLogger = new Logger('[ReactHmrStrategy]');

export interface ReactHmrStrategyOptions {
	context: DefaultHmrContext;
	projectRoot?: string;
	pageMetadataCache: HmrPageMetadataCache;
	routerAdapter?: ReactRouterAdapter;
	getMdxLoaderPlugin?: () => EcoBuildPlugin;
	ownedTemplateExtensions?: string[];
	allTemplateExtensions?: string[];
	/** The Integration that owns a file, so React names a foreign Eco Component by its identity. */
	integrationOf: (filePath: string) => string | undefined;
	replaceModule?: ReplaceBrowserModule;
}

/**
 * Strategy for handling React component HMR updates.
 */
export class ReactHmrStrategy extends HmrStrategy {
	readonly type = HmrStrategyType.INTEGRATION;
	private readonly getMdxLoaderPlugin?: () => EcoBuildPlugin;
	private readonly projectRoot: string;
	private readonly ownedTemplateExtensions: Set<string>;
	private readonly allTemplateExtensions: string[];
	private readonly context: DefaultHmrContext;
	private readonly pageMetadataCache: HmrPageMetadataCache;
	private readonly routerAdapter?: ReactRouterAdapter;
	private readonly replaceModule?: ReplaceBrowserModule;
	private readonly foreignModuleOf: (filePath: string) => ForeignModule | undefined;

	private getDevTransformPluginOptions() {
		return {
			getMdxLoaderPlugin: this.getMdxLoaderPlugin,
			getBuildPlugins: (access?: DevTransformFileAccess) => this.getBuildPlugins(access),
		};
	}

	constructor(options: ReactHmrStrategyOptions) {
		super();
		this.context = options.context;
		this.projectRoot = options.projectRoot ?? path.dirname(this.context.getSrcDir());
		this.pageMetadataCache = options.pageMetadataCache;
		this.routerAdapter = options.routerAdapter;
		this.getMdxLoaderPlugin = options.getMdxLoaderPlugin;
		this.replaceModule = options.replaceModule;
		this.ownedTemplateExtensions = new Set(options.ownedTemplateExtensions ?? ['.tsx']);
		this.allTemplateExtensions = [...(options.allTemplateExtensions ?? ['.tsx'])].sort(
			(a, b) => b.length - a.length,
		);
		this.foreignModuleOf = createForeignModuleReader({
			rootDir: this.projectRoot,
			integrationOf: options.integrationOf,
		});
	}

	private getBuildPlugins(access?: DevTransformFileAccess): EcoBuildPlugin[] {
		return [
			createClientGraphBoundaryPlugin({
				projectRoot: this.projectRoot,
				absWorkingDir: this.projectRoot,
				access,
				replaceModule: this.replaceModule,
			}),
			createForeignBoundaryPlugin({
				projectRoot: this.projectRoot,
				isForeignFile: (filePath) => {
					const templateExtension = this.resolveTemplateExtension(filePath);
					return templateExtension !== undefined && !this.ownedTemplateExtensions.has(templateExtension);
				},
				isSharedFile: (filePath) => !this.isReactEntrypoint(filePath),
				foreignModuleOf: this.foreignModuleOf,
			}),
		];
	}

	private isReactEntrypoint(filePath: string): boolean {
		if (filePath.endsWith('.mdx')) {
			return this.getMdxLoaderPlugin !== undefined;
		}

		if (!filePath.endsWith('.tsx')) {
			return false;
		}

		const templateExtension = this.resolveTemplateExtension(filePath);
		if (templateExtension && templateExtension !== '.tsx') {
			return this.ownedTemplateExtensions.has(templateExtension);
		}

		if (!this.isRouteTemplate(filePath)) {
			return true;
		}

		if (!templateExtension) {
			return false;
		}

		return this.ownedTemplateExtensions.has(templateExtension);
	}

	/**
	 * @remarks
	 * React integration owns plain `.tsx` route templates: the Route Registry's Pages and the modules Pages
	 * reference as Layouts. Compound extensions in them are integration-specific route templates and should not be
	 * claimed by React HMR strategy.
	 */
	private isRouteTemplate(filePath: string): boolean {
		return this.context.isPageFile(filePath) || this.context.isLayoutFile(filePath);
	}

	/**
	 * Whether an edit to `filePath` goes to its own module first, for React Refresh to apply in place.
	 *
	 * @remarks
	 * A Page, a Layout or an MDX module keeps the Page update: the router compares a Page's Layouts, and an MDX
	 * module exports more than components.
	 */
	private isRefreshCandidate(filePath: string): boolean {
		return (
			!filePath.endsWith('.mdx') &&
			this.isReactEntrypoint(filePath) &&
			!this.context.isPageFile(filePath) &&
			!this.context.isLayoutFile(filePath)
		);
	}

	private resolveTemplateExtension(filePath: string): string | undefined {
		return this.allTemplateExtensions.find((extension) => filePath.endsWith(extension));
	}

	private isDevTransformOutputUrl(outputUrl: string): boolean {
		return outputUrl.startsWith(`${DEV_TRANSFORM_URL_PREFIX}/`);
	}

	private queueDevTransformOutputUpdates(
		targets: readonly ReactHmrBuildTarget[],
		requestedOutputUrls: ReadonlySet<string>,
		updates: string[],
	): void {
		for (const { outputUrl } of targets) {
			if (requestedOutputUrls.has(outputUrl)) {
				updates.push(outputUrl);
			}
		}
	}

	private ownsWatchedEntrypoint(filePath: string): boolean {
		return this.pageMetadataCache.ownsEntrypoint(filePath);
	}

	matches(filePath: string): boolean {
		const watchedFiles = this.context.getWatchedFiles();
		const resolvedFilePath = path.resolve(filePath);
		appLogger.debug(`Checking ${filePath}. Watched: ${watchedFiles.size}`);

		if (isRegisteredScriptEntrypoint(this.context.getRegisteredEntrypoints(), resolvedFilePath)) {
			return false;
		}

		if (watchedFiles.has(resolvedFilePath)) {
			if (this.ownsWatchedEntrypoint(resolvedFilePath)) {
				return true;
			}

			const outputUrl = watchedFiles.get(resolvedFilePath);
			if (outputUrl && this.isDevTransformOutputUrl(outputUrl) && this.isReactEntrypoint(resolvedFilePath)) {
				return true;
			}

			return false;
		}

		const dependencyHits = this.context.getEntrypointDependencyGraph().getDependencyEntrypoints(resolvedFilePath);
		if (this.isRefreshCandidate(resolvedFilePath) && dependencyHits.has(resolvedFilePath)) {
			return true;
		}

		if (dependencyHits.size > 0) {
			for (const entrypoint of dependencyHits) {
				if (this.ownsWatchedEntrypoint(entrypoint)) {
					return true;
				}
			}
			return false;
		}

		return this.isReactEntrypoint(filePath);
	}

	/** Whether React compiles the module, in the given variant, for the dev server. */
	ownsDevTransformEntrypoint(sourcePath: string, variant?: string): boolean {
		if (variant === foreignBoundaryVariant(REACT_PLUGIN_NAME)) {
			return isPathInside(sourcePath, this.context.getSrcDir());
		}
		if (!this.isReactEntrypoint(sourcePath)) {
			return false;
		}

		return isPathInside(sourcePath, this.context.getSrcDir());
	}

	/** React's updates render the Pages React hydrates; an edit that sends a `layout-update` reaches every page. */
	override updatesPage(filePath: string, pageFile: string): boolean {
		return this.ownsWatchedEntrypoint(pageFile) || this.sendsLayoutUpdate(path.resolve(filePath));
	}

	/**
	 * Whether {@link process} answers an edit to `filePath` with a `layout-update` in every browser.
	 *
	 * @remarks
	 * A refresh candidate a Layout imports does not: the browser applies it in place, and the `layout-update` is only
	 * the fallback.
	 */
	private sendsLayoutUpdate(filePath: string): boolean {
		const watchedFiles = this.context.getWatchedFiles();
		if (watchedFiles.size === 0 || this.isRefreshCandidate(filePath)) return false;
		if (this.isLayoutFile(filePath)) return this.isReactEntrypoint(filePath);
		return scanDependencyHits(this.createProcessContext(filePath, watchedFiles), watchedFiles.get(filePath))
			.hasOwnedLayoutDependencyHit;
	}

	/**
	 * @remarks
	 * React Refresh renders an edited component again in every island that shows it, keeping its state, and the
	 * island runtime renders each host with the new module. A page another Integration renders shows nothing else of
	 * the module when it exports only components ({@link exportsOnlyComponents}). A module that also exports a
	 * constant or a hook may print it into that page's server HTML, and a Page, a Layout or an MDX module takes the
	 * Page update ({@link isRefreshCandidate}).
	 */
	override appliesInPlaceOnForeignPages(filePath: string): boolean {
		const resolvedFilePath = path.resolve(filePath);
		return (
			usesReactRefresh() &&
			this.isRefreshCandidate(resolvedFilePath) &&
			fileSystem.exists(resolvedFilePath) &&
			exportsOnlyComponents(resolvedFilePath, fileSystem.readFileSync(resolvedFilePath))
		);
	}

	/**
	 * Packages the generated Page and island entries import, the JSX runtimes of compiled React modules and the React
	 * Refresh modules, resolved from this package.
	 */
	getVendorEntries(): DevTransformVendorEntries {
		return {
			resolveFrom: path.dirname(path.fromFileUrl(import.meta.url)),
			specifiers: [...getReactBrowserPackages(this.routerAdapter), ...REACT_REFRESH_PACKAGES],
		};
	}

	async getVendorBundlePlugins(access: DevTransformFileAccess): Promise<readonly EcoBuildPlugin[]> {
		return this.getBuildPlugins(access);
	}

	/**
	 * @remarks
	 * Only a refresh candidate compiles with React Refresh ({@link isRefreshCandidate}), unless React Refresh cannot
	 * run ({@link usesReactRefresh}): only an edit to one is sent as an update of its own module. A Page or a Layout
	 * takes the Page update, which renders its new version without a refresh, so a refresh handler there could only
	 * decline and its registrations would serve nothing. A module of another Integration that React compiles only in
	 * its boundary variant keeps its own JSX.
	 */
	async createDevTransformPlugins(
		sourcePath: string,
		_variant?: string,
		access?: DevTransformFileAccess,
	): Promise<EcoBuildPlugin[]> {
		return buildReactDevTransformPlugins(this.getDevTransformPluginOptions(), {
			sourcePath,
			refresh: usesReactRefresh() && this.isRefreshCandidate(path.resolve(sourcePath)),
			access,
		});
	}

	private isLayoutFile(filePath: string): boolean {
		return this.context.isLayoutFile(filePath);
	}

	private isPageEntrypoint(filePath: string): boolean {
		return this.context.isPageFile(filePath) && this.isReactEntrypoint(filePath);
	}

	private resolveEntrypointOutputUrl(entrypointPath: string): string | undefined {
		return this.context.getWatchedFiles().get(path.resolve(entrypointPath));
	}

	private async collectReactPageBuildTargets(): Promise<ReactHmrBuildTarget[]> {
		const targets = new Map<string, ReactHmrBuildTarget>();

		for (const entrypointPath of this.pageMetadataCache.getOwnedEntrypoints()) {
			if (!this.isPageEntrypoint(entrypointPath)) {
				continue;
			}

			const outputUrl = this.resolveEntrypointOutputUrl(entrypointPath);
			if (!outputUrl) {
				continue;
			}

			targets.set(entrypointPath, {
				entrypointPath,
				outputUrl,
			});
		}

		return Array.from(targets.values()).sort((left, right) =>
			left.entrypointPath.localeCompare(right.entrypointPath),
		);
	}

	private async resolveBuildTargets(
		requestedTargets: ReactHmrBuildTarget[],
		changedFilePath: string,
	): Promise<ReactHmrBuildTarget[]> {
		const requestedPageTargets = requestedTargets.filter((target) => this.isPageEntrypoint(target.entrypointPath));
		const shouldGroupPageBuilds = this.isLayoutFile(changedFilePath) || requestedPageTargets.length > 0;

		if (!shouldGroupPageBuilds) {
			return [];
		}

		const groupedTargets = new Map(requestedPageTargets.map((target) => [target.entrypointPath, target]));
		for (const target of await this.collectReactPageBuildTargets()) {
			if (!groupedTargets.has(target.entrypointPath)) {
				groupedTargets.set(target.entrypointPath, target);
			}
		}

		return Array.from(groupedTargets.values()).sort((left, right) =>
			left.entrypointPath.localeCompare(right.entrypointPath),
		);
	}

	private partitionBuildTargets(
		requestedTargets: ReactHmrBuildTarget[],
		groupedPageTargets: ReactHmrBuildTarget[],
	): {
		pageTargets: ReactHmrBuildTarget[];
		nonPageTargets: ReactHmrBuildTarget[];
	} {
		if (groupedPageTargets.length === 0) {
			return {
				pageTargets: [],
				nonPageTargets: requestedTargets,
			};
		}

		const groupedPageEntrypoints = new Set(groupedPageTargets.map((target) => target.entrypointPath));

		return {
			pageTargets: groupedPageTargets,
			nonPageTargets: requestedTargets.filter(
				(target) =>
					!groupedPageEntrypoints.has(target.entrypointPath) && !this.isPageEntrypoint(target.entrypointPath),
			),
		};
	}

	private createProcessContext(resolvedFilePath: string, watchedFiles: Map<string, string>): HmrProcessContext {
		return {
			resolvedFilePath,
			watchedFiles,
			isLayoutFile: (filePath) => this.isLayoutFile(filePath),
			isPageEntrypoint: (filePath) => this.isPageEntrypoint(filePath),
			isReactEntrypoint: (filePath) => this.isReactEntrypoint(filePath),
			ownsWatchedEntrypoint: (filePath) => this.ownsWatchedEntrypoint(filePath),
			isDevTransformOutputUrl: (outputUrl) => this.isDevTransformOutputUrl(outputUrl),
			collectReactPageBuildTargets: () => this.collectReactPageBuildTargets(),
			resolveBuildTargets: (requestedTargets, changedFilePath) =>
				this.resolveBuildTargets(requestedTargets, changedFilePath),
			partitionBuildTargets: (requestedTargets, groupedPageTargets) =>
				this.partitionBuildTargets(requestedTargets, groupedPageTargets),
			queueDevTransformOutputUpdates: (targets, requestedOutputUrls, updates) =>
				this.queueDevTransformOutputUpdates(targets, requestedOutputUrls, updates),
			markOwnedEntrypoint: (filePath) => this.pageMetadataCache.markOwnedEntrypoint(filePath),
			getDependencyEntrypoints: (filePath) =>
				this.context.getEntrypointDependencyGraph().getDependencyEntrypoints(filePath),
		};
	}

	/**
	 * @remarks
	 * An edit to a refresh candidate is an `update` of its own module, which React Refresh applies in place when the
	 * module exports only components. The events of the Page update are its fallback, for a module that does not.
	 */
	async process(filePath: string): Promise<HmrAction> {
		const resolvedFilePath = path.resolve(filePath);
		const action = await this.processPageUpdate(resolvedFilePath);
		if (
			!this.isRefreshCandidate(resolvedFilePath) ||
			(action.type === 'none' && !this.isServed(resolvedFilePath))
		) {
			return action;
		}
		return withRefreshUpdate(this.context.getModuleUrl(resolvedFilePath), action);
	}

	/** Whether the dev server served the module at `filePath` to a browser, which records the module's imports. */
	private isServed(filePath: string): boolean {
		return this.context.getEntrypointDependencyGraph().getDependencyEntrypoints(filePath).has(filePath);
	}

	private async processPageUpdate(resolvedFilePath: string): Promise<HmrAction> {
		appLogger.debug(`Processing ${resolvedFilePath}`);
		const watchedFiles = this.context.getWatchedFiles();

		if (watchedFiles.size === 0) {
			appLogger.debug(`No watched files`);
			return { type: 'none' };
		}

		const processContext = this.createProcessContext(resolvedFilePath, watchedFiles);
		const isLayout = processContext.isLayoutFile(resolvedFilePath);
		const isChangedPageEntrypoint = processContext.isPageEntrypoint(resolvedFilePath);
		if (isLayout) {
			appLogger.debug(`Detected layout file change: ${resolvedFilePath}`);
		}

		const changedEntrypointOutput = watchedFiles.get(resolvedFilePath);
		if (ensureWatchedEntrypointOwnership(processContext, changedEntrypointOutput) === 'abort') {
			appLogger.debug(`Skipping non-React watched entrypoint: ${resolvedFilePath}`);
			return { type: 'none' };
		}

		const dependencyHits = processContext.getDependencyEntrypoints(resolvedFilePath);
		const dependencyScan = scanDependencyHits(processContext, changedEntrypointOutput);
		if (dependencyScan.shouldAbort) {
			appLogger.debug(`Dependency hits found but none map to React-owned watched entrypoints`);
			return { type: 'none' };
		}

		const requestedTargets = await resolveRequestedTargets(
			processContext,
			changedEntrypointOutput,
			isLayout,
			isChangedPageEntrypoint,
			dependencyScan.hasOwnedLayoutDependencyHit,
			dependencyScan.affectedEntrypoints,
			dependencyHits.size > 0,
		);

		const groupedPageTargets = await processContext.resolveBuildTargets(requestedTargets, resolvedFilePath);
		const { pageTargets, nonPageTargets } = processContext.partitionBuildTargets(
			requestedTargets,
			groupedPageTargets,
		);

		const requiresLayoutRefresh = isLayout || dependencyScan.hasOwnedLayoutDependencyHit;
		const updates = collectHmrUpdateUrls(processContext, requestedTargets, pageTargets, nonPageTargets);

		if (requiresLayoutRefresh) {
			appLogger.debug(`Layout update detected, sending layout-update event`);
		} else if (updates.length > 0) {
			appLogger.debug(`Broadcasting ${updates.length} updates`);
		} else {
			appLogger.debug(`No updates generated`);
		}

		return buildHmrAction(requiresLayoutRefresh, updates);
	}
}
