import { getStylesheetKinds, type StylesheetKinds } from '../../plugins/stylesheet-kinds.ts';
import { resolveAppAssets } from '../../plugins/app-assets.ts';
import { importsFile } from './imports-file.ts';
import { path } from '@ecopages/file-system/path';
import { isDevEnvFilePath } from '../development-restart-watch-paths.ts';
import { matchesAdditionalWatchPath, resolveAdditionalWatchPath } from '../../utils/additional-watch-paths.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { isPathInside } from '../../utils/path-containment.ts';
import { clearAppPageCache, invalidateAppPageCacheBySourcePaths } from '../../page-cache/page-cache-service.ts';
import { requireAppRuntime, requireBuildRuntime } from '../../utils/app-runtime.ts';
import { forgetDiscoveryOwner } from '../../plugins/component-import-discovery.ts';
import { findIntegrationForFile } from '../../plugins/find-integration-for-file.ts';

export type DevelopmentInvalidationCategory =
	| 'public-asset'
	| 'additional-watch'
	| 'route-source'
	| 'processor-owned-asset'
	| 'source'
	| 'runtime-restart'
	| 'other';

export type DevelopmentInvalidationPlanningContext = {
	workspacePackageRoots?: readonly string[];
	/**
	 * Whether the update sent for an edit to `filePath` shows it on the page rendered from `pageFile`; the HMR manager
	 * answers through the strategy that handles the file.
	 */
	updatesPage?: (filePath: string, pageFile: string) => boolean;
	/**
	 * Whether the Integration that owns `filePath` applies an edit to it in place on a page another Integration
	 * renders, through its Island Hosts; the HMR manager answers through that Integration's HMR strategy.
	 */
	appliesInPlaceOnForeignPages?: (filePath: string) => boolean;
};

const sourceFileExtension = /\.(?:[cm]?ts|[jt]sx?|mdx)$/u;

/**
 * Framework-owned invalidation plan for one changed file.
 *
 * @remarks
 * This is the explicit invalidation matrix Workstream 4 needs. Watchers and
 * runtime adapters consume this plan instead of encoding file-category rules in
 * host-specific control flow.
 */
export interface DevelopmentInvalidationPlan {
	category: DevelopmentInvalidationCategory;
	invalidateServerModules: boolean;
	refreshRoutes: boolean;
	reloadBrowser: boolean;
	delegateToHmr: boolean;
	processorHandledAsset: boolean;
}

type CategoryInvalidationPlan = Omit<DevelopmentInvalidationPlan, 'category'>;

const INVALIDATION_PLAN_BY_CATEGORY = {
	'runtime-restart': {
		invalidateServerModules: false,
		refreshRoutes: false,
		reloadBrowser: false,
		delegateToHmr: false,
		processorHandledAsset: false,
	},
	'public-asset': {
		invalidateServerModules: false,
		refreshRoutes: false,
		reloadBrowser: true,
		delegateToHmr: false,
		processorHandledAsset: false,
	},
	'additional-watch': {
		invalidateServerModules: true,
		refreshRoutes: false,
		reloadBrowser: true,
		delegateToHmr: false,
		processorHandledAsset: false,
	},
	'processor-owned-asset': {
		invalidateServerModules: false,
		refreshRoutes: false,
		reloadBrowser: false,
		delegateToHmr: false,
		processorHandledAsset: true,
	},
	'route-source': {
		invalidateServerModules: true,
		refreshRoutes: true,
		reloadBrowser: false,
		delegateToHmr: true,
		processorHandledAsset: false,
	},
	source: {
		invalidateServerModules: true,
		refreshRoutes: false,
		reloadBrowser: false,
		delegateToHmr: true,
		processorHandledAsset: false,
	},
	other: {
		invalidateServerModules: false,
		refreshRoutes: false,
		reloadBrowser: false,
		delegateToHmr: true,
		processorHandledAsset: false,
	},
} satisfies Record<DevelopmentInvalidationCategory, CategoryInvalidationPlan>;

/**
 * One debounce window of filesystem events, grouped by kind.
 *
 * @remarks
 * `created` stays separate from `changed` because new Page files refresh the
 * Route Registry. Later events for the same path win when a batch contains
 * more than one kind.
 */
export interface DevFileChanges {
	changed: readonly string[];
	created: readonly string[];
	deleted: readonly string[];
}

export type DevFileChangeKind = 'changed' | 'created' | 'deleted';

