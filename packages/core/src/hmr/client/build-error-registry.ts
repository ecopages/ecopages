import { clearBuildError } from './build-error-overlay.ts';

/** What a {@link BuildErrorListener} receives each time the active build errors change. */
export type BuildErrorSnapshot = {
	/** The distinct messages that are active now, oldest first. Empty once the errors cleared. */
	readonly messages: readonly string[];
	/**
	 * Takes the messages: core shows no fallback overlay for them and removes the one it shows.
	 *
	 * @remarks
	 * Call it synchronously from the listener. A listener that does not call it leaves the messages to core's
	 * overlay, so the first listener to claim wins and the others still see every change.
	 */
	claim(): void;
};

export type BuildErrorListener = (snapshot: BuildErrorSnapshot) => void;

const messages = new Set<string>();
const listeners = new Set<BuildErrorListener>();

function notify(targets: Iterable<BuildErrorListener>): boolean {
	let claimed = false;
	const snapshot: BuildErrorSnapshot = {
		messages: [...messages],
		claim: () => {
			claimed = true;
		},
	};
	for (const listener of [...targets]) {
		listener(snapshot);
	}
	return claimed;
}

/**
 * Calls `listener` whenever the build errors of the HMR runtime change, so a Dev Toolbar can present them.
 *
 * @remarks
 * A listener subscribing while errors are active receives them at once, so a Dev Toolbar that mounts after an
 * error does not miss it. When the errors clear, the listener receives an empty `messages` list. Returns the
 * function that unsubscribes. Errors stay active, without a listener, until the next HMR message that is not
 * an error.
 */
export function subscribeToBuildErrors(listener: BuildErrorListener): () => void {
	listeners.add(listener);
	if (messages.size > 0 && notify([listener])) {
		clearBuildError();
	}
	return () => {
		listeners.delete(listener);
	};
}

/**
 * Records `message` as active and tells the listeners.
 *
 * @returns Whether a listener claimed the messages; when none did, the caller shows the fallback overlay.
 */
export function recordBuildError(message: string): boolean {
	messages.add(message);
	const claimed = notify(listeners);
	if (claimed) {
		clearBuildError();
	}
	return claimed;
}

/** Forgets every active message and tells the listeners with an empty list. */
export function clearRecordedBuildErrors(): void {
	messages.clear();
	notify(listeners);
}
