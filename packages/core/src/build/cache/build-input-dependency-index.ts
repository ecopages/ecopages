import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';

/**
 * Cached result kinds that share one reverse index from recorded build inputs.
 */
export type BuildInputConsumer = 'page-browser-graph' | 'html-cache' | 'entrypoint' | 'server-route-module';

/**
 * One cached result bound to the files it read.
 */
export type BuildInputBinding = {
	consumer: BuildInputConsumer;
	key: string;
};

function bindingId(binding: BuildInputBinding): string {
	return `${binding.consumer}:${binding.key}`;
}

function normalizeSourcePath(filePath: string): string {
	return path.resolve(filePath);
}

/** Gets a recorded path, and when the build that read it began if it was recorded only later. */
type WatchPathListener = (filePath: string, readSince?: number) => void;

/**
 * Reverse index from recorded filesystem inputs to Page Browser Graphs, HTML
 * cache entries, browser entrypoints, and server route modules.
 *
 * @remarks
 * `register` unbinds the previous set for that result before binding the next,
 * so the index stays bounded. `recordWatchPath` grows the watch set for the
 * process even when no result has been committed yet.
 */
export class BuildInputDependencyIndex {
	private readonly sourceToBindingIds = new Map<string, Set<string>>();
	private readonly bindingToSources = new Map<string, Set<string>>();
	private readonly bindings = new Map<string, BuildInputBinding>();
	/** Each recorded path with the earliest time a read of it is known to have begun. */
	private readonly watchPaths = new Map<string, number>();
	private readonly watchListeners = new Set<WatchPathListener>();
	private readonly changeListeners = new Set<(filePaths: readonly string[]) => void>();

	/** Tells every change listener that `filePaths` changed. */
	recordChanges(filePaths: readonly string[]): void {
		const changed = filePaths.map(normalizeSourcePath);
		for (const listener of this.changeListeners) {
			listener(changed);
		}
	}

	/**
	 * Calls `listener` with each batch of changed files.
	 *
	 * @remarks
	 * Caches that keep results across requests subscribe here and evict what a change made stale,
	 * so a lookup never re-reads its inputs.
	 */
	subscribeToChanges(listener: (filePaths: readonly string[]) => void): () => void {
		this.changeListeners.add(listener);
		return () => this.changeListeners.delete(listener);
	}

	/**
	 * Records a path the build read so the Project Watcher can subscribe to it.
	 *
	 * @param readSince - When the build began, in milliseconds since the epoch, for a path recorded once it has ended:
	 * an edit made in between is then not missed. Without it the read begins now.
	 *
	 * @remarks
	 * The listeners hear of a path again when it is recorded with an earlier time than before: a build can record a
	 * file after another one that read it later.
	 */
	recordWatchPath(filePath: string, readSince?: number): void {
		const normalized = normalizeSourcePath(filePath);
		const since = readSince ?? Date.now();
		const known = this.watchPaths.get(normalized);
		if (known !== undefined && known <= since) {
			return;
		}

		this.watchPaths.set(normalized, since);
		for (const listener of this.watchListeners) {
			listener(normalized, readSince);
		}
	}

	/**
	 * Replaces the source paths for one cached result.
	 *
	 * @param readSince - As for {@link recordWatchPath}.
	 */
	register(binding: BuildInputBinding, sourcePaths: readonly string[], readSince?: number): void {
		this.unregister(binding);

		if (sourcePaths.length === 0) {
			return;
		}

		this.add(binding, sourcePaths, readSince);
	}

	/**
	 * Adds source paths for one cached result without dropping the previous set.
	 *
	 * @param readSince - As for {@link recordWatchPath}.
	 */
	add(binding: BuildInputBinding, sourcePaths: readonly string[], readSince?: number): void {
		if (sourcePaths.length === 0) {
			return;
		}

		const id = bindingId(binding);
		this.bindings.set(id, binding);
		const existing = this.bindingToSources.get(id) ?? new Set<string>();

		for (const sourcePath of sourcePaths) {
			const normalized = normalizeSourcePath(sourcePath);
			existing.add(normalized);
			this.recordWatchPath(normalized, readSince);
			const bindingIds = this.sourceToBindingIds.get(normalized) ?? new Set<string>();
			bindingIds.add(id);
			this.sourceToBindingIds.set(normalized, bindingIds);
		}

		this.bindingToSources.set(id, existing);
	}