export interface AppliedDevFileChange {
	filePath: string;
	kind: DevFileChangeKind;
	plan: DevelopmentInvalidationPlan;
}

/**
 * Result of applying one batch of development file changes.
 *
 * @remarks
 * Ordinary changes mark caches dirty here. A runtime restart path is returned
 * without invalidating anything because the runtime owner will replace the app.
 * Rebuild happens on the next request that needs a result, not on the filesystem event.
 */
export interface AppliedDevFileChanges {
	files: AppliedDevFileChange[];
	invalidateServerModules: boolean;
	refreshRoutes: boolean;
	reloadBrowser: boolean;
	delegateToHmr: boolean;
	runtimeRestartPath?: string;
}

/**
 * Framework-owned development invalidation service.
 *
 * @remarks
 * This service centralizes two responsibilities:
 * - file-change classification for watcher behavior
 * - app-owned server-module invalidation
 *
 * Hosts and watchers should ask this service what a file change means instead
 * of deciding invalidation semantics inline.
 */
export class DevelopmentInvalidationService {
	private readonly appConfig: EcoPagesAppConfig;
	private stylesheetKinds?: StylesheetKinds;

	constructor(appConfig: EcoPagesAppConfig) {
		this.appConfig = appConfig;
	}

	/** Marks stale the modules of the dev server graph that read one of `files`. */
	invalidateServerModules(files: readonly string[]): void {
		requireAppRuntime(this.appConfig).devServerGraph?.markDirty(files);
	}

	/**
	 * Plans one filesystem batch and marks affected results dirty without rebuilding them.
	 */
	async applyDevFileChanges(
		changes: DevFileChanges,
		context: DevelopmentInvalidationPlanningContext = {},
	): Promise<AppliedDevFileChanges> {
		const files = this.collectAppliedFiles(changes, context);
		const applied = this.summarizeAppliedFiles(files);
		if (!applied.runtimeRestartPath) {
			await this.markAppliedFilesDirty(files, applied);
		}
		return applied;
	}

	private collectAppliedFiles(
		changes: DevFileChanges,
		context: DevelopmentInvalidationPlanningContext,
	): AppliedDevFileChange[] {
		const byPath = new Map<string, DevFileChangeKind>();
		for (const filePath of changes.changed) {
			byPath.set(path.resolve(filePath), 'changed');
		}
		for (const filePath of changes.created) {
			byPath.set(path.resolve(filePath), 'created');
		}
		for (const filePath of changes.deleted) {
			byPath.set(path.resolve(filePath), 'deleted');
			forgetDiscoveryOwner(this.appConfig.rootDir, filePath);
		}

		const files: AppliedDevFileChange[] = [];
		for (const [filePath, kind] of byPath) {
			files.push({ filePath, kind, plan: this.planFileChange(filePath, context) });
		}
		return files;
	}

	private summarizeAppliedFiles(files: AppliedDevFileChange[]): AppliedDevFileChanges {
		let invalidateServerModules = false;
		let refreshRoutes = false;
		let reloadBrowser = false;
		let delegateToHmr = false;

		for (const file of files) {
			invalidateServerModules ||= file.plan.invalidateServerModules;
			refreshRoutes ||= file.plan.refreshRoutes;
			reloadBrowser ||= file.plan.reloadBrowser;
			delegateToHmr ||= file.plan.delegateToHmr;
		}

		const runtimeRestartPath = files.find((file) => file.plan.category === 'runtime-restart')?.filePath;
		return {
			files,
			invalidateServerModules,
			refreshRoutes,
			reloadBrowser,
			delegateToHmr,
			...(runtimeRestartPath ? { runtimeRestartPath } : {}),
		};
	}

	private async markAppliedFilesDirty(files: AppliedDevFileChange[], applied: AppliedDevFileChanges): Promise<void> {
		requireBuildRuntime(this.appConfig).buildInputIndex.recordChanges(files.map((file) => file.filePath));
		if (applied.invalidateServerModules) {
			this.invalidateServerModules(
				files.filter((file) => file.plan.invalidateServerModules).map((file) => file.filePath),
			);
		}

		await this.invalidatePageHtmlCache(files);
		this.invalidatePageBrowserGraphs(files);
	}

