import { path } from '@ecopages/file-system/path';
import { fileSystem, type FileChange, type FileWatcher, type WatchOptions } from '@ecopages/file-system';
import { appLogger } from '../global/app-logger.ts';
import { getEcopagesEnv } from '../environment.ts';
import { isPathInside } from '../utils/path-containment.ts';
import type { EcoPagesAppConfig, IHmrManager, IClientBridge } from '../config/internal-types.ts';
import { writeTypesEntry } from '../plugins/types-entry.ts';
import type { ProcessorWatchChanges } from '../plugins/processor.ts';
import {
	getDevelopmentInvalidationService,
	type AppliedDevFileChange,
	type AppliedDevFileChanges,
	type DevFileChangeKind,
	type DevFileChanges,
	type DevelopmentInvalidationService,
	type DevelopmentInvalidationPlanningContext,
} from '../dev/invalidation/development-invalidation.service.ts';
import { createProjectWatcherIgnorePredicate } from './project-watcher-ignore.ts';
import {
	getDevelopmentStylesheetService,
	type DevelopmentStylesheetService,
} from '../dev/stylesheets/development-stylesheet.service.ts';
import { resolveRuntimeRestartWatchPaths } from '../dev/development-restart-watch-paths.ts';
import {
	type AdditionalWatchPath,
	matchesAdditionalWatchPath,
	mayContainAdditionalWatchMatches,
	resolveAdditionalWatchPath,
} from '../utils/additional-watch-paths.ts';
import { resolveWorkspacePackageWatchRoots, isWorkspacePackageFile } from './workspace-package-watch-roots.ts';
import { seedProcessorWatchPaths } from '../build/cache/build-input-dependency-index.ts';
import { requireAppRuntime, requireBuildRuntime } from '../utils/app-runtime.ts';
import { copyRuntimePublicFile } from '../adapters/shared/runtime/copy-runtime-public-dir.ts';

/**
 * How far a file's timestamp can be behind the clock of this process: Linux and Windows stamp files with the time of
 * the last timer tick.
 */
const TIMESTAMP_LAG_MS = 20;

/**
 * Whether `filePath` was saved at or after `since`.
 *
 * @remarks
 * For a file of a watched linked package recorded once the build that read it has ended: the watcher reported a save
 * made during the build before the file was recorded, so it was planned as a file the app had not read, and is planned
 * again. A file dated later than now says nothing about a save.
 */
function savedSince(filePath: string, since: number): boolean {
	if (!fileSystem.exists(filePath)) return false;
	const { mtimeMs } = fileSystem.stat(filePath);
	return mtimeMs >= since - TIMESTAMP_LAG_MS && mtimeMs <= Date.now() + TIMESTAMP_LAG_MS;
}

/**
 * Configuration options for the ProjectWatcher
 * @interface ProjectWatcherConfig
 * @property {EcoPagesAppConfig} config - The application configuration
 * @property {() => Promise<void>} refreshRouterRoutesCallback - Callback to refresh router routes
 * @property {IHmrManager} hmrManager - The HMR manager instance
 * @property {ClientBridge} bridge - The client bridge instance
 * @remarks Public-file changes currently call a copy helper in the higher Application assembly layer;
 * #556 tracks moving that shared filesystem operation behind the watcher.
 */
export interface ProjectWatcherConfig {
	config: EcoPagesAppConfig;
	refreshRouterRoutesCallback: () => Promise<void>;
	hmrManager: IHmrManager;
	bridge: IClientBridge;
	/** Trailing delay before a change batch is scheduled; defaults to 150 ms, and 0 disables debouncing. */
	changeDebounceMs?: number;
	/** Applies config, dotenv, or linked package changes through the owning runtime lifecycle. */
	onRestartRequest?: (filePath: string) => Promise<void>;
	/**
	 * Reports each file the subscription's initial index finds modified at or after this time, in milliseconds since
	 * the epoch, as a change.
	 *
	 * @remarks
	 * Indexing takes what it finds for the existing state, and on macOS the native stream may not deliver an edit
	 * saved while the subscription starts, so without it a save made after the process read the file and before the
	 * index reached it is never seen. The development session passes the time its process started, which comes before
	 * its own reads of the project; the CLI reads the `.env` files before it spawns the process. Paths added later,
	 * such as a linked package a render first reaches, are not reported.
	 */
	changesSince?: number;
}

/**
 * ProjectWatcher subscribes to project files and applies each non-restart
 * debounce batch through one `applyDevFileChanges` call. Dirty results rebuild
 * on the next request. For those batches, it notifies matching Processors once,
 * has the development stylesheet service rebuild the stylesheets the batch
 * affects, and runs browser update handling once. Subscribing prewarms that service.
 *
 * @remarks
 * The maximum-wait timer schedules a batch no later than one second after its
 * first event. Processing remains serialized behind earlier work, and closing
 * the watcher drops scheduled batches that have not started.
 */
