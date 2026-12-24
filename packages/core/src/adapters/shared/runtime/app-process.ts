import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { appLogger } from '../../../global/app-logger.ts';
import { SERVER_BUNDLE_FILENAME } from '../../../utils/resolve-entry-file.ts';

/**
 * Whether the process runs the `app.mjs` of the graph in `serverDir` as its main module, under `ecopages` or alone.
 *
 * @remarks
 * Only then does the process belong to the app: a program that imports `app.mjs` keeps its own lifetime.
 * The name is compared first, so a start reads no file outside its bundle.
 */
export function runsAsMainModule(serverDir: string): boolean {
	const main = process.argv[1];
	const entry = path.join(serverDir, SERVER_BUNDLE_FILENAME);
	return (
		main !== undefined &&
		path.basename(path.fromNative(main)) === SERVER_BUNDLE_FILENAME &&
		fileSystem.exists(main) &&
		fileSystem.exists(entry) &&
		fileSystem.realpath(main) === fileSystem.realpath(entry)
	);
}

/** How long a finished build waits for its process to end before it says what keeps it open. */
const BUILD_EXIT_GRACE_MS = 5_000;

/**
 * Warns when the process of a finished build has not ended a while later, with the kinds of work that hold it open.
 *
 * @remarks
 * Bun does not name the open resources, so the message says that there. The timer does not hold the process open itself. The build never ends the process: that would hide the work, and
 * cut off what a module may still be writing.
 */
export function warnWhenBuildStaysOpen(): void {
	setTimeout(() => {
		const counts = new Map<string, number>();
		for (const kind of process.getActiveResourcesInfo()) {
			if (kind !== 'TTYWrap' && kind !== 'PipeWrap') counts.set(kind, (counts.get(kind) ?? 0) + 1);
		}
		const kinds = [...counts].map(([kind, count]) => `${count} ${kind}`).join(', ');
		const held = kinds ? `${kinds} is open` : 'it does not say what is open';
		appLogger.warn(
			`The build is finished, but its process still runs: ${held}. Work that app.ts does after app.start() ends by itself. A timer, a queue or a connection that app.ts or a module it imports opens does not: ecopages build runs them too. Open it in the callback of app.start(), which runs only when the server listens.`,
		);
	}, BUILD_EXIT_GRACE_MS).unref();
}