	/**
	 * @remarks
	 * An `additionalWatchPaths` file can be read by any page without recording it, so a match clears
	 * every cached document. Every other edit evicts only the entries that recorded the path. A public file no server
	 * module reads is in none of them.
	 */
	private async invalidatePageHtmlCache(files: AppliedDevFileChange[]): Promise<void> {
		if (files.some((file) => file.plan.category === 'additional-watch')) {
			await clearAppPageCache(this.appConfig);
			return;
		}

		const sourcePaths = files
			.filter(
				({ plan }) =>
					plan.category !== 'runtime-restart' &&
					(plan.category !== 'public-asset' || plan.invalidateServerModules),
			)
			.map((file) => file.filePath);
		if (sourcePaths.length === 0) {
			return;
		}

		await invalidateAppPageCacheBySourcePaths(this.appConfig, sourcePaths);
	}

	private invalidatePageBrowserGraphs(files: AppliedDevFileChange[]): void {
		const runtime = requireBuildRuntime(this.appConfig);
		const session = requireAppRuntime(this.appConfig).pageBrowserGraphSession;
		for (const file of files) {
			session.invalidateByFilePath(file.filePath);
			if (file.plan.category === 'route-source' && file.kind !== 'changed') {
				session.invalidateByRouteFile(file.filePath);
				runtime.buildInputIndex.unregister({
					consumer: 'server-route-module',
					key: path.resolve(file.filePath),
				});
			}
		}
	}

	/**
	 * Classifies one changed file into an explicit framework invalidation plan.
	 *
	 * @remarks
	 * A file in the recorded closure of a server route module invalidates server modules whatever its
	 * category. A public file or a processor-owned asset that a route module read (a stylesheet or data
	 * file it imports) would otherwise leave the cached import serving the old content, because cached
	 * imports no longer re-hash their dependencies. A source file reloads the browser when its update would leave a
	 * page that reads it with old markup ({@link leavesPageStale}, {@link showsInForeignSubtree}). A processor-owned
	 * stylesheet a browser module imports also goes to HMR, which hot-updates that module with the new CSS, while the
	 * Processor still refreshes the links that deliver it. An asset a Processor loads for the modules that import it,
	 * such as an image, reloads the browser, since its importers hold the new value. Other categories keep their own reload and processing
	 * behavior.
	 */
	planFileChange(
		filePath: string,
		context: DevelopmentInvalidationPlanningContext = {},
	): DevelopmentInvalidationPlan {
		const category = this.classifyFileChange(filePath, context);
		const plan = INVALIDATION_PLAN_BY_CATEGORY[category];
		const inputIndex = requireBuildRuntime(this.appConfig).buildInputIndex;
		const serverRouteModules = inputIndex.resolveKeys('server-route-module', filePath);
		const readByServerRouteModule = serverRouteModules.length > 0;
		const readByBrowserEntrypoint = inputIndex.resolveKeys('entrypoint', filePath).length > 0;
		const stylesheetReadByBrowserModule =
			category === 'processor-owned-asset' && readByBrowserEntrypoint && this.isStylesheet(filePath);
		return {
			category,
			...plan,
			delegateToHmr: plan.delegateToHmr || stylesheetReadByBrowserModule,
			invalidateServerModules: plan.invalidateServerModules || readByServerRouteModule,
			reloadBrowser:
				plan.reloadBrowser ||
				(category === 'processor-owned-asset' && this.isImportedAsset(filePath)) ||
				(category === 'source' &&
					(this.leavesPageStale(filePath, serverRouteModules, context) ||
						(readByBrowserEntrypoint &&
							this.showsInForeignSubtree(filePath, serverRouteModules, context)))),
		};
	}

	/** Whether modules import files like `filePath` as a value, through `Processor.loadAsset`. */
	private isImportedAsset(filePath: string): boolean {
		return resolveAppAssets(this.appConfig)?.loads(filePath) ?? false;
	}