export class ProjectWatcher {
	/**
	 * Watcher events that arrive during this window are applied as one batch.
	 */
	private static readonly duplicateChangeWindowMs = 150;
	private static readonly maximumChangeWaitMs = 1_000;
	private readonly changesSince: number | undefined;
	private static readonly watcherReadyTimeoutMs = 30_000;
	private appConfig: EcoPagesAppConfig;
	private refreshRouterRoutesCallback: () => Promise<void>;
	private hmrManager: IHmrManager;
	private bridge: IClientBridge;
	private readonly invalidationService: DevelopmentInvalidationService;
	private readonly stylesheets: DevelopmentStylesheetService;
	private readonly changeDebounceMs: number;
	private readonly onRestartRequest?: (filePath: string) => Promise<void>;
	private restartRequestScheduled = false;
	private workspacePackageRoots: string[] = [];
	private watcher: FileWatcher | null = null;
	private readonly watchedPaths = new Set<string>();
	private watcherReady?: Promise<void>;
	private watcherReadyTimeout: ReturnType<typeof setTimeout> | undefined;
	private rejectWatcherReady: ((error: Error) => void) | undefined;
	private unsubscribeFromRecordedWatchPaths?: () => void;
	private closed = false;
	private pendingDevFileKinds = new Map<string, DevFileChangeKind>();
	private pendingDirectoryPaths = new Set<string>();
	private pendingFlushTimer: ReturnType<typeof setTimeout> | undefined;
	private pendingMaxFlushTimer: ReturnType<typeof setTimeout> | undefined;
	private pendingFlushResolvers: Array<() => void> = [];
	private changeQueue: Promise<void> = Promise.resolve();
	private closePromise: Promise<void> | undefined;

	/**
	 * Reads `ECOPAGES_WATCH_CHANGE_DEBOUNCE_MS`.
	 *
	 * @remarks
	 * A value that is not a non-negative number would otherwise become `NaN` or a negative delay, which timers
	 * treat as about 1 ms and so silently turn debouncing off. It is ignored with a warning instead, so the
	 * default window applies.
	 */
	private static resolveEnvDebounceMs(): number | undefined {
		const raw = getEcopagesEnv('ECOPAGES_WATCH_CHANGE_DEBOUNCE_MS');
		if (raw === undefined || raw.trim() === '') return undefined;

		const parsed = Number(raw);
		if (Number.isFinite(parsed) && parsed >= 0) return parsed;

		appLogger.warn(
			`Ignoring ECOPAGES_WATCH_CHANGE_DEBOUNCE_MS="${raw}": expected a non-negative number of milliseconds. Using ${ProjectWatcher.duplicateChangeWindowMs} ms.`,
		);
		return undefined;
	}

	constructor({
		config,
		refreshRouterRoutesCallback,
		hmrManager,
		bridge,
		changeDebounceMs,
		onRestartRequest,
		changesSince,
	}: ProjectWatcherConfig) {
		this.appConfig = config;
		this.changesSince = changesSince;
		this.refreshRouterRoutesCallback = refreshRouterRoutesCallback;
		this.hmrManager = hmrManager;
		this.bridge = bridge;
		this.changeDebounceMs =
			changeDebounceMs ?? ProjectWatcher.resolveEnvDebounceMs() ?? ProjectWatcher.duplicateChangeWindowMs;
		this.onRestartRequest = onRestartRequest;
		this.invalidationService = getDevelopmentInvalidationService(config);
		this.stylesheets = getDevelopmentStylesheetService(config);
		this.handleError = this.handleError.bind(this);
		this.handleFileChange = this.handleFileChange.bind(this);
	}

	private requestBrowserReload(): void {
		this.bridge.reload();
	}

	/**
	 * Mirrors one public file change into dist.
	 *
	 * @remarks
	 * A deleted source is removed from dist, otherwise the stale copy keeps being served by the dev server.
	 */
	private async syncPublicDirFile(filePath: string, kind: DevFileChangeKind): Promise<void> {
		try {
			const relativePath = path.relative(this.appConfig.absolutePaths.publicDir, filePath);
			const destPath = path.join(this.appConfig.absolutePaths.distDir, relativePath);
			if (kind === 'deleted') {
				await fileSystem.removeAsync(destPath);
				return;
			}
			await copyRuntimePublicFile(filePath, destPath);
		} catch (error) {
			appLogger.error(`Failed to sync public file: ${formatErrorWithStack(error)}`);
		}
	}

	/**
	 * Serializes file change handling so that concurrent filesystem events are
	 * processed one at a time, preventing overlapping builds and race conditions.
	 */
	private enqueueChange(task: () => Promise<void>): Promise<void> {
		const queuedTask = this.changeQueue.then(task, task);
		this.changeQueue = queuedTask.catch(() => undefined);
		return queuedTask;
	}