	/**
	 * Removes specific source paths from one cached result.
	 */
	remove(binding: BuildInputBinding, sourcePaths: readonly string[]): void {
		const id = bindingId(binding);
		const existing = this.bindingToSources.get(id);
		if (!existing) {
			return;
		}

		for (const sourcePath of sourcePaths) {
			const normalized = normalizeSourcePath(sourcePath);
			existing.delete(normalized);
			this.removeBindingFromSource(normalized, id);
		}

		if (existing.size === 0) {
			this.bindingToSources.delete(id);
			this.bindings.delete(id);
		}
	}

	/**
	 * Drops every source path for one cached result.
	 */
	unregister(binding: BuildInputBinding): void {
		const id = bindingId(binding);
		const sources = this.bindingToSources.get(id);
		if (!sources) {
			return;
		}

		for (const source of sources) {
			this.removeBindingFromSource(source, id);
		}

		this.bindingToSources.delete(id);
		this.bindings.delete(id);
	}

	/**
	 * Returns every cached result that recorded `filePath`.
	 */
	resolve(filePath: string): BuildInputBinding[] {
		const bindingIds = this.sourceToBindingIds.get(normalizeSourcePath(filePath));
		if (!bindingIds) {
			return [];
		}

		const resolved: BuildInputBinding[] = [];
		for (const id of bindingIds) {
			const binding = this.bindings.get(id);
			if (binding) {
				resolved.push(binding);
			}
		}
		return resolved;
	}

	/**
	 * Returns result keys for one consumer that recorded `filePath`.
	 */
	resolveKeys(consumer: BuildInputConsumer, filePath: string): string[] {
		return this.resolve(filePath)
			.filter((binding) => binding.consumer === consumer)
			.map((binding) => binding.key);
	}

	/** Returns source paths bound to one cached result. */
	sourcePaths(binding: BuildInputBinding): string[] {
		return [...(this.bindingToSources.get(bindingId(binding)) ?? [])];
	}

	/**
	 * Returns whether any cached result recorded `filePath`.
	 */
	hasSourcePath(filePath: string): boolean {
		return this.sourceToBindingIds.has(normalizeSourcePath(filePath));
	}

	/** Returns whether `filePath` itself was recorded as a read, by a cached result or by `recordWatchPath`. */
	hasWatchPath(filePath: string): boolean {
		return this.watchPaths.has(normalizeSourcePath(filePath));
	}

	/**
	 * Paths the watcher should subscribe to, including processor watch roots.
	 */
	recordedWatchPaths(): string[] {
		return [...this.watchPaths.keys()];
	}

	/**
	 * Notifies `listener` of every path already recorded, then of each new path.
	 *
	 * @remarks
	 * Inputs may be recorded before the Project Watcher subscribes.
	 * Replaying the current set makes those files watched too.
	 */
	subscribeToWatchPaths(listener: WatchPathListener): () => void {
		this.watchListeners.add(listener);
		for (const filePath of this.watchPaths.keys()) {
			listener(filePath);
		}
		return () => {
			this.watchListeners.delete(listener);
		};
	}

	/**
	 * Drops every binding for one consumer. Watch paths stay recorded.
	 */
	clearConsumer(consumer: BuildInputConsumer): void {
		for (const binding of [...this.bindings.values()]) {
			if (binding.consumer === consumer) {
				this.unregister(binding);
			}
		}
	}

	clear(): void {
		this.sourceToBindingIds.clear();
		this.bindingToSources.clear();
		this.bindings.clear();
	}

	private removeBindingFromSource(source: string, id: string): void {
		const bindingIds = this.sourceToBindingIds.get(source);
		if (!bindingIds) {
			return;
		}

		bindingIds.delete(id);
		if (bindingIds.size === 0) {
			this.sourceToBindingIds.delete(source);
		}
	}
}

/**
 * Seeds Processor watch directories into the recorded watch set.
 *
 * @remarks
 * Those directories are declared reads (content collections, scanned CSS). They
 * are not bound to a Page until a build records the files inside them.
 */
export function seedProcessorWatchPaths(appConfig: EcoPagesAppConfig, index: BuildInputDependencyIndex): void {
	for (const processor of appConfig.processors?.values() ?? []) {
		const watchConfig = processor.getWatchConfig?.();
		for (const watchPath of watchConfig?.paths ?? []) {
			index.recordWatchPath(watchPath);
		}
	}
}