	/**
	 * Whether the update of an edit to `filePath` can leave a page rendered from one of `readers`, the server route
	 * modules that read the file, with its old markup.
	 *
	 * @remarks
	 * Two kinds of page depend on the Integration's islands applying the edit in place
	 * ({@link appliesInPlaceOnForeignPages}):
	 * - one whose module the browser does not load, when a browser module reads the file too, so the update goes to
	 *   that module;
	 * - one that rendered, or the Html template, which the update does not reach (`updatesPage`). A hydrated Solid Page
	 *   that shows a React Component is one: it holds the Component as an island or as static HTML, whether the Page,
	 *   one of its Components or another React module imports the file.
	 */
	private leavesPageStale(
		filePath: string,
		readers: readonly string[],
		context: DevelopmentInvalidationPlanningContext,
	): boolean {
		const { buildInputIndex, staticComponentRenders } = requireBuildRuntime(this.appConfig);
		const htmlTemplate = path.resolve(this.appConfig.absolutePaths.htmlTemplatePath);
		const readByBrowserModule = buildInputIndex.resolveKeys('entrypoint', filePath).length > 0;
		const isServerOnly = (page: string) =>
			buildInputIndex.sourcePaths({ consumer: 'entrypoint', key: page }).length === 0;
		const isMissedByUpdate = (page: string) =>
			(staticComponentRenders.rendered(page) || path.resolve(page) === htmlTemplate) &&
			context.updatesPage?.(filePath, page) === false;
		const pages = new Set([...readers, ...this.renderedViewsOf(readers)]);
		const dependent = [...pages].filter(
			(page) => (readByBrowserModule && isServerOnly(page)) || isMissedByUpdate(page),
		);
		return dependent.length > 0 && !this.appliesInPlaceOnForeignPages(filePath, dependent, context);
	}

	/**
	 * The rendered views that the server route modules `readers` import.
	 *
	 * @remarks
	 * A handler file, such as `src/pages/report.api.ts`, imports the view it passes to `ctx.render()`, so the view has
	 * no closure of its own, while its renders are recorded under the view's file. A view with its own closure is
	 * itself a reader when it reads the file.
	 */
	private renderedViewsOf(readers: readonly string[]): string[] {
		const { buildInputIndex, staticComponentRenders } = requireBuildRuntime(this.appConfig);
		return staticComponentRenders.renderedFiles().filter((file) => {
			const importers = buildInputIndex.resolveKeys('server-route-module', file);
			return !importers.includes(file) && importers.some((importer) => readers.includes(importer));
		});
	}

	/**
	 * Whether an edit to `filePath`, which the route modules `readers` read, needs no reload of them.
	 *
	 * @remarks
	 * The Integration that owns the file answers whether its Island Hosts apply the edit in place, such as React when
	 * the module exports only components. That holds only where the pages show the file through Island Hosts alone
	 * (`StaticComponentRenders`). So the page reloads when:
	 * - the Html template reads the file, since every route renders the template and its own Components show the
	 *   file as static HTML, or as islands planning cannot tell apart;
	 * - a route of the owning Integration that reads the file rendered, since all of its HTML is static: a server-only
	 *   React Page, for one, composes its Layouts into one component, so its record does not name them;
	 * - a route that reads the file showed a Component of the owning Integration as static HTML, or rendered where
	 *   that is unknown. A static Component counts unless it is a module with its own recorded closure that does not
	 *   read the file, such as the Html template of an app whose Html template is React; other Components have no
	 *   closure of their own, so they count.
	 *
	 * A route this process never rendered is shown by no open tab, so it does not count.
	 */
	private appliesInPlaceOnForeignPages(
		filePath: string,
		readers: readonly string[],
		context: DevelopmentInvalidationPlanningContext,
	): boolean {
		const { integrations, absolutePaths } = this.appConfig;
		const owner = findIntegrationForFile(integrations, filePath)?.name;
		if (!owner || !context.appliesInPlaceOnForeignPages?.(filePath)) return false;
		const { staticComponentRenders, buildInputIndex } = requireBuildRuntime(this.appConfig);
		const resolvedFilePath = path.resolve(filePath);
		const htmlTemplate = path.resolve(absolutePaths.htmlTemplatePath);
		const reads = (componentFile: string | undefined) => {
			if (!componentFile) return true;
			const closure = buildInputIndex.sourcePaths({ consumer: 'server-route-module', key: componentFile });
			return closure.length === 0 || closure.includes(resolvedFilePath);
		};
		return !readers.some((reader) => {
			if (path.resolve(reader) === htmlTemplate) return true;
			if (!staticComponentRenders.rendered(reader)) return false;
			if (findIntegrationForFile(integrations, reader)?.name === owner) return true;
			return staticComponentRenders.rendersStatically(
				reader,
				(render) => render.integrationName === owner && reads(render.componentFile),
			);
		});
	}

