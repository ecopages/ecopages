import {
	lstatSync,
	realpathSync,
	statSync,
	watch as watchFs,
	type Dirent,
	type FSWatcher,
	type Stats,
	type WatchOptionsWithStringEncoding,
} from 'node:fs';
import { lstat as lstatAsync, readdir as readdirAsync, stat as statAsync } from 'node:fs/promises';
import { path } from '../path.ts';
import type { FileChange, FileStats, FileWatcher, WatchOptions } from '../types.ts';
import { hasSameEntryVersion, nextRescanWaitMs, RescanReports, SAFETY_RESCAN_DEFAULT_MS } from './safety-rescan.ts';

type PathScope = 'directory' | 'file' | 'unknown';
type EntryKind = 'directory' | 'file';

type WatchedPath = {
	requestedPath: string;
	requestedRootPath: string;
	canonicalPath: string;
	rootPath: string;
	scope: PathScope;
};

/**
 * What one scan of a watch root has found so far.
 *
 * @remarks
 * A scan walks a folder before its children, so the paths `ignored` accepted stand for their ancestors: `ignored`
 * runs once for an entry instead of once for the entry and each ancestor.
 */
class RootScan {
	public readonly entries = new Set<string>();
	public readonly changedEntries = new Set<string>();
	public readonly unreadableDirectories = new Set<string>();
	private readonly accepted = new Map<WatchedPath, Set<string>>();

	public acceptedFor(watchedPath: WatchedPath): ReadonlySet<string> | undefined {
		return this.accepted.get(watchedPath);
	}

	public accept(watchedPath: WatchedPath, reportedPath: string): void {
		const acceptedForPath = this.accepted.get(watchedPath) ?? new Set<string>();
		acceptedForPath.add(reportedPath);
		this.accepted.set(watchedPath, acceptedForPath);
	}
}

type WatchRoot = {
	path: string;
	recursive: boolean;
	transient?: boolean;
};

type RootReconcileRequest = {
	root: WatchRoot;
	notifyRescan: boolean;
	origin?: ChangeOrigin;
};

type PendingPathChange = {
	timer: ReturnType<typeof setTimeout>;
	/** When the last native `change` for the path arrived, in milliseconds since the epoch. */
	changedAt: number | undefined;
};

/**
 * `fs.watch` options including `ignore`.
 *
 * @remarks
 * `@types/node` 24.13 does not declare `ignore` yet. Node releases that support it, and Bun, skip ignored
 * paths of a recursive root; older Node 24 releases ignore the option and watch every entry.
 */
type NativeWatchOptions = WatchOptionsWithStringEncoding & { ignore?: (relativePath: string) => boolean };

const CHANGE_COALESCING_MS = 50;
/** The coarsest step of a file system's timestamps, that of FAT volumes. */
const TIMESTAMP_RESOLUTION_MS = 2_000;
/**
 * How far a file's timestamp can be behind the clock of this process.
 *
 * @remarks
 * Linux and Windows stamp files with the time of the last timer tick, at most 10 and 16 ms ago.
 */
const TIMESTAMP_LAG_MS = 20;

/**
 * Where a change came from: a native event, or a safety rescan that found what the native watcher dropped.
 */
type ChangeOrigin = 'native' | 'rescan';

/**
 * Tuning the watcher exposes to its own tests.
 */
export interface RecursiveFileWatcherInternals {
	/** Shortest wait between safety rescans of the watched roots. */
	safetyRescanMs?: number;
	/** Whether to run safety rescans. Defaults to whether the platform's native watcher can drop events. */
	rescans?: boolean;
}

let rescanWatcher: (watcher: RecursiveFileWatcher) => Promise<void>;

/**
 * Runs one safety rescan of `watcher` now, and resolves when it has reported what differs.
 *
 * @remarks
 * For the tests and the rescan benchmark. The rescan stays private to the class: the class hands this function
 * access from a static block, so `RecursiveFileWatcher` has no public member for it.
 */
export function rescanNow(watcher: RecursiveFileWatcher): Promise<void> {
	return rescanWatcher(watcher);
}

/**
 * Watches requested filesystem paths with native directory watchers.
 *
 * @remarks
 * Existing entries are indexed before readiness so rename events can distinguish adds, replacements and directory
 * removals. Indexing emits no initial changes.
 */
export class RecursiveFileWatcher implements FileWatcher {
	static {
		rescanWatcher = (watcher) => watcher.rescan();
	}

	public readonly ready: Promise<void>;
	private readonly options: WatchOptions;
	private readonly watchedPaths: WatchedPath[] = [];
	private readonly watchers = new Map<FSWatcher, WatchRoot>();
	private readonly knownEntries = new Map<string, EntryKind>();
	private readonly knownStats = new Map<string, Stats>();
	private readonly ignoredDirectories = new Set<string>();
	private readonly pendingChanges = new Map<string, PendingPathChange>();
	private readonly pendingRootReconciles = new Map<string, ReturnType<typeof setTimeout>>();
	private readonly pendingRootReconcileNotifications = new Map<string, boolean>();
	private readonly activeRootReconciles = new Map<string, Promise<void>>();
	private readonly rootsToReconcileAgain = new Map<string, RootReconcileRequest>();
	private readonly rootsToReconcileAfterIndex = new Map<string, RootReconcileRequest>();
	private readonly changesDuringIndex = new Map<string, number | undefined>();
	private readonly modifiedDuringIndex = new Map<string, readonly string[]>();
	private pathUpdates: Promise<void> = Promise.resolve();
	private indexing = false;
	private readyResolve!: () => void;
	private readyReject!: (error: unknown) => void;
	private readySettled = false;
	private closed = false;
	private closePromise: Promise<void> | undefined;
	private readonly safetyRescanMs: number;
	private readonly rescansEnabled: boolean;
	private lastSafetyRescanError: string | undefined;
	private readonly rescanReports: RescanReports;
	private safetyRescanTimer: ReturnType<typeof setTimeout> | undefined;
	private initialIndexStarted = false;
	/** While paths are indexed: a file modified at or after this time is reported. */
	private reportModifiedSince: number | undefined;

	public constructor(paths: readonly string[], options: WatchOptions, internals: RecursiveFileWatcherInternals = {}) {
		this.options = options;
		this.safetyRescanMs = internals.safetyRescanMs ?? SAFETY_RESCAN_DEFAULT_MS;
		this.rescanReports = new RescanReports(this.safetyRescanMs);
		this.rescansEnabled = internals.rescans ?? dropsNativeEvents();
		this.ready = new Promise<void>((resolve, reject) => {
			this.readyResolve = resolve;
			this.readyReject = reject;
		});
		void this.add(paths).then(
			() => {
				this.readySettled = true;
				this.readyResolve();
			},
			(error: unknown) => {
				this.readySettled = true;
				this.readyReject(error);
				void this.close();
			},
		);
	}