	/**
	 * Collects watcher events for one debounce window, then applies them as a batch.
	 *
	 * @remarks
	 * A file of a folder linked into the pages directory is reported by its real path, while its route, server module
	 * and browser graph are named by the path through the link (`RouteRegistry.routePathsOf`). The batch holds both,
	 * so every consumer finds the file under the name it knows it by: a module closure by the real path, a route by the
	 * link path.
	 */
	private handleFileChange(rawPath: string, event: 'change' | 'add' | 'unlink' = 'change'): Promise<void> {
		if (this.closed) {
			return Promise.resolve();
		}

		const resolvedPath = path.resolve(rawPath);
		const kind = watcherEventToDevFileChangeKind(event);
		const routePaths = requireAppRuntime(this.appConfig).router?.routePathsOf(resolvedPath) ?? [];
		for (const filePath of [resolvedPath, ...routePaths]) this.pendingDevFileKinds.set(filePath, kind);
		return this.scheduleChangeFlush();
	}

	private handleDirectoryChange(rawPath: string): Promise<void> {
		if (this.closed) {
			return Promise.resolve();
		}

		this.pendingDirectoryPaths.add(path.resolve(rawPath));
		return this.scheduleChangeFlush();
	}

	private scheduleChangeFlush(): Promise<void> {
		if (this.changeDebounceMs === 0) {
			return this.enqueueChange(() => this.flushPendingDevFileChanges());
		}

		if (this.pendingFlushTimer !== undefined) {
			clearTimeout(this.pendingFlushTimer);
		}
		if (this.pendingMaxFlushTimer === undefined) {
			this.pendingMaxFlushTimer = setTimeout(
				() => this.flushScheduledDevFileChanges(),
				ProjectWatcher.maximumChangeWaitMs,
			);
		}

		const flushPromise = new Promise<void>((resolve) => {
			this.pendingFlushResolvers.push(resolve);
		});

		this.pendingFlushTimer = setTimeout(() => this.flushScheduledDevFileChanges(), this.changeDebounceMs);

		return flushPromise;
	}

	private flushScheduledDevFileChanges(): void {
		this.clearPendingFlushTimers();
		const changes = takePendingDevFileChanges(this.pendingDevFileKinds);
		const directoryPaths = takePendingDirectoryPaths(this.pendingDirectoryPaths);
		const resolvers = this.pendingFlushResolvers.splice(0);
		void this.enqueueChange(async () => {
			if (this.closed) return;
			await this.processDevFileChanges(changes, directoryPaths);
		}).finally(() => {
			for (const resolve of resolvers) {
				resolve();
			}
		});
	}

	private clearPendingFlushTimers(): void {
		if (this.pendingFlushTimer !== undefined) {
			clearTimeout(this.pendingFlushTimer);
			this.pendingFlushTimer = undefined;
		}

		if (this.pendingMaxFlushTimer !== undefined) {
			clearTimeout(this.pendingMaxFlushTimer);
			this.pendingMaxFlushTimer = undefined;
		}
	}

	private clearWatcherReadyTimeout(): void {
		if (this.watcherReadyTimeout !== undefined) {
			clearTimeout(this.watcherReadyTimeout);
			this.watcherReadyTimeout = undefined;
		}
	}

	private async waitForWatcherReady(): Promise<FileWatcher> {
		try {
			await this.watcherReady;
		} catch (error) {
			try {
				await this.close();
			} catch (closeError) {
				appLogger.error(
					`Failed to close filesystem watcher after startup failed: ${formatErrorWithStack(closeError)}`,
				);
			}
			throw error;
		}

		if (!this.watcher) {
			throw new Error('Filesystem watcher closed before becoming ready');
		}
		return this.watcher;
	}

	private async flushPendingDevFileChanges(): Promise<void> {
		if (this.pendingDevFileKinds.size === 0 && this.pendingDirectoryPaths.size === 0) {
			return;
		}

		const changes = takePendingDevFileChanges(this.pendingDevFileKinds);
		const directoryPaths = takePendingDirectoryPaths(this.pendingDirectoryPaths);
		await this.processDevFileChanges(changes, directoryPaths);
	}

	/**
	 * @remarks
	 * A linked package change restarts the host so its server imports and
	 * process-local browser vendor bundles are rebuilt from the updated files.
	 */
	private handleRuntimeRestart(filePath: string): void {
		const onRestartRequest = this.onRestartRequest;
		if (!onRestartRequest) {
			appLogger.warn(
				isWorkspacePackageFile(filePath, this.workspacePackageRoots)
					? `Linked package changed (${filePath}). Restart the development server to rebuild its in-memory vendor bundle.`
					: `Development restart input changed (${filePath}). Restart the development server to apply it.`,
			);
			return;
		}

		if (this.restartRequestScheduled) {
			return;
		}

		this.restartRequestScheduled = true;
		void this.changeQueue
			.then(() => onRestartRequest(filePath))
			.catch((error) => this.handleError(error))
			.finally(() => {
				this.restartRequestScheduled = false;
			});
	}