	/**
	 * Whether one of `readers` that is a hydrated Page showed `filePath` inside a Foreign Subtree, whose server HTML the
	 * browser keeps when it renders the Page again.
	 *
	 * @remarks
	 * The static Components of such a Page, other than the Page itself, are those subtrees, the Layouts of another
	 * Integration and the Html template. One counts when its module reaches the file through imports. When the owning
	 * Integration applies the edit in place, a Component of another Integration shows the file through its Island Hosts
	 * only, so just the static Components of the owning one count. A Component without a file belongs to a package no
	 * edit reaches.
	 */
	private showsInForeignSubtree(
		filePath: string,
		readers: readonly string[],
		context: DevelopmentInvalidationPlanningContext,
	): boolean {
		const { integrations, rootDir } = this.appConfig;
		const { buildInputIndex, staticComponentRenders } = requireBuildRuntime(this.appConfig);
		const hydratedReaders = readers.filter(
			(reader) => buildInputIndex.sourcePaths({ consumer: 'entrypoint', key: reader }).length > 0,
		);
		const inPlaceOwner = context.appliesInPlaceOnForeignPages?.(filePath)
			? findIntegrationForFile(integrations, filePath)?.name
			: undefined;
		const answers = new Map<string, boolean>();
		const reachesFile = (componentFile: string): boolean => {
			const known = answers.get(componentFile);
			if (known !== undefined) return known;
			const answer = importsFile(componentFile, filePath, {
				projectRoot: rootDir,
				isTemplate: (file) => findIntegrationForFile(integrations, file) !== undefined,
			});
			answers.set(componentFile, answer);
			return answer;
		};
		return hydratedReaders.some((reader) =>
			staticComponentRenders.rendersStatically(
				reader,
				({ integrationName, componentFile }) =>
					componentFile !== undefined &&
					path.resolve(componentFile) !== path.resolve(reader) &&
					(inPlaceOwner === undefined || integrationName === inPlaceOwner) &&
					reachesFile(componentFile),
			),
		);
	}

	/**
	 * Whether `filePath` is a file of a linked workspace package that the running app read, or the package's manifest.
	 *
	 * @remarks
	 * Only such a file restarts the dev server: its server imports and browser vendor bundle are built from it. Any
	 * other file in the package, such as a test, a story or a screenshot a test run writes, is classified like a file
	 * of the app, so it restarts nothing. A file the app starts to import is recorded when the importer is rebuilt.
	 */
	private isLinkedPackageInput(filePath: string, context: DevelopmentInvalidationPlanningContext): boolean {
		const root = context.workspacePackageRoots?.find((candidate) => isPathInside(filePath, candidate));
		if (!root) return false;
		if (path.resolve(filePath) === path.join(root, 'package.json')) return true;
		return requireBuildRuntime(this.appConfig).buildInputIndex.hasWatchPath(filePath);
	}

	private classifyFileChange(
		filePath: string,
		context: DevelopmentInvalidationPlanningContext,
	): DevelopmentInvalidationCategory {
		if (this.isLinkedPackageInput(filePath, context) || this.isRuntimeRestartFile(filePath)) {
			return 'runtime-restart';
		}

		if (this.isPublicDirFile(filePath)) {
			return 'public-asset';
		}

		if (this.matchesAdditionalWatchPaths(filePath)) {
			return 'additional-watch';
		}

		if (this.isProcessorOwnedAsset(filePath)) {
			return 'processor-owned-asset';
		}

		if (this.isRouteSourceFile(filePath)) {
			return 'route-source';
		}

		if (
			requireBuildRuntime(this.appConfig).buildInputIndex.hasSourcePath(filePath) ||
			this.isServerModuleSourceFile(filePath)
		) {
			return 'source';
		}

		return 'other';
	}

	/**
	 * Returns whether an edit restarts the development process: the config, a file it imports, a dotenv file, or a
	 * module of the server entry's graph, which the runtime ran as the main module, so the dev graph cannot swap it.
	 */
	isRuntimeRestartFile(filePath: string): boolean {
		return (
			this.isConfigImportedFile(filePath) ||
			isDevEnvFilePath(filePath, this.appConfig.rootDir) ||
			requireAppRuntime(this.appConfig).devServerGraph?.restartsOn(filePath) === true
		);
	}

	/** Returns whether `filePath` is the resolved application config module. */
	isConfigModuleFile(filePath: string): boolean {
		const resolvedPath = path.resolve(filePath);
		const configPath = this.appConfig.absolutePaths?.config
			? path.resolve(this.appConfig.absolutePaths.config)
			: undefined;

		return configPath !== undefined && resolvedPath === configPath;
	}