	/**
	 * @remarks
	 * A failed registration rejects this call but does not poison later calls queued on the same watcher.
	 */
	public add(paths: readonly string[], modifiedSince = Date.now()): Promise<void> {
		const update = this.pathUpdates.then(() => this.addPaths(paths, modifiedSince));
		this.pathUpdates = update.catch((error: unknown) => this.handleError(error)).catch(() => undefined);
		return update;
	}

	public close(): Promise<void> {
		if (this.closePromise) return this.closePromise;
		this.closed = true;
		this.closePromise = this.closeWatchers();
		return this.closePromise;
	}

	private async closeWatchers(): Promise<void> {
		clearTimeout(this.safetyRescanTimer);
		this.safetyRescanTimer = undefined;
		this.rescanReports.clear();
		for (const pending of this.pendingChanges.values()) clearTimeout(pending.timer);
		this.pendingChanges.clear();
		for (const pending of this.pendingRootReconciles.values()) clearTimeout(pending);
		this.pendingRootReconciles.clear();
		this.pendingRootReconcileNotifications.clear();
		this.rootsToReconcileAgain.clear();
		this.rootsToReconcileAfterIndex.clear();
		for (const watcher of this.watchers.keys()) watcher.close();
		this.watchers.clear();
	}

	private async addPaths(paths: readonly string[], modifiedSince: number): Promise<void> {
		const initial = !this.initialIndexStarted;
		this.initialIndexStarted = true;
		if (this.closed || paths.length === 0) return;
		this.ignoredDirectories.clear();
		const requestedPaths = new Set(this.watchedPaths.map(({ requestedPath }) => requestedPath));
		const newPaths = paths
			.map((watchPath) => resolveWatchedPath(watchPath))
			.filter(({ requestedPath }) => {
				if (requestedPaths.has(requestedPath)) return false;
				requestedPaths.add(requestedPath);
				return true;
			});
		if (!newPaths.length) return;

		const existingWatchRoots = new Set([...this.watchers.values()].map(rootKey));
		const nativeWatchRegistrationStartedAt = performance.now();
		this.indexing = true;
		try {
			this.watchedPaths.push(...newPaths);
			for (const watcher of this.getWatchRoots()) this.openWatcher(watcher);
			this.reportModifiedSince = initial ? this.options.modifiedSince : modifiedSince - TIMESTAMP_LAG_MS;
			await this.seedKnownEntries(newPaths);
			this.reportModifiedSince = undefined;
			if (this.closed) return;
			for (const watcher of this.getWatchRoots()) this.openWatcher(watcher);
			await this.catchUpNewWatchRoots(existingWatchRoots, nativeWatchRegistrationStartedAt);
			this.closeUnneededWatchers();
			this.startSafetyRescans();
			for (const mappedPaths of this.modifiedDuringIndex.values()) this.emitChange('change', mappedPaths);
		} catch (error) {
			this.rollbackAddedPaths(newPaths, existingWatchRoots);
			throw error;
		} finally {
			this.indexing = false;
			this.reportModifiedSince = undefined;
			this.modifiedDuringIndex.clear();
			for (const [changePath, changedAt] of this.changesDuringIndex) this.queueChange(changePath, changedAt);
			this.changesDuringIndex.clear();
			for (const { root, notifyRescan } of this.rootsToReconcileAfterIndex.values())
				this.scheduleRootReconcile(root, notifyRescan);
			this.rootsToReconcileAfterIndex.clear();
		}
	}

	/**
	 * Starts the periodic rescans that report what the native watcher dropped, where it can drop.
	 *
	 * @remarks
	 * On macOS, `fseventsd` drops events for every watcher on the volume while other processes write many files, and
	 * Node and Bun do not pass the drop flag on, so an edit made then is never reported. A measured raw `fs.watch`
	 * lost 8 edits in 10 with six writers, under either runtime. Each rescan checks the watched roots against the
	 * index and reports what differs, as the native events would have: a recursive root with
	 * {@link reconcileWatchRoot}, a non-recursive one by checking the paths it exists to watch.
	 *
	 * One timer serves every root and each root goes through the same reconcile scheduler as an event with no file
	 * name, so a root is never reconciled twice at once and nothing runs while the index is being built. Ignored
	 * directories are not entered. The wait before the next rescan is ten times the duration of the last, so a
	 * large tree is scanned rarely, but never more than five intervals, so a missed change is reported within a
	 * bounded time even when the volume is slow. `close()` stops the timer. The `ignored` callback runs for every
	 * entry on every rescan, so it should be cheap.
	 *
	 * A rescan sees what is on disk when it runs, so it recovers a change that is still there. A file created and
	 * deleted again between two rescans, or between `ready` and the first rescan on macOS when the native stream
	 * has not started, is never reported: neither its creation nor its removal. That is a limit of recovering by
	 * rescan, not a case a faster rescan would close.
	 */
	private startSafetyRescans(): void {
		if (this.safetyRescanTimer || this.closed || !this.rescansEnabled) return;
		this.scheduleSafetyRescan(this.safetyRescanMs);
	}

	private scheduleSafetyRescan(delayMs: number): void {
		if (this.closed) return;
		this.safetyRescanTimer = setTimeout(() => {
			void this.runSafetyRescan();
		}, delayMs);
		this.safetyRescanTimer.unref();
	}

	/**
	 * Follows the watched paths that did not exist yet down to the deepest ancestor that exists now.
	 *
	 * @remarks
	 * A path that is still missing is watched through its nearest existing ancestor, and each ancestor created
	 * later is followed by the native event that announces it. When that event is dropped, no scan of a watched
	 * root finds the new ancestor, which is not inside any watched path, so the rescan looks for it here.
	 */
	private async followMissingPaths(): Promise<void> {
		for (const watchedPath of [...this.watchedPaths]) {
			if (this.closed) return;
			if (watchedPath.scope !== 'unknown') continue;
			let existing = watchedPath.canonicalPath;
			let stats = await tryStatAsync(existing);
			while (!stats && existing !== path.dirname(existing)) {
				existing = path.dirname(existing);
				stats = await tryStatAsync(existing);
			}
			if (!stats) continue;
			if (existing === watchedPath.canonicalPath) await this.reconcileCurrentEntry(existing, 'rescan');
			else this.watchMissingPathAncestors(existing, stats);
		}
	}

