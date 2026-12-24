import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';

/**
 * Cached result kinds that share one reverse index from recorded build inputs.
 *
 * @remarks
 * `app-stylesheet` is a stylesheet of the app that the development stylesheet service keeps built, with the
 * stylesheets outside `srcDir` it inlined.
 */
export type BuildInputConsumer =
	'page-browser-graph' | 'html-cache' | 'entrypoint' | 'server-route-module' | 'app-stylesheet';

/**
 * The consumers an edit to a stylesheet leaves correct without a restart.
 *
 * @remarks
 * The two caches are evicted on an edit. They also hold what a page got from elsewhere, so whoever produced that
 * records the read itself with {@link BuildInputDependencyIndex.recordWatchPath}.
 */
const IN_PLACE_STYLESHEET_CONSUMERS: ReadonlySet<BuildInputConsumer> = new Set([
	'app-stylesheet',
	'html-cache',
	'page-browser-graph',
]);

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
	private readonly watchPaths = new Set<string>();
	private readonly unboundReads = new Set<string>();
	private readonly watchListeners = new Set<(filePath: string) => void>();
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
	 * @remarks
	 * It names no reader, so an edit to the file in a linked package restarts the dev server (see
	 * {@link updatesInPlace}).
	 */
	recordWatchPath(filePath: string): void {
		const normalized = normalizeSourcePath(filePath);
		this.unboundReads.add(normalized);
		this.watch(normalized);
	}

	private watch(normalized: string): void {
		if (this.watchPaths.has(normalized)) {
			return;
		}

		this.watchPaths.add(normalized);
		for (const listener of this.watchListeners) {
			listener(normalized);
		}
	}

	/**
	 * Replaces the source paths for one cached result.
	 */
	register(binding: BuildInputBinding, sourcePaths: readonly string[]): void {
		this.unregister(binding);

		if (sourcePaths.length === 0) {
			return;
		}

		this.add(binding, sourcePaths);
	}

	/**
	 * Adds source paths for one cached result without dropping the previous set.
	 */
	add(binding: BuildInputBinding, sourcePaths: readonly string[]): void {
		if (sourcePaths.length === 0) {
			return;
		}

		const id = bindingId(binding);
		this.bindings.set(id, binding);
		const existing = this.bindingToSources.get(id) ?? new Set<string>();

		for (const sourcePath of sourcePaths) {
			const normalized = normalizeSourcePath(sourcePath);
			existing.add(normalized);
			this.watch(normalized);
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
	 * Returns whether every recorded reader of the stylesheet `filePath` shows an edit to it without a restart.
	 *
	 * @remarks
	 * A read that names no reader answers `false`, so a reader this index does not know restarts the server instead of
	 * showing old CSS.
	 */
	updatesInPlace(filePath: string): boolean {
		const readers = this.resolve(filePath).map(({ consumer }) => consumer);
		return (
			readers.includes('app-stylesheet') &&
			readers.every((consumer) => IN_PLACE_STYLESHEET_CONSUMERS.has(consumer)) &&
			!this.unboundReads.has(normalizeSourcePath(filePath))
		);
	}

	/**
	 * Paths the watcher should subscribe to, including processor watch roots.
	 */
	recordedWatchPaths(): string[] {
		return [...this.watchPaths];
	}

	/**
	 * Notifies `listener` of every path already recorded, then of each new path.
	 *
	 * @remarks
	 * Inputs may be recorded before the Project Watcher subscribes.
	 * Replaying the current set makes those files watched too.
	 */
	subscribeToWatchPaths(listener: (filePath: string) => void): () => void {
		this.watchListeners.add(listener);
		for (const filePath of this.watchPaths) {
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