	/**
	 * Applies one collected batch: mark dirty, refresh routes once, notify once.
	 *
	 * @remarks
	 * Every changed file is reported to the dev server before anything is sent, whatever its category: a browser
	 * module's compile can read any file, such as one a plugin watches that `additionalWatchPaths` also names, which no
	 * HMR strategy processes. What Processors and the stylesheet service send waits for that report, since the errors
	 * that still stand follow each event, and an error the batch fixed stands until then. A fix can leave the browser
	 * nothing to update, so the pages are told last which errors ended, whatever the batch sent.
	 *
	 * A route refresh or public-asset clash error is reported once the rest of the batch is applied, so an unrelated
	 * file of the same batch is still invalidated and sent to HMR.
	 */
	private async processDevFileChanges(changes: DevFileChanges, directoryPaths: string[] = []): Promise<void> {
		let routeError: unknown;
		try {
			const planningContext = this.getInvalidationPlanningContext();
			const applied = await this.applyFileChanges(changes, planningContext);
			if (applied?.runtimeRestartPath) {
				this.handleRuntimeRestart(applied.runtimeRestartPath);
				return;
			}

			try {
				await this.refreshRouteRegistry(applied, directoryPaths);
			} catch (error) {
				routeError = error;
			}

			if (!applied || applied.files.length === 0) {
				return;
			}
			const outgoing = deferBridge(this.bridge);
			const failures: BatchFailure[] = [];
			let createdInputs: Set<string>;
			let restyled: AppliedDevFileChanges;
			try {
				createdInputs = await this.notifyProcessorsForBatch(applied.files, outgoing.bridge, failures);
				restyled = await this.restyleStylesheets(applied, planningContext, outgoing.bridge);
				this.hmrManager.markFilesChanged(restyled.files.map((file) => file.filePath));
			} finally {
				outgoing.flush();
				for (const [context, error] of failures) this.reportError(context, error);
			}
			await this.notifyBatchClientUpdate(restyled, createdInputs);
			await this.hmrManager.settleBuildErrors();
		} catch (error) {
			this.handleError(error);
		} finally {
			if (routeError !== undefined) this.handleError(routeError);
		}
	}

	/**
	 * Rebuilds the stylesheets the batch affects, then marks every stylesheet whose output changed as changed itself.
	 *
	 * @remarks
	 * An edit to an `@import` partial changes the CSS of the stylesheets that inline it while their own bytes stay the
	 * same. Planning them as changed reaches every consumer the usual way: the server modules that embed them, the
	 * Pages that cached them, and the browser modules that import them as text. Processors are not notified of them,
	 * since no file changed on disk.
	 */
	private async restyleStylesheets(
		applied: AppliedDevFileChanges,
		context: DevelopmentInvalidationPlanningContext,
		bridge: IClientBridge,
	): Promise<AppliedDevFileChanges> {
		const pathsOf = (kind: DevFileChangeKind) =>
			applied.files.filter((file) => file.kind === kind).map((file) => file.filePath);
		const restyled = await this.stylesheets.applyChanges(
			{ created: pathsOf('created'), changed: pathsOf('changed'), deleted: pathsOf('deleted') },
			bridge,
		);
		const inBatch = new Set(applied.files.map((file) => file.filePath));
		const changed = restyled.filter((filePath) => !inBatch.has(filePath));
		if (changed.length === 0) {
			return applied;
		}

		const dependents = await this.invalidationService.applyDevFileChanges(
			{ changed, created: [], deleted: [] },
			context,
		);
		return {
			...applied,
			files: [...applied.files, ...dependents.files],
			reloadBrowser: applied.reloadBrowser || dependents.reloadBrowser,
			delegateToHmr: applied.delegateToHmr || dependents.delegateToHmr,
		};
	}

	private async applyFileChanges(
		changes: DevFileChanges,
		context: DevelopmentInvalidationPlanningContext,
	): Promise<AppliedDevFileChanges | undefined> {
		if (changes.changed.length + changes.created.length + changes.deleted.length === 0) {
			return undefined;
		}

		return this.invalidationService.applyDevFileChanges(changes, context);
	}

	/**
	 * Refreshes the routes when the batch can change them, then mirrors and checks the batch's public files.
	 *
	 * @remarks
	 * The routes refresh before the batch's public files are copied and checked, so a batch that renames a route
	 * and adds the file the old name clashed with checks the file against the new routes. The files are copied even
	 * when the refresh fails, and its error is thrown after.
	 */
	private async refreshRouteRegistry(
		applied: AppliedDevFileChanges | undefined,
		directoryPaths: string[],
	): Promise<void> {
		const refreshDirectoryRoutes = directoryPaths.some((filePath) => this.isRouteDirectoryEvent(filePath));
		if ((!applied || applied.files.length === 0) && !refreshDirectoryRoutes) {
			return;
		}

		let refreshError: unknown;
		if (applied?.refreshRoutes || refreshDirectoryRoutes || this.addsOrRemovesPublicAsset(applied)) {
			try {
				await this.refreshRouterRoutesCallback();
			} catch (error) {
				refreshError = error;
			}
		}
		await this.copyPublicAssets(applied?.files ?? []);
		if (refreshError !== undefined) throw refreshError;
	}