	/**
	 * Checks the paths a non-recursive root exists to watch, one by one, instead of listing its directory.
	 *
	 * @remarks
	 * A non-recursive root watches the parent of a watched file or directory, so that its removal and return are
	 * seen, or the nearest existing ancestor of a path that does not exist yet. Such a directory can be large and
	 * holds mostly entries nobody asked about, such as the system's temporary directory, so only the watched paths
	 * are stat-ed.
	 */
	private async reconcileWatchedPaths(root: WatchRoot): Promise<void> {
		for (const watchedPath of [...this.watchedPaths]) {
			if (this.closed) return;
			const watchesRoot =
				watchedPath.scope === 'directory'
					? path.dirname(watchedPath.canonicalPath) === root.path
					: watchedPath.rootPath === root.path;
			if (watchesRoot) await this.reconcileCurrentEntry(watchedPath.canonicalPath, 'rescan');
		}
	}

	private async runSafetyRescan(): Promise<void> {
		const startedAt = performance.now();
		await this.rescan();
		this.safetyRescanTimer = undefined;
		this.scheduleSafetyRescan(nextRescanWaitMs(performance.now() - startedAt, this.safetyRescanMs));
	}

	/**
	 * Checks every watched root against the index once, and reports what differs.
	 *
	 * @remarks
	 * The rescan timer calls this; {@link rescanNow} lets the tests and the safety rescan benchmark call it too. It
	 * does nothing while the index is being built.
	 */
	private async rescan(): Promise<void> {
		this.rescanReports.prune();
		if (this.indexing) return;
		await this.rescanSafely(() => this.followMissingPaths());
		for (const root of this.getWatchRoots()) {
			if (this.closed) return;
			await this.rescanSafely(async () => {
				if (root.recursive) await this.beginRootReconcile({ root, notifyRescan: false, origin: 'rescan' });
				else if (!this.indexing && !this.activeRootReconciles.has(rootKey(root)))
					await this.reconcileWatchedPaths(root);
			});
		}
	}

	/**
	 * Runs one step of a rescan so that its failure ends that step only, and reports a failure that repeats once.
	 */
	private async rescanSafely(step: () => Promise<void>): Promise<void> {
		try {
			await step();
			this.lastSafetyRescanError = undefined;
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			if (message !== this.lastSafetyRescanError) this.handleError(error);
			this.lastSafetyRescanError = message;
		}
	}

	private rollbackAddedPaths(paths: readonly WatchedPath[], existingWatchRoots: ReadonlySet<string>): void {
		for (const watchedPath of paths) {
			const index = this.watchedPaths.indexOf(watchedPath);
			if (index !== -1) this.watchedPaths.splice(index, 1);
		}
		for (const [entryPath] of this.knownEntries) {
			if (this.getMappedPaths(entryPath).length) continue;
			this.knownEntries.delete(entryPath);
			this.knownStats.delete(entryPath);
		}
		for (const ignoredPath of this.ignoredDirectories) {
			if (!this.getMappedPaths(ignoredPath).length) this.ignoredDirectories.delete(ignoredPath);
		}
		for (const [watcher, root] of this.watchers) {
			if (existingWatchRoots.has(rootKey(root))) continue;
			watcher.close();
			this.watchers.delete(watcher);
		}
		this.closeUnneededWatchers();
	}

	/**
	 * @remarks
	 * `fs.watch` does not expose a registration-ready event. Allow newly opened native roots to settle, then reconcile once
	 * so an edit in the registration window is not lost before `ready` or `add()` resolves. Where the native stream
	 * starts later than `fs.watch` returns, as it does on macOS, an edit made right after this can still go
	 * unreported; the safety rescan reports it within its bounded delay.
	 */
	private async catchUpNewWatchRoots(
		existingWatchRoots: ReadonlySet<string>,
		registrationStartedAt: number,
	): Promise<void> {
		const newWatchRoots = this.getWatchRoots().filter((root) => !existingWatchRoots.has(rootKey(root)));
		if (!newWatchRoots.length) return;
		const remainingWaitMs = CHANGE_COALESCING_MS - (performance.now() - registrationStartedAt);
		if (remainingWaitMs > 0)
			await new Promise<void>((resolve) => {
				setTimeout(resolve, remainingWaitMs);
			});
		if (this.closed) return;
		for (const root of newWatchRoots) await this.reconcileWatchRoot(root, false);
	}

	private closeUnneededWatchers(): void {
		const desiredRoots = this.getWatchRoots();
		const desiredRootKeys = new Set(desiredRoots.map(rootKey));
		for (const [watcher, root] of this.watchers) {
			const existingKey = rootKey(root);
			const desiredRoot = desiredRoots.find((candidate) => rootKey(candidate) === existingKey);
			if (desiredRoot) {
				this.watchers.set(watcher, desiredRoot);
				continue;
			}
			const coveredByRecursiveRoot = desiredRoots.some(
				(candidate) => candidate.recursive && isSameOrInside(root.path, candidate.path),
			);
			if (!desiredRootKeys.has(existingKey) && root.transient && !coveredByRecursiveRoot) continue;
			watcher.close();
			this.watchers.delete(watcher);
		}
	}

	private getWatchRoots(): WatchRoot[] {
		const recursiveRoots = minimizeRoots(
			this.watchedPaths.filter(({ scope }) => scope === 'directory').map(({ canonicalPath }) => canonicalPath),
		);
		const nonRecursiveCandidates = this.watchedPaths.flatMap((watchedPath) =>
			watchedPath.scope === 'directory' ? [path.dirname(watchedPath.canonicalPath)] : [watchedPath.rootPath],
		);
		const nonRecursiveRoots = [...new Set(nonRecursiveCandidates)].filter(
			(candidate) => !recursiveRoots.some((root) => isSameOrInside(candidate, root)),
		);
		return [
			...nonRecursiveRoots.map((root) => ({
				path: root,
				recursive: false,
				transient: this.watchedPaths.some(({ rootPath, scope }) => scope === 'unknown' && rootPath === root),
			})),
			...recursiveRoots.map((root) => ({ path: root, recursive: true })),
		];
	}

	private openWatcher(root: WatchRoot): void {
		if (this.closed) return;
		if ([...this.watchers.values()].some((existingRoot) => rootKey(existingRoot) === rootKey(root))) return;
		const options: NativeWatchOptions = {
			encoding: 'utf8',
			recursive: root.recursive,
			ignore: root.recursive
				? (relativePath) => this.isSkippedByNativeWatcher(path.join(root.path, relativePath))
				: undefined,
		};
		const watcher = watchFs(root.path, options, (eventType, filename) => {
			if (filename === null) {
				if (this.indexing) {
					this.deferRootReconcile(root, eventType === 'change', this.rootsToReconcileAfterIndex);
					return;
				}
				this.scheduleRootReconcile(root);
				return;
			}
			const changedPath = path.resolve(root.path, filename.toString());
			const changedAt = eventType === 'change' ? Date.now() : undefined;
			if (this.indexing) {
				this.changesDuringIndex.set(changedPath, changedAt ?? this.changesDuringIndex.get(changedPath));
				return;
			}
			this.queueChange(changedPath, changedAt);
		});
		watcher.on('error', (error) => this.handleError(error));
		this.watchers.set(watcher, root);
	}

