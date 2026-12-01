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

	get generation(): number {
		return this.current;
	}

	/** The generation of the last reset: a build that started before it belongs to an earlier state. */
	get resetGeneration(): number {
		return this.lastReset;
	}

	fileChanged(filePath: string): void {
		this.current += 1;
		this.changedAt.set(canonicalPath(filePath), this.current);
	}

	/** Moves past every earlier piece of work, as an install change or an Integration setup does. */
	reset(): void {
		this.current += 1;
		this.lastReset = this.current;
		this.changedAt.clear();
	}

	/** Whether work started in `startedAt` that read `inputs`, as canonical paths, is still current. */
	isCurrent(startedAt: number, inputs: readonly string[]): boolean {
		return startedAt >= this.lastReset && inputs.every((input) => (this.changedAt.get(input) ?? 0) <= startedAt);
	}
}

/** A file's hash, or `undefined` when it does not exist, also when it is deleted between the check and the read. */
export function hashIfExists(filePath: string): string | undefined {
	try {
		return fileSystem.exists(filePath) ? fileSystem.hash(filePath) : undefined;
	} catch (error) {
		if ((error as { code?: unknown }).code === 'ENOENT') return undefined;
		throw error;
	}
}

/** How many times work an input change made stale is redone before it fails. */
export const FRESHNESS_ROUNDS = 5;

/** Yields to the event loop, so a retry never runs as an unbroken chain of microtasks. */
export function yieldToEventLoop(): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, 0));
}