	/**
	 * Whether a public asset was created or deleted, which can start or end a clash with a file route.
	 *
	 * @remarks
	 * A route refresh that failed on a clash keeps the previous route table, so deleting the asset the error named
	 * has to refresh the routes for the new route to register. A created asset refreshes them too, so the clash is
	 * reported by the same check either way. An edited asset cannot change a clash.
	 */
	private addsOrRemovesPublicAsset(applied: AppliedDevFileChanges | undefined): boolean {
		return (applied?.files ?? []).some((file) => file.plan.category === 'public-asset' && file.kind !== 'changed');
	}

	private getInvalidationPlanningContext(): DevelopmentInvalidationPlanningContext {
		return {
			workspacePackageRoots: this.workspacePackageRoots,
			updatesPage: (filePath, pageFile) => this.hmrManager.updatesPage(filePath, pageFile),
			appliesInPlaceOnForeignPages: (filePath) => this.hmrManager.appliesInPlaceOnForeignPages(filePath),
		};
	}

	/**
	 * Mirrors the batch's public files into the output, then checks each created or changed one against the routes.
	 *
	 * @remarks
	 * The copy comes first, so the output always mirrors the public directory. A file that clashes with a file route
	 * is still copied and the clash is reported; renaming the route, as the error suggests, then serves the file
	 * without another save of it, and deleting the file removes the copy.
	 */
	private async copyPublicAssets(files: AppliedDevFileChange[]): Promise<void> {
		const publicFiles = files.filter((file) => file.plan.category === 'public-asset');
		for (const file of publicFiles) await this.syncPublicDirFile(file.filePath, file.kind);
		for (const file of publicFiles) {
			if (file.kind !== 'deleted') this.appConfig.appRuntime?.router?.assertNoPublicAssetClash(file.filePath);
		}
	}

	/**
	 * Notifies each Processor of the batch's files its watch `extensions` select, and once one handled them, marks
	 * stale the dev server graph modules that import a module its plugins provide, and the browser modules whose
	 * compile inlined one, when a file is one of its inputs. Then writes the app's types entry from their new data.
	 *
	 * @remarks
	 * A Processor's watch `paths` say where its inputs live, as the content Processor's collection folders do; a file
	 * outside them that its extensions select, such as a component of the same extension, leaves its data unchanged.
	 * A Processor with no `paths` counts every file it handled.
	 *
	 * A failure is added to `failures`, which the batch reports once its files are marked changed, since that mark ends
	 * the errors reported for an earlier batch.
	 *
	 * @returns The created inputs of the Processors whose plugin modules the batch marked stale.
	 */
	private async notifyProcessorsForBatch(
		files: AppliedDevFileChange[],
		bridge: IClientBridge,
		failures: BatchFailure[],
	): Promise<Set<string>> {
		const createdInputs = new Set<string>();
		let handled = false;
		for (const processor of this.appConfig.processors.values()) {
			const watchConfig = processor.getWatchConfig();
			if (!watchConfig?.onChanges) continue;

			const deferred = deferBridge(bridge);
			const changes: ProcessorWatchChanges = {
				created: [],
				changed: [],
				deleted: [],
				bridge: deferred.bridge,
			};

			for (const file of files) {
				const { filePath } = file;
				const { extensions = [] } = watchConfig;
				if (extensions.length && !extensions.some((ext) => filePath.endsWith(ext))) {
					continue;
				}

				changes[file.kind].push(filePath);
			}

			if (changes.created.length || changes.changed.length || changes.deleted.length) {
				try {
					await watchConfig.onChanges(changes);
				} catch (error) {
					deferred.discardUpdates();
					failures.push([`Processor ${processor.name} failed to handle file changes`, error]);
					continue;
				}
				handled = true;
				for (const filePath of this.markProcessorPluginsStale(processor.name, changes, watchConfig.paths)) {
					createdInputs.add(filePath);
				}
				deferred.flush();
			}
		}
		if (handled) this.refreshTypesEntry(failures);
		return createdInputs;
	}

	/** Writes the types entry; a failure is reported and does not hold back the browser update of the batch. */
	private refreshTypesEntry(failures: BatchFailure[]): void {
		try {
			writeTypesEntry(this.appConfig);
		} catch (error) {
			failures.push(['Failed to write the types entry', error]);
		}
	}

	/**
	 * Marks stale the modules that read a Processor's plugins when the files it handled include one of its inputs.
	 *
	 * @returns The created inputs, or none when the Processor has no plugins to mark.
	 */
	private markProcessorPluginsStale(
		processorName: string,
		changes: ProcessorWatchChanges,
		paths: readonly string[],
	): string[] {
		const handled = [...changes.created, ...changes.changed, ...changes.deleted];
		if (!handled.some((filePath) => isProcessorInput(filePath, paths))) return [];
		const runtime = requireAppRuntime(this.appConfig);
		const plugins = requireBuildRuntime(this.appConfig).buildManifest.processorPlugins.get(processorName);
		if (!plugins) return [];
		runtime.devServerGraph?.markPluginModulesStale(plugins);
		this.hmrManager.markPluginModulesStale(plugins);
		return changes.created.filter((filePath) => isProcessorInput(filePath, paths));
	}