	/**
	 * True when every watched path that covers `canonicalPath` ignores it, or one of its folders, without stats.
	 *
	 * @remarks
	 * Passed to native recursive watchers as `ignore`. Node on Linux walks a recursive root and opens one
	 * inotify watch per entry; `ignore` stops that walk, so `node_modules` and similar trees cost no kernel
	 * watches. Only the stats-free answer is used, because `ignored` may widen later when called with stats.
	 */
	private isSkippedByNativeWatcher(canonicalPath: string): boolean {
		const ignored = this.options.ignored;
		if (!ignored) return false;
		let covered = false;
		for (const watchedPath of this.watchedPaths) {
			if (watchedPath.scope !== 'directory' || !isSameOrInside(canonicalPath, watchedPath.canonicalPath))
				continue;
			covered = true;
			const segments = path.relative(watchedPath.canonicalPath, canonicalPath).split('/').filter(Boolean);
			let reportedPath = watchedPath.requestedPath;
			let skipped = false;
			for (const segment of ['', ...segments]) {
				reportedPath = segment ? path.join(reportedPath, segment) : reportedPath;
				try {
					skipped = ignored(reportedPath);
				} catch {
					skipped = false;
				}
				if (skipped) break;
			}
			if (!skipped) return false;
		}
		return covered;
	}

	private scheduleRootReconcile(root: WatchRoot, notifyRescan = true): void {
		if (this.closed) return;
		const key = rootKey(root);
		this.pendingRootReconcileNotifications.set(
			key,
			this.pendingRootReconcileNotifications.get(key) === true || notifyRescan,
		);
		const pending = this.pendingRootReconciles.get(key);
		if (pending) clearTimeout(pending);
		const timer = setTimeout(() => {
			this.pendingRootReconciles.delete(key);
			const reconcileRequest = {
				root,
				notifyRescan: this.pendingRootReconcileNotifications.get(key) === true,
			};
			this.pendingRootReconcileNotifications.delete(key);
			void this.beginRootReconcile(reconcileRequest);
		}, CHANGE_COALESCING_MS);
		this.pendingRootReconciles.set(key, timer);
	}

	private beginRootReconcile(request: RootReconcileRequest): Promise<void> {
		if (this.indexing) {
			this.deferRootReconcile(request.root, request.notifyRescan, this.rootsToReconcileAfterIndex);
			return Promise.resolve();
		}
		const key = rootKey(request.root);
		if (this.activeRootReconciles.has(key)) {
			this.deferRootReconcile(request.root, request.notifyRescan, this.rootsToReconcileAgain);
			return Promise.resolve();
		}
		const reconciliation = this.reconcileWatchRoot(request.root, request.notifyRescan, request.origin);
		this.activeRootReconciles.set(key, reconciliation);
		return reconciliation
			.catch((error: unknown) => {
				if (request.origin === 'rescan') throw error;
				this.handleError(error);
			})
			.finally(() => {
				this.activeRootReconciles.delete(key);
				const nextRequest = this.rootsToReconcileAgain.get(key);
				this.rootsToReconcileAgain.delete(key);
				if (nextRequest) this.scheduleRootReconcile(nextRequest.root, nextRequest.notifyRescan);
			});
	}

	private deferRootReconcile(
		root: WatchRoot,
		notifyRescan: boolean,
		requests: Map<string, RootReconcileRequest>,
	): void {
		const key = rootKey(root);
		requests.set(key, {
			root,
			notifyRescan: requests.get(key)?.notifyRescan === true || notifyRescan,
		});
	}

	/**
	 * @remarks
	 * Some platforms omit filenames from native watch events. A root scan reconciles known entries so one such event
	 * cannot leave the subscription stale. A reconciliation can emit rescan events for mapped requested paths so
	 * consumers can invalidate the affected roots.
	 *
	 * A safety rescan passes its `origin`, so that what it reports is remembered and a native `change` that is only
	 * late is not reported again.
	 */
	private async reconcileWatchRoot(
		root: WatchRoot,
		notifyRescan: boolean,
		origin: ChangeOrigin = 'native',
	): Promise<void> {
		if (this.closed) return;
		const snapshot = await this.scanWatchRoot(root);
		const removedEntries = this.getRemovedReconciliationEntries(root, snapshot);
		if (this.indexing) {
			for (const [entryPath] of removedEntries) this.deferIndexedChange(entryPath);
			for (const entryPath of snapshot.changedEntries) this.deferIndexedChange(entryPath);
			return;
		}
		for (const [entryPath] of removedEntries) {
			if (this.closed) return;
			await this.reconcileRemovedEntry(entryPath, origin);
		}
		for (const entryPath of snapshot.changedEntries) {
			if (this.closed) return;
			await this.reconcileCurrentEntry(entryPath, origin);
		}
		if (notifyRescan && !this.closed)
			for (const rescanPath of this.getMappedRescanPaths(root)) {
				if (this.closed) return;
				this.options.onChange({ type: 'rescan', path: rescanPath });
			}
	}

	private async scanWatchRoot(root: WatchRoot): Promise<RootScan> {
		const scan = new RootScan();
		let rootStats: Stats | undefined;
		try {
			rootStats = await tryStatAsync(root.path);
		} catch (error) {
			if (isPermissionError(error)) {
				scan.unreadableDirectories.add(root.path);
				return scan;
			}
			throw error;
		}
		let canRecurse = !root.recursive;
		if (root.recursive && rootStats) canRecurse = this.collectReconciliationEntry(root.path, rootStats, scan);
		if (rootStats?.isDirectory() && canRecurse)
			await this.collectReconciliationChildren(root.path, root.recursive, scan);
		return scan;
	}

	private getRemovedReconciliationEntries(root: WatchRoot, snapshot: RootScan): Array<[string, EntryKind]> {
		const removedEntries = [...this.knownEntries.entries()]
			.filter(
				([entryPath]) =>
					isPathWatchedByRoot(entryPath, root) &&
					!snapshot.entries.has(entryPath) &&
					![...snapshot.unreadableDirectories].some((directoryPath) =>
						isSameOrInside(entryPath, directoryPath),
					),
			)
			.sort(([left], [right]) => right.length - left.length);
		return removedEntries;
	}

