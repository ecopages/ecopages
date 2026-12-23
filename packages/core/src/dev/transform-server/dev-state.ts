import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';

/**
 * A file's real path, or for a file that does not exist the real path of its nearest existing directory joined with
 * the rest, so a compile input and the path a watcher reports for it compare equal through a symlinked directory
 * such as a temporary root, also for a file created later.
 */
export function canonicalPath(filePath: string): string {
	const resolved = path.resolve(filePath);
	try {
		return fileSystem.realpath(resolved);
	} catch {
		const parent = path.dirname(resolved);
		return parent === resolved ? resolved : path.join(canonicalPath(parent), path.basename(resolved));
	}
}

/**
 * The {@link canonicalPath} of `filePath` once it is deleted, which is what a deletion is reported under. It differs
 * from the present one for a symlink, which then no longer leads to its target.
 */
export function canonicalPathOnceDeleted(filePath: string): string {
	const resolved = path.resolve(filePath);
	return path.join(canonicalPath(path.dirname(resolved)), path.basename(resolved));
}

/**
 * The input a compile records for a plugin that provided one of its modules.
 *
 * @remarks
 * Such a module reads the plugin's data, not only a file the compile records: `ecopages:images` exports a snapshot
 * of the image map, and a content collection resolves to a file the content Processor generates outside the watched
 * folders. The `\0` prefix keeps the key apart from every canonical file path.
 */
export function pluginInput(plugin: string): string {
	return `\0plugin:${plugin}`;
}

/**
 * The one generation of the dev server's browser state: it moves on every file change, Integration setup, install
 * change and full invalidation.
 *
 * @remarks
 * Work records the generation it started in and the inputs it read. It commits only if none of them changed since,
 * and no reset happened, so a compile or build that started before an edit, an install or a setup is discarded and
 * redone, however the events and the work interleave. An input is checked at completion against the generation it
 * last changed in, so one a compile read before the edit was reported is caught as well as one read after.
 */
export class DevState {
	private current = 0;
	private lastReset = 0;
	private readonly changedAt = new Map<string, number>();
	private unannouncedSince: number | undefined;
	/** The changes a request noticed and the watcher has not reported yet, with the generation before each. */
	private readonly noticed = new Map<string, number>();
	private readonly listeners = new Set<(input: string | undefined) => void>();

	get generation(): number {
		return this.current;
	}

	/** The generation of the last reset: a build that started before it belongs to an earlier state. */
	get resetGeneration(): number {
		return this.lastReset;
	}

	/**
	 * Calls `listener` after each change with the input that changed, or `undefined` after a reset.
	 *
	 * @remarks
	 * The module graph keeps what it derives from the state, such as a module's version, and drops it for exactly the
	 * modules the change reaches, so the cost of a change follows what it touches and not the size of the graph.
	 */
	onChange(listener: (input: string | undefined) => void): void {
		this.listeners.add(listener);
	}

	fileChanged(filePath: string): void {
		const input = canonicalPath(filePath);
		const before = this.noticed.get(input) ?? this.current;
		this.noticed.delete(input);
		this.unannouncedSince = Math.min(this.unannouncedSince ?? before, before);
		this.record(input);
	}

	/**
	 * Records a change of a file that a request saw before the watcher reported it.
	 *
	 * @remarks
	 * The pages are told about it with the watcher's report, so it stays unannounced until then, whatever batch is
	 * announced in between.
	 */
	fileNoticed(filePath: string): void {
		const input = canonicalPath(filePath);
		if (!this.noticed.has(input)) this.noticed.set(input, this.current);
		this.record(input);
	}

	/**
	 * The generation the connected pages were last told about: the one before the first change that no
	 * {@link announceChanges} followed, or the current one when nothing changed since.
	 *
	 * @remarks
	 * A module whose served code is newer than it is one a page may not run yet. A reset does not count, since it
	 * compiles the same sources again.
	 */
	get announcedGeneration(): number {
		return Math.min(this.unannouncedSince ?? this.current, ...this.noticed.values());
	}

	/** Records that the connected pages were told about every change reported so far. */
	announceChanges(): void {
		this.unannouncedSince = undefined;
	}

	private record(input: string): void {
		this.current += 1;
		this.changedAt.set(input, this.current);
		for (const listener of this.listeners) listener(input);
	}

	/**
	 * The generation in which something `inputs` names last changed, or of the last reset when nothing did.
	 *
	 * @remarks
	 * This is a module's version when `inputs` are the files its compile read: it is the same number until one of
	 * them changes, and a later number after, so a module URL that names it is one URL per state of the module.
	 */
	lastChange(inputs: readonly string[]): number {
		let latest = this.lastReset;
		for (const input of inputs) latest = Math.max(latest, this.changedAt.get(input) ?? 0);
		return latest;
	}

	/**
	 * Records that the data behind the modules a plugin provides changed, as a Processor's does when it handles a
	 * change, so work that read one of them is redone.
	 */
	pluginChanged(plugin: string): void {
		this.unannouncedSince ??= this.current;
		this.record(pluginInput(plugin));
	}

	/** Moves past every earlier piece of work, as an install change or an Integration setup does. */
	reset(): void {
		this.current += 1;
		this.lastReset = this.current;
		this.changedAt.clear();
		for (const listener of this.listeners) listener(undefined);
	}

	/**
	 * Whether work started in `startedAt` that read `inputs`, as canonical paths and {@link pluginInput} keys, is
	 * still current.
	 */
	isCurrent(startedAt: number, inputs: readonly string[]): boolean {
		return startedAt >= this.lastReset && inputs.every((input) => (this.changedAt.get(input) ?? 0) <= startedAt);
	}
}

/** How many times work an input change made stale is redone before it fails. */
export const FRESHNESS_ROUNDS = 5;

/** Yields to the event loop, so a retry never runs as an unbroken chain of microtasks. */
export function yieldToEventLoop(): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, 0));
}