	/**
	 * @remarks
	 * A Processor input the batch created, `createdInputs`, goes to no strategy: the Processor's data changed, so every
	 * open page refetches its server output with one `layout-update`, whatever the input's extension or folder. A
	 * strategy would have chosen the event by the extension, a full reload for a `.md` or `.json` entry.
	 */
	private async notifyBatchClientUpdate(
		applied: AppliedDevFileChanges,
		createdInputs: ReadonlySet<string>,
	): Promise<void> {
		const hmrCandidates = applied.files.filter(
			(file) =>
				file.plan.delegateToHmr &&
				!this.stylesheets.keepsClassMap(file.filePath) &&
				!createdInputs.has(file.filePath),
		);
		const refreshPages = applied.files.some((file) => createdInputs.has(file.filePath));
		const shouldReloadBrowser = applied.reloadBrowser || hmrCandidates.some((file) => file.kind === 'deleted');
		try {
			if (hmrCandidates.length > 0 || refreshPages) {
				await this.hmrManager.handleFileChanges(
					hmrCandidates.map((file) => file.filePath),
					{ broadcast: !shouldReloadBrowser, ...(refreshPages ? { refreshPages } : {}) },
				);
			}
		} finally {
			if (shouldReloadBrowser) {
				this.requestBrowserReload();
			}
		}
	}

	private isRouteDirectoryEvent(directoryPath: string): boolean {
		const resolvedPath = path.resolve(directoryPath);
		const router = requireAppRuntime(this.appConfig).router;
		return router
			? router.containsRouteSource(resolvedPath)
			: isPathInside(resolvedPath, this.appConfig.absolutePaths.pagesDir);
	}

	/**
	 * Handles and logs errors that occur during file watching.
	 *
	 * @param {unknown} error - The error to handle
	 */
	handleError(error: unknown) {
		this.reportError('Watcher error', error);
	}

	/**
	 * Logs an error and shows it in the browser error overlay.
	 */
	private reportError(context: string, error: unknown): void {
		if (error instanceof Error) {
			this.hmrManager.broadcast({ type: 'error', message: error.message });
		}
		appLogger.error(`${context}: ${formatErrorWithStack(error)}`);
	}