	private async reconcileRemovedEntry(entryPath: string, origin: ChangeOrigin = 'native'): Promise<void> {
		let stats: Stats | undefined;
		try {
			stats = await tryLstatAsync(entryPath);
		} catch (error) {
			if (isPermissionError(error)) return;
			throw error;
		}
		if (this.closed) return;
		if (stats) {
			const mappedPaths = this.getMappedPaths(entryPath, stats);
			if (mappedPaths.length) {
				this.flushPresentPath(
					entryPath,
					stats,
					this.knownEntries.get(entryPath),
					mappedPaths,
					undefined,
					origin,
				);
				return;
			}
		}
		this.flushRemovedPath(entryPath, this.knownEntries.get(entryPath), this.getMappedPaths(entryPath));
	}

	private async reconcileCurrentEntry(entryPath: string, origin: ChangeOrigin = 'native'): Promise<void> {
		let stats: Stats | undefined;
		try {
			stats = await tryLstatAsync(entryPath);
		} catch (error) {
			if (isPermissionError(error)) return;
			throw error;
		}
		if (this.closed) return;
		if (stats?.isDirectory()) this.watchMissingPathAncestors(entryPath, stats);
		if (!stats) {
			this.flushRemovedPath(entryPath, this.knownEntries.get(entryPath), this.getMappedPaths(entryPath));
			return;
		}
		const mappedPaths = this.getMappedPaths(entryPath, stats);
		if (!mappedPaths.length) {
			this.flushRemovedPath(entryPath, this.knownEntries.get(entryPath), mappedPaths);
			return;
		}
		this.flushPresentPath(entryPath, stats, this.knownEntries.get(entryPath), mappedPaths, undefined, origin);
	}

	private async collectReconciliationChildren(
		directoryPath: string,
		recursive: boolean,
		scan: RootScan,
	): Promise<void> {
		let children;
		try {
			children = await readdirAsync(directoryPath, { withFileTypes: true });
		} catch (error) {
			if (isMissingPathError(error)) return;
			if (isPermissionError(error)) {
				scan.unreadableDirectories.add(directoryPath);
				return;
			}
			throw error;
		}
		for (const child of children) {
			if (this.closed) return;
			const childPath = path.join(directoryPath, child.name);
			let stats: Stats | undefined;
			try {
				stats = await tryLstatAsync(childPath);
			} catch (error) {
				if (isPermissionError(error)) {
					scan.unreadableDirectories.add(childPath);
					continue;
				}
				throw error;
			}
			if (!stats) continue;
			const canRecurse = this.collectReconciliationEntry(childPath, stats, scan);
			if (recursive && canRecurse && stats.isDirectory() && !stats.isSymbolicLink()) {
				await this.collectReconciliationChildren(childPath, recursive, scan);
			}
		}
	}

	private deferIndexedChange(entryPath: string): void {
		this.changesDuringIndex.set(entryPath, this.changesDuringIndex.get(entryPath));
	}

	private collectReconciliationEntry(entryPath: string, stats: Stats, scan: RootScan): boolean {
		const mappedPaths = this.getMappedPaths(entryPath, stats, scan);
		if (mappedPaths.length) {
			scan.entries.add(entryPath);
			if (this.hasReconciliationChanged(entryPath, stats)) scan.changedEntries.add(entryPath);
		}
		return mappedPaths.length > 0;
	}

	private hasReconciliationChanged(entryPath: string, stats: Stats): boolean {
		const previousKind = this.knownEntries.get(entryPath);
		if (!previousKind || previousKind !== getEntryKind(stats)) return true;
		const previousStats = this.knownStats.get(entryPath);
		return !previousStats || !hasSameEntryVersion(previousStats, stats);
	}

	private ensureRecursiveWatcher(directoryPath: string): void {
		if (
			[...this.watchers.values()].some(
				({ path: root, recursive }) => recursive && isSameOrInside(directoryPath, root),
			)
		)
			return;
		try {
			this.openWatcher({ path: directoryPath, recursive: true });
		} catch (error) {
			this.handleError(error);
		}
	}

	private ensureNonRecursiveWatcher(directoryPath: string): void {
		if (
			[...this.watchers.values()].some(
				({ path: root, recursive }) =>
					root === directoryPath || (recursive && isSameOrInside(directoryPath, root)),
			)
		)
			return;
		try {
			this.openWatcher({ path: directoryPath, recursive: false, transient: true });
		} catch (error) {
			this.handleError(error);
		}
	}

	/**
	 * @remarks
	 * A missing target may be several levels below its nearest existing parent. Each newly created ancestor gets a
	 * non-recursive watch so the next missing segment can be followed without recursively watching unrelated files.
	 */
	private watchMissingPathAncestors(canonicalPath: string, stats: Stats | undefined): void {
		if (!stats?.isDirectory()) return;
		for (const watchedPath of this.watchedPaths) {
			if (
				watchedPath.canonicalPath === canonicalPath ||
				!isSameOrInside(watchedPath.canonicalPath, canonicalPath) ||
				this.isIgnoredAncestor(canonicalPath, watchedPath, stats)
			)
				continue;
			this.ensureNonRecursiveWatcher(canonicalPath);
			this.catchUpMissingPath(watchedPath, canonicalPath);
		}
	}

	private catchUpMissingPath(watchedPath: WatchedPath, existingAncestor: string): void {
		const relativePath = path.relative(existingAncestor, watchedPath.canonicalPath);
		const segments = relativePath.split('/').filter(Boolean);
		let currentPath = existingAncestor;
		for (const segment of segments.slice(0, -1)) {
			currentPath = path.join(currentPath, segment);
			const stats = tryStat(currentPath);
			if (!stats?.isDirectory() || this.isIgnoredAncestor(currentPath, watchedPath, stats)) return;
			this.ensureNonRecursiveWatcher(currentPath);
		}
		if (tryStat(watchedPath.canonicalPath)) this.queueChange(watchedPath.canonicalPath);
	}

	private isIgnoredAncestor(canonicalPath: string, watchedPath: WatchedPath, stats: Stats): boolean {
		if (!this.options.ignored) return false;
		const relativePath = path.relative(watchedPath.rootPath, canonicalPath);
		const requestedPath = path.join(watchedPath.requestedRootPath, relativePath);
		let currentPath = requestedPath;
		while (isSameOrInside(currentPath, watchedPath.requestedRootPath)) {
			const currentStats =
				currentPath === requestedPath ? stats : (this.knownStats.get(currentPath) ?? tryStat(currentPath));
			try {
				if (this.options.ignored(currentPath, currentStats ? toFileStats(currentStats) : undefined))
					return true;
			} catch (error) {
				this.handleError(error);
				return true;
			}
			if (currentPath === watchedPath.requestedRootPath) break;
			currentPath = path.dirname(currentPath);
		}
		return false;
	}