	/** Returns whether `filePath` is the config module or a project file it imports. */
	private isConfigImportedFile(filePath: string): boolean {
		const resolvedPath = path.resolve(filePath);
		const files = this.appConfig.absolutePaths?.configModuleFiles;
		if (files?.length) {
			return files.some((file) => path.resolve(file) === resolvedPath);
		}

		return this.isConfigModuleFile(filePath);
	}

	/**
	 * Returns whether the file lives under the public directory.
	 */
	isPublicDirFile(filePath: string): boolean {
		return isPathInside(filePath, this.appConfig.absolutePaths.publicDir);
	}

	/**
	 * Returns whether the file matches `additionalWatchPaths`.
	 */
	matchesAdditionalWatchPaths(filePath: string): boolean {
		return this.appConfig.additionalWatchPaths.some((pattern) =>
			matchesAdditionalWatchPath(filePath, resolveAdditionalWatchPath(pattern, this.appConfig.rootDir)),
		);
	}

	/** Returns whether a file is an include or template source. */
	isIncludeSourceFile(filePath: string): boolean {
		const resolvedPath = path.resolve(filePath);
		return isPathInside(resolvedPath, this.appConfig.absolutePaths.includesDir) && this.isSourceFile(resolvedPath);
	}

	/** Returns whether a file under the source directory has an integration template extension. */
	isTemplateSourceFile(filePath: string): boolean {
		const resolvedPath = path.resolve(filePath);
		return (
			isPathInside(resolvedPath, this.appConfig.absolutePaths.srcDir) &&
			this.appConfig.templatesExt.some((extension) => resolvedPath.endsWith(extension))
		);
	}

	/**
	 * Returns whether the file is a route source file: a source file in the pages directory, or in a folder a link
	 * there leads to (`RouteRegistry.containsRouteSource`).
	 */
	isRouteSourceFile(filePath: string): boolean {
		const resolvedPath = path.resolve(filePath);
		const router = requireAppRuntime(this.appConfig).router;
		const routed = router
			? router.containsRouteSource(resolvedPath)
			: isPathInside(resolvedPath, this.appConfig.absolutePaths.pagesDir);
		return routed && this.isSourceFile(resolvedPath);
	}

	/**
	 * Returns whether the file is source-like under a server-owned source root.
	 */
	isServerModuleSourceFile(filePath: string): boolean {
		const resolvedPath = path.resolve(filePath);
		const sourceRoots = [this.appConfig.absolutePaths.srcDir, this.appConfig.absolutePaths.includesDir];
		return sourceRoots.some((root) => isPathInside(resolvedPath, root)) && this.isSourceFile(resolvedPath);
	}

	private isSourceFile(filePath: string): boolean {
		return (
			this.appConfig.templatesExt.some((extension) => filePath.endsWith(extension)) ||
			sourceFileExtension.test(filePath)
		);
	}

	private isStylesheet(filePath: string): boolean {
		return (this.stylesheetKinds ??= getStylesheetKinds(this.appConfig)).isStylesheet(filePath);
	}

	/**
	 * Returns whether a processor owns the changed file as an asset input.
	 *
	 * @remarks
	 * Watch config drives processor notifications only. Asset ownership requires
	 * declared capabilities so dependency-only watches (for example content
	 * collection MDX scans) do not skip server invalidation and HMR. A stylesheet capability may take every extension,
	 * and still owns no file that is not a stylesheet.
	 */
	isProcessorOwnedAsset(filePath: string): boolean {
		for (const processor of this.appConfig.processors.values()) {
			const capabilities = processor.getAssetCapabilities?.() ?? [];
			const owns = capabilities.some(
				({ kind }) =>
					(kind !== 'stylesheet' || this.isStylesheet(filePath)) &&
					processor.canProcessAsset?.(kind, filePath),
			);
			if (owns) return true;
		}

		return false;
	}
}

/** Returns the one lazily created development invalidation service for a finalized app. */
export function getDevelopmentInvalidationService(appConfig: EcoPagesAppConfig): DevelopmentInvalidationService {
	const runtime = requireBuildRuntime(appConfig);
	runtime.developmentInvalidation ??= new DevelopmentInvalidationService(appConfig);
	return runtime.developmentInvalidation;
}