	/**
	 * @remarks
	 * The subscription watches `srcDir` recursively alongside external recorded
	 * inputs, restart files, workspace roots used by recorded inputs, and additional watch paths. Processor
	 * notifications share the same file-change pipeline. The filesystem adapter
	 * coalesces native events for one path across a 50 ms window.
	 *
	 * A glob in `additionalWatchPaths` is watched through its static base
	 * directory, which can be the project root for `**` patterns. Files reached
	 * only through such a base are ignored unless they match a pattern, and so
	 * are dot-directories the pattern does not name, so a broad base does not
	 * feed unrelated files into the change pipeline. Readiness rejects and closes
	 * the subscription if the filesystem adapter does not become ready within 30 seconds.
	 */
	public async createWatcherSubscription() {
		if (this.watcher) {
			return this.waitForWatcherReady();
		}

		const buildInputIndex = requireBuildRuntime(this.appConfig).buildInputIndex;
		seedProcessorWatchPaths(this.appConfig, buildInputIndex);
		const recordedWatchPaths = buildInputIndex.recordedWatchPaths();
		this.workspacePackageRoots = resolveWorkspacePackageWatchRoots(this.appConfig.rootDir);
		const activeWorkspacePackageRoots = new Set(
			this.workspacePackageRoots.filter((root) =>
				recordedWatchPaths.some((filePath) => isPathInside(filePath, root)),
			),
		);
		const srcDir = this.appConfig.absolutePaths.srcDir;
		const literalPaths = new Set<string>([srcDir]);
		const { pagesDir, includesDir, publicDir } = this.appConfig.absolutePaths;
		for (const sourceDir of [pagesDir, includesDir, publicDir]) {
			if (!isPathInside(sourceDir, srcDir) && fileSystem.exists(sourceDir)) {
				literalPaths.add(sourceDir);
			}
		}
		for (const recordedPath of recordedWatchPaths) {
			if (
				!isPathInside(recordedPath, srcDir) &&
				!this.workspacePackageRoots.some((root) => isPathInside(recordedPath, root))
			) {
				literalPaths.add(recordedPath);
			}
		}

		const globWatchPaths: AdditionalWatchPath[] = [];
		for (const pattern of this.appConfig.additionalWatchPaths) {
			const watchPath = resolveAdditionalWatchPath(pattern, this.appConfig.rootDir);
			if (!watchPath.glob) {
				literalPaths.add(watchPath.base);
				continue;
			}

			if (path.dirname(watchPath.base) === watchPath.base) {
				appLogger.warn(
					`additionalWatchPaths entry "${pattern}" watches the filesystem root; start it with a directory.`,
				);
			}
			globWatchPaths.push(watchPath);
		}

		for (const restartPath of resolveRuntimeRestartWatchPaths(this.appConfig)) {
			literalPaths.add(restartPath);
		}

		const ignoreProjectPath = createProjectWatcherIgnorePredicate(
			{
				...this.appConfig.absolutePaths,
				distDir: path.resolve(this.appConfig.rootDir, this.appConfig.distDir),
			},
			this.workspacePackageRoots,
		);
		const watchOptions: WatchOptions = {
			ignored: (watchedPath, stats) => {
				if (ignoreProjectPath(watchedPath)) return true;
				if (
					!stats ||
					[...literalPaths].some(
						(literalPath) =>
							isPathInside(watchedPath, literalPath) || isPathInside(literalPath, watchedPath),
					) ||
					[...activeWorkspacePackageRoots].some(
						(root) => isPathInside(watchedPath, root) || isPathInside(root, watchedPath),
					)
				)
					return false;
				return stats.isDirectory
					? !globWatchPaths.some((watchPath) => mayContainAdditionalWatchMatches(watchedPath, watchPath))
					: !globWatchPaths.some((watchPath) => matchesAdditionalWatchPath(watchedPath, watchPath));
			},
			modifiedSince: this.changesSince,
			onChange: (change) => this.handleWatchChange(change),
			onError: (error) => {
				this.handleError(error);
				const processorError = error instanceof Error ? error : new Error(String(error));
				for (const processor of this.appConfig.processors.values()) {
					try {
						processor.getWatchConfig()?.onError?.(processorError);
					} catch (hookError) {
						this.handleError(hookError);
					}
				}
			},
		};
		const initialWatchPaths = [
			...literalPaths,
			...activeWorkspacePackageRoots,
			...new Set(globWatchPaths.map(({ base }) => base)),
		];
		for (const watchPath of initialWatchPaths) this.watchedPaths.add(path.resolve(watchPath));
		const watcher = fileSystem.watch(initialWatchPaths, watchOptions);
		this.watcher = watcher;
		const workspacePackageRootsAdding = new Set<string>();
		/**
		 * @remarks
		 * A recorded input may not be published again, so inputs arriving during registration request one retry on failure.
		 */
		const workspacePackageRootsToRetry = new Set<string>();
		const addWorkspacePackageRoot = (root: string, readSince = Date.now()) => {
			activeWorkspacePackageRoots.add(root);
			this.watchedPaths.add(root);
			workspacePackageRootsAdding.add(root);
			void watcher.add([root], readSince).then(
				() => {
					workspacePackageRootsAdding.delete(root);
					workspacePackageRootsToRetry.delete(root);
				},
				() => {
					workspacePackageRootsAdding.delete(root);
					activeWorkspacePackageRoots.delete(root);
					this.watchedPaths.delete(root);
					if (!this.closed && workspacePackageRootsToRetry.delete(root))
						addWorkspacePackageRoot(root, readSince);
				},
			);
		};

		this.watcherReady = new Promise<void>((resolve, reject) => {
			this.rejectWatcherReady = reject;
			this.watcherReadyTimeout = setTimeout(() => {
				this.watcherReadyTimeout = undefined;
				this.rejectWatcherReady = undefined;
				reject(
					new Error(
						`Filesystem watcher did not become ready within ${ProjectWatcher.watcherReadyTimeoutMs}ms`,
					),
				);
			}, ProjectWatcher.watcherReadyTimeoutMs);
			watcher.ready.then(
				() => {
					this.clearWatcherReadyTimeout();
					this.rejectWatcherReady = undefined;
					resolve();
				},
				(error) => {
					this.clearWatcherReadyTimeout();
					this.rejectWatcherReady = undefined;
					reject(error);
				},
			);
		});

		this.unsubscribeFromRecordedWatchPaths = buildInputIndex.subscribeToWatchPaths((filePath, readSince) => {
			const watcher = this.watcher;
			if (this.closed || !watcher) {
				return;
			}
			if (ignoreProjectPath(filePath)) {
				return;
			}
			const resolvedPath = path.resolve(filePath);
			const matchingWorkspaceRoots = this.workspacePackageRoots.filter((root) =>
				isPathInside(resolvedPath, root),
			);
			if (matchingWorkspaceRoots.length > 0) {
				if (
					readSince !== undefined &&
					matchingWorkspaceRoots.some((root) => activeWorkspacePackageRoots.has(root)) &&
					savedSince(resolvedPath, readSince)
				) {
					void this.handleFileChange(resolvedPath);
				}
				for (const root of matchingWorkspaceRoots) {
					if (activeWorkspacePackageRoots.has(root)) {
						if (workspacePackageRootsAdding.has(root)) workspacePackageRootsToRetry.add(root);
						continue;
					}
					addWorkspacePackageRoot(root, readSince);
				}
				return;
			}
			if (
				literalPaths.has(resolvedPath) ||
				[...literalPaths, ...activeWorkspacePackageRoots].some((watchedPath) =>
					isPathInside(resolvedPath, watchedPath),
				)
			) {
				return;
			}
			literalPaths.add(resolvedPath);
			this.watchedPaths.add(resolvedPath);
			void watcher.add([resolvedPath], readSince).catch(() => {
				literalPaths.delete(resolvedPath);
				this.watchedPaths.delete(resolvedPath);
			});
		});

		const readyWatcher = await this.waitForWatcherReady();
		await this.stylesheets.prewarm();
		return readyWatcher;
	}