	private closeWatchersUnder(directoryPath: string): void {
		for (const [watcher, root] of this.watchers) {
			if (isSameOrInside(root.path, directoryPath)) {
				watcher.close();
				this.watchers.delete(watcher);
			}
		}
	}

	private async seedKnownEntries(watchedPaths: readonly WatchedPath[]): Promise<void> {
		for (const watchedPath of watchedPaths) {
			if (this.closed) return;
			const stats = await tryStatAsync(watchedPath.canonicalPath);
			if (!stats || !this.getMappedPaths(watchedPath.canonicalPath, stats).length) continue;
			const kind = getEntryKind(stats);
			this.knownEntries.set(watchedPath.canonicalPath, kind);
			this.knownStats.set(watchedPath.canonicalPath, stats);
			this.reportIfModifiedSince(watchedPath.canonicalPath, kind, stats);
			this.promoteUnknownPaths(watchedPath.canonicalPath, kind);
			if (watchedPath.scope === 'file') {
				continue;
			}
			if (kind === 'directory') await this.seedDirectory(watchedPath.canonicalPath);
		}
	}

	private async seedDirectory(directoryPath: string): Promise<void> {
		if (this.closed) return;
		const entries = await readDirectoryOrNothing(directoryPath);

		for (const entry of entries) {
			if (this.closed) return;
			const entryPath = path.join(directoryPath, entry.name);
			let stats: Stats | undefined;
			try {
				stats = await tryLstatAsync(entryPath);
			} catch (error) {
				if (isPermissionError(error)) continue;
				throw error;
			}
			if (!stats || !this.getMappedPaths(entryPath, stats).length) continue;
			const kind: EntryKind = entry.isDirectory() && !entry.isSymbolicLink() ? 'directory' : 'file';
			this.knownEntries.set(entryPath, kind);
			this.knownStats.set(entryPath, stats);
			this.reportIfModifiedSince(entryPath, kind, stats);
			if (kind === 'directory') await this.seedDirectory(entryPath);
		}
	}

	/**
	 * Records a file modified since `options.modifiedSince`, or since the time `add()` was given, which `addPaths`
	 * reports once indexing is done and before `ready` or `add()` resolves.
	 *
	 * @remarks
	 * Paths are added once something has read them, such as a linked package a render first reached, so their state at
	 * the call is what the caller has seen. An `add()` waits for the ones before it, and each may index a large folder,
	 * so an edit made in the meantime would be taken for the existing state.
	 *
	 * A file dated later than now is skipped: its date says nothing about an edit, and it would be reported by every
	 * watch until the clock passes that date.
	 */
	private reportIfModifiedSince(entryPath: string, kind: EntryKind, stats: Stats): void {
		const since = this.reportModifiedSince;
		if (since === undefined || kind !== 'file' || stats.mtimeMs < since) return;
		if (stats.mtimeMs > Date.now() + TIMESTAMP_LAG_MS) return;
		this.modifiedDuringIndex.set(entryPath, this.getMappedPaths(entryPath, stats));
	}

	private queueChange(canonicalPath: string, changedAt?: number): void {
		if (this.closed) return;
		try {
			const stats = tryLstat(canonicalPath);
			if (this.isInsideIgnoredDirectory(canonicalPath)) return;
			this.watchMissingPathAncestors(canonicalPath, stats);
			if (!this.getMappedPaths(canonicalPath, stats).length) return;
			const existing = this.pendingChanges.get(canonicalPath);
			if (existing) clearTimeout(existing.timer);
			const timer = setTimeout(() => {
				try {
					this.flushPendingChange(canonicalPath);
				} catch (error) {
					this.handleError(error);
				}
			}, CHANGE_COALESCING_MS);
			this.pendingChanges.set(canonicalPath, { timer, changedAt: changedAt ?? existing?.changedAt });
		} catch (error) {
			this.handleError(error);
		}
	}

	/**
	 * @remarks
	 * Native events for a new directory and a file inside it arrive in either order (Windows reports the file
	 * first), so the new parent directories of a path, those not indexed yet, are flushed before the path itself,
	 * and `addDir` always precedes the entries the directory holds.
	 */
	private flushPendingChange(canonicalPath: string): void {
		const changedAt = this.pendingChanges.get(canonicalPath)?.changedAt;
		this.cancelPendingChange(canonicalPath);
		const newParents: string[] = [];
		for (
			let parent = path.dirname(canonicalPath);
			parent !== path.dirname(parent) && !this.knownEntries.has(parent) && this.getMappedPaths(parent).length > 0;
			parent = path.dirname(parent)
		) {
			newParents.unshift(parent);
		}
		for (const parent of newParents) {
			const parentChangedAt = this.pendingChanges.get(parent)?.changedAt;
			this.cancelPendingChange(parent);
			this.flushChange(parent, parentChangedAt);
		}
		this.flushChange(canonicalPath, changedAt);
	}

	private flushChange(canonicalPath: string, changedAt: number | undefined): void {
		if (this.closed) return;
		const previousKind = this.knownEntries.get(canonicalPath);
		const stats = tryLstat(canonicalPath);
		const mappedPaths = this.getMappedPaths(canonicalPath, stats);
		if (!mappedPaths.length) return;

		if (!stats) {
			this.flushRemovedPath(canonicalPath, previousKind, mappedPaths);
			return;
		}

		this.flushPresentPath(canonicalPath, stats, previousKind, mappedPaths, changedAt);
	}

	private flushRemovedPath(canonicalPath: string, previousKind: EntryKind | undefined, mappedPaths: string[]): void {
		this.rescanReports.forget(canonicalPath);
		if (!previousKind) return;
		this.emitChange(previousKind === 'directory' ? 'unlinkDir' : 'unlink', mappedPaths);
		this.knownEntries.delete(canonicalPath);
		this.knownStats.delete(canonicalPath);
		if (previousKind === 'directory') {
			this.closeWatchersUnder(canonicalPath);
			this.removeKnownDescendants(canonicalPath);
		}
	}

	private flushPresentPath(
		canonicalPath: string,
		stats: Stats,
		previousKind: EntryKind | undefined,
		mappedPaths: string[],
		changedAt?: number,
		origin: ChangeOrigin = 'native',
	): void {
		const nextKind = getEntryKind(stats);
		const previousStats = this.knownStats.get(canonicalPath);
		if (isUnchangedFile(previousKind, nextKind, previousStats, stats, changedAt)) return;
		if (this.isLateNativeChange(canonicalPath, previousKind, nextKind, stats, changedAt)) return;
		if (previousKind && previousKind !== nextKind)
			this.removeReplacedEntry(canonicalPath, previousKind, mappedPaths);
		this.knownEntries.set(canonicalPath, nextKind);
		this.knownStats.set(canonicalPath, stats);
		this.promoteUnknownPaths(canonicalPath, nextKind);
		if (nextKind === 'directory') this.ensureRecursiveWatcher(canonicalPath);

		if (previousKind === nextKind && nextKind === 'directory') return;
		const eventType = previousKind === nextKind ? 'change' : nextKind === 'directory' ? 'addDir' : 'add';
		this.rememberRescanReport(canonicalPath, stats, nextKind, origin);
		this.emitChange(eventType, mappedPaths);
		if (!previousKind && nextKind === 'directory') {
			void this.seedAddedDirectory(canonicalPath, origin).catch((error: unknown) => this.handleError(error));
		}
	}

	/**
	 * True when a native `change` repeats what a safety rescan already reported for the same version of the file.
	 *
	 * @remarks
	 * A rescan remembers only files, so only a path that is a file before and after can repeat a report. A change of
	 * kind is a different event: the report is not consumed and expires with the ledger's time limit, and the
	 * version comparison keeps it from swallowing anything newer.
	 */
	private isLateNativeChange(
		canonicalPath: string,
		previousKind: EntryKind | undefined,
		nextKind: EntryKind,
		stats: Stats,
		changedAt: number | undefined,
	): boolean {
		return (
			changedAt !== undefined &&
			previousKind === 'file' &&
			nextKind === 'file' &&
			this.rescanReports.consumeIfRepeat(canonicalPath, stats)
		);
	}

	private rememberRescanReport(canonicalPath: string, stats: Stats, kind: EntryKind, origin: ChangeOrigin): void {
		if (origin === 'rescan' && kind === 'file') this.rescanReports.remember(canonicalPath, stats);
	}

	private removeReplacedEntry(canonicalPath: string, previousKind: EntryKind, mappedPaths: string[]): void {
		this.emitChange(previousKind === 'directory' ? 'unlinkDir' : 'unlink', mappedPaths);
		if (previousKind !== 'directory') return;
		this.closeWatchersUnder(canonicalPath);
		this.removeKnownDescendants(canonicalPath);
	}

	private async seedAddedDirectory(directoryPath: string, origin: ChangeOrigin = 'native'): Promise<void> {
		if (this.closed) return;
		for (const entry of await readDirectoryOrNothing(directoryPath)) {
			if (this.closed) return;
			await this.seedAddedEntry(path.join(directoryPath, entry.name), entry, origin);
		}
	}

	private async seedAddedEntry(entryPath: string, entry: Dirent, origin: ChangeOrigin): Promise<void> {
		const stats = await tryLstatAsync(entryPath);
		if (this.closed || !stats || this.knownEntries.has(entryPath)) return;
		const mappedPaths = this.getMappedPaths(entryPath, stats);
		if (!mappedPaths.length) return;
		const kind: EntryKind = entry.isDirectory() && !entry.isSymbolicLink() ? 'directory' : 'file';
		this.knownEntries.set(entryPath, kind);
		this.knownStats.set(entryPath, stats);
		this.cancelPendingChange(entryPath);
		this.promoteUnknownPaths(entryPath, kind);
		this.rememberRescanReport(entryPath, stats, kind, origin);
		this.emitChange(kind === 'directory' ? 'addDir' : 'add', mappedPaths);
		if (kind === 'directory') {
			this.ensureRecursiveWatcher(entryPath);
			await this.seedAddedDirectory(entryPath, origin);
		}
	}

	private removeKnownDescendants(directoryPath: string): void {
		const descendants = [...this.knownEntries.entries()]
			.filter(([entryPath]) => entryPath !== directoryPath && isSameOrInside(entryPath, directoryPath))
			.sort(([left], [right]) => right.length - left.length);
		for (const [entryPath, kind] of descendants) {
			this.cancelPendingChange(entryPath);
			this.emitChange(kind === 'directory' ? 'unlinkDir' : 'unlink', this.getMappedPaths(entryPath));
			this.knownEntries.delete(entryPath);
			this.knownStats.delete(entryPath);
		}
	}

	private cancelPendingChange(canonicalPath: string): void {
		const pending = this.pendingChanges.get(canonicalPath);
		if (!pending) return;
		clearTimeout(pending.timer);
		this.pendingChanges.delete(canonicalPath);
	}

	private promoteUnknownPaths(canonicalPath: string, kind: EntryKind): void {
		for (const watchedPath of this.watchedPaths) {
			if (watchedPath.scope === 'unknown' && watchedPath.canonicalPath === canonicalPath) {
				watchedPath.scope = kind;
				watchedPath.rootPath = kind === 'directory' ? canonicalPath : path.dirname(canonicalPath);
				watchedPath.requestedRootPath =
					kind === 'directory' ? watchedPath.requestedPath : path.dirname(watchedPath.requestedPath);
			}
		}
	}

	/**
	 * @param scan - The scan this entry belongs to, when there is one. Its accepted ancestors are not asked about
	 * again.
	 */
	private getMappedPaths(canonicalPath: string, stats?: Stats, scan?: RootScan): string[] {
		const mappedPaths: string[] = [];
		let hasMatchingPath = false;
		for (const watchedPath of this.watchedPaths) {
			if (watchedPath.scope === 'file' || watchedPath.scope === 'unknown') {
				if (watchedPath.canonicalPath !== canonicalPath) continue;
			} else if (!isSameOrInside(canonicalPath, watchedPath.canonicalPath)) {
				continue;
			}

			const relativePath = path.relative(watchedPath.canonicalPath, canonicalPath);
			const reportedPath = relativePath
				? path.join(watchedPath.requestedPath, relativePath)
				: watchedPath.requestedPath;
			hasMatchingPath = true;
			if (this.isIgnored(reportedPath, watchedPath, stats, scan?.acceptedFor(watchedPath))) continue;
			scan?.accept(watchedPath, reportedPath);
			mappedPaths.push(reportedPath);
		}
		if (hasMatchingPath && !mappedPaths.length && stats?.isDirectory()) this.ignoredDirectories.add(canonicalPath);
		return mappedPaths;
	}

	private getMappedRescanPaths(root: WatchRoot): string[] {
		const mappedPaths = new Set<string>();
		for (const watchedPath of this.watchedPaths) {
			if (root.recursive) {
				if (watchedPath.scope === 'directory' && watchedPath.canonicalPath === root.path)
					mappedPaths.add(watchedPath.requestedPath);
				continue;
			}
			if (watchedPath.rootPath === root.path) mappedPaths.add(watchedPath.requestedRootPath);
			else if (watchedPath.scope === 'directory' && path.dirname(watchedPath.canonicalPath) === root.path)
				mappedPaths.add(watchedPath.requestedPath);
		}
		return [...mappedPaths];
	}