	private handleWatchChange(change: FileChange): Promise<void> {
		if (change.type === 'rescan') {
			this.handleRuntimeRestart(change.path);
			return Promise.resolve();
		}
		if (change.type === 'addDir' || change.type === 'unlinkDir') {
			return this.handleDirectoryChange(change.path);
		}
		return this.handleFileChange(change.path, change.type);
	}

	/**
	 * Closes the active filesystem watcher subscription.
	 *
	 * @remarks
	 * Safe to call multiple times. Used when tearing down dev servers in tests
	 * and other short-lived Ecopages runtimes.
	 */
	public close(): Promise<void> {
		if (this.closePromise) {
			return this.closePromise;
		}

		this.closePromise = this.closeWatcher();
		return this.closePromise;
	}

	private async closeWatcher(): Promise<void> {
		this.closed = true;
		this.clearWatcherReadyTimeout();
		this.rejectWatcherReady?.(new Error('Filesystem watcher closed before it became ready'));
		this.rejectWatcherReady = undefined;
		this.unsubscribeFromRecordedWatchPaths?.();
		this.unsubscribeFromRecordedWatchPaths = undefined;

		this.clearPendingFlushTimers();
		this.pendingDevFileKinds.clear();
		this.pendingDirectoryPaths.clear();
		for (const resolve of this.pendingFlushResolvers.splice(0)) {
			resolve();
		}

		await this.watcher?.close();
		this.watcher = null;

		await this.changeQueue.catch(() => undefined);
	}
}

function formatErrorWithStack(error: unknown): string {
	return error instanceof Error ? (error.stack ?? error.message) : String(error);
}

function watcherEventToDevFileChangeKind(event: 'change' | 'add' | 'unlink'): DevFileChangeKind {
	if (event === 'add') {
		return 'created';
	}
	if (event === 'unlink') {
		return 'deleted';
	}
	return 'changed';
}

function takePendingDevFileChanges(pending: Map<string, DevFileChangeKind>): DevFileChanges {
	const changed: string[] = [];
	const created: string[] = [];
	const deleted: string[] = [];

	for (const [filePath, kind] of pending) {
		if (kind === 'created') {
			created.push(filePath);
		} else if (kind === 'deleted') {
			deleted.push(filePath);
		} else {
			changed.push(filePath);
		}
	}
	pending.clear();

	return { changed, created, deleted };
}

/** What failed while a batch was handled, and its error. */
type BatchFailure = [context: string, error: unknown];

function takePendingDirectoryPaths(pending: Set<string>): string[] {
	const directoryPaths = [...pending];
	pending.clear();
	return directoryPaths;
}

/** Whether `filePath` lies in one of a Processor's watch `paths`, or the Processor declares none. */
function isProcessorInput(filePath: string, paths: readonly string[]): boolean {
	return paths.length === 0 || paths.some((watchPath) => isPathInside(filePath, watchPath));
}

/**
 * A bridge that holds what a Processor or the stylesheet service sends until `flush` or `discardUpdates`, and forwards
 * it in the order it was sent.
 *
 * @remarks
 * A Processor sends an `update` of a module its plugins provide from `onChanges`, before the watcher has marked the
 * inputs of those plugins changed. The URL the browser imports is the one the modules that import it name, and it
 * moves only with that mark; an event sent first would name the version the browser already holds and import its
 * cached module. The watcher flushes once the marks are applied. A Processor that fails never gets its marks, so
 * the updates it sent are discarded and the rest of what it sent still leaves: the watcher reports the failure.
 */
function deferBridge(bridge: IClientBridge): {
	bridge: IClientBridge;
	flush: () => void;
	discardUpdates: () => void;
} {
	const held: Array<{ isUpdate: boolean; send: () => void }> = [];
	const hold = (isUpdate: boolean, send: () => void): void => void held.push({ isUpdate, send });
	return {
		bridge: {
			broadcast: (event) => hold(event.type === 'update', () => bridge.broadcast(event)),
			reload: () => hold(false, () => bridge.reload()),
			cssUpdate: (sourceFile) => hold(false, () => bridge.cssUpdate(sourceFile)),
			update: (modulePath) => hold(true, () => bridge.update(modulePath)),
			error: (message) => hold(false, () => bridge.error(message)),
			get subscriberCount() {
				return bridge.subscriberCount;
			},
		},
		flush: () => {
			for (const { send } of held.splice(0)) send();
		},
		discardUpdates: () => {
			for (const { isUpdate, send } of held.splice(0)) if (!isUpdate) send();
		},
	};
}