	private isInsideIgnoredDirectory(canonicalPath: string): boolean {
		let currentPath = canonicalPath;
		while (true) {
			if (this.ignoredDirectories.has(currentPath)) return true;
			const parentPath = path.dirname(currentPath);
			if (parentPath === currentPath) return false;
			currentPath = parentPath;
		}
	}

	private isIgnored(
		reportedPath: string,
		watchedPath: WatchedPath,
		stats?: Stats,
		accepted?: ReadonlySet<string>,
	): boolean {
		if (!this.options.ignored) return false;
		let currentPath = reportedPath;
		while (isSameOrInside(currentPath, watchedPath.requestedPath)) {
			if (currentPath !== reportedPath && accepted?.has(currentPath)) return false;
			const currentStats =
				currentPath === reportedPath ? stats : (this.knownStats.get(currentPath) ?? tryStat(currentPath));
			try {
				if (this.options.ignored(currentPath, currentStats ? toFileStats(currentStats) : undefined))
					return true;
			} catch (error) {
				this.handleError(error);
				return true;
			}
			if (currentPath === watchedPath.requestedPath) break;
			currentPath = path.dirname(currentPath);
		}
		return false;
	}

	private emitChange(type: FileChange['type'], paths: readonly string[]): void {
		const emitted = new Set<string>();
		for (const mappedPath of paths) {
			const key = `${type}:${mappedPath}`;
			if (emitted.has(key)) continue;
			emitted.add(key);
			this.options.onChange({ type, path: mappedPath });
		}
	}

	private handleError(error: unknown): void {
		if (this.closed) return;
		if (!this.readySettled) this.readyReject(error);
		this.options.onError(error);
	}
}

function minimizeRoots(candidates: readonly string[]): string[] {
	const roots: string[] = [];
	for (const candidate of [...new Set(candidates)].sort((left, right) => left.length - right.length)) {
		if (!roots.some((root) => isSameOrInside(candidate, root))) roots.push(candidate);
	}
	return roots;
}

/**
 * True where the platform's native watcher can drop events without saying so, which is macOS under Node and Bun.
 *
 * @remarks
 * Linux can overflow its inotify queue and Windows its change buffer, but both signal it, and the watcher already
 * reconciles on that signal (an event with no file name).
 */
function dropsNativeEvents(): boolean {
	return process.platform === 'darwin';
}

function rootKey(root: WatchRoot): string {
	return `${root.recursive ? 'recursive' : 'flat'}:${root.path}`;
}

function resolveWatchedPath(input: string): WatchedPath {
	const requestedPath = path.resolve(input);
	let currentPath = requestedPath;
	const missingSegments: string[] = [];
	while (true) {
		const stats = tryStat(currentPath);
		if (stats) {
			const canonicalCurrentPath = path.fromNative(realpathSync(currentPath));
			if (missingSegments.length === 0) {
				const isDirectory = stats.isDirectory();
				return {
					requestedPath,
					requestedRootPath: isDirectory ? requestedPath : path.dirname(requestedPath),
					canonicalPath: canonicalCurrentPath,
					rootPath: isDirectory ? canonicalCurrentPath : path.dirname(canonicalCurrentPath),
					scope: isDirectory ? 'directory' : 'file',
				};
			}
			if (!stats.isDirectory()) throw new Error(`Cannot watch a path below a file: ${currentPath}`);
			return {
				requestedPath,
				requestedRootPath: path.resolve(currentPath),
				canonicalPath: path.join(canonicalCurrentPath, ...missingSegments),
				rootPath: canonicalCurrentPath,
				scope: 'unknown',
			};
		}

		const parentPath = path.dirname(currentPath);
		if (parentPath === currentPath) throw new Error(`Cannot resolve a directory to watch for ${requestedPath}`);
		missingSegments.unshift(path.basename(currentPath));
		currentPath = parentPath;
	}
}

async function readDirectoryOrNothing(directoryPath: string): Promise<Dirent[]> {
	try {
		return await readdirAsync(directoryPath, { withFileTypes: true });
	} catch (error) {
		if (isPermissionError(error) || isMissingPathError(error)) return [];
		throw error;
	}
}

function tryStat(filePath: string): Stats | undefined {
	try {
		return statSync(filePath);
	} catch (error) {
		if (isMissingPathError(error)) return undefined;
		throw error;
	}
}

function tryLstat(filePath: string): Stats | undefined {
	try {
		return lstatSync(filePath);
	} catch (error) {
		if (isMissingPathError(error)) return undefined;
		throw error;
	}
}

async function tryStatAsync(filePath: string): Promise<Stats | undefined> {
	try {
		return await statAsync(filePath);
	} catch (error) {
		if (isMissingPathError(error)) return undefined;
		throw error;
	}
}

async function tryLstatAsync(filePath: string): Promise<Stats | undefined> {
	try {
		return await lstatAsync(filePath);
	} catch (error) {
		if (isMissingPathError(error)) return undefined;
		throw error;
	}
}

function isMissingPathError(error: unknown): boolean {
	return error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR');
}

function isPermissionError(error: unknown): boolean {
	return error instanceof Error && 'code' in error && (error.code === 'EACCES' || error.code === 'EPERM');
}

function getEntryKind(stats: Stats): EntryKind {
	return stats.isDirectory() ? 'directory' : 'file';
}

/**
 * Whether a file still is the version the watcher knows, so there is nothing to report.
 *
 * @remarks
 * A native `change` is not proof of a write: on macOS, cloning a file, as a Bun copy of a large file does, sends one
 * for the source and leaves its timestamps alone. A write stamps the file with the time it happens, so only a `change`
 * that arrives within one timestamp step of the known stamp can be a second write that carries the same one.
 */
function isUnchangedFile(
	previousKind: EntryKind | undefined,
	nextKind: EntryKind,
	previousStats: Stats | undefined,
	nextStats: Stats,
	changedAt: number | undefined,
): boolean {
	if (previousKind !== 'file' || nextKind !== 'file' || previousStats === undefined) return false;
	if (!hasSameEntryVersion(previousStats, nextStats)) return false;
	return (
		changedAt === undefined || changedAt - Math.max(nextStats.mtimeMs, nextStats.ctimeMs) >= TIMESTAMP_RESOLUTION_MS
	);
}

function toFileStats(stats: Stats): FileStats {
	return {
		isFile: stats.isFile(),
		isDirectory: stats.isDirectory(),
		isSymbolicLink: stats.isSymbolicLink(),
		size: stats.size,
		mtimeMs: stats.mtimeMs,
	};
}

function isSameOrInside(candidate: string, root: string): boolean {
	return path.isWithin(root, candidate);
}

function isPathWatchedByRoot(filePath: string, root: WatchRoot): boolean {
	return root.recursive ? isSameOrInside(filePath, root.path) : path.dirname(filePath) === root.path;
}
