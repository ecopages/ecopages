import { BROWSER_BUILD_META } from '../../client/navigation-attributes.ts';
import { isExecutableScriptType } from '../../client/navigation-scripts/classification.ts';

/** The query parameter the HMR client sends its document's browser build identity in. */
export const BROWSER_BUILD_PARAM = 'browserBuild';

export function readBrowserBuild(doc: Document): string | null {
	return doc.querySelector(`meta[name="${BROWSER_BUILD_META}"]`)?.getAttribute('content') ?? null;
}

/**
 * Whether `next` can be swapped into `current` as far as the browser build goes.
 *
 * @remarks
 * Swapping to another build could load a second instance of a Browser Runtime. A production build names itself
 * only in a document that runs scripts, so one with neither identity nor scripts has nothing to load twice. Two
 * documents without an identity, such as documents from an older Ecopages build, are treated as the same build.
 */
export function isSameBrowserBuild(next: Document, current: Document = document): boolean {
	const nextBuild = readBrowserBuild(next);
	if (nextBuild === null && !runsScripts(next)) return true;
	return readBrowserBuild(current) === nextBuild;
}

function runsScripts(doc: Document): boolean {
	return Array.from(doc.querySelectorAll('script')).some((script) =>
		isExecutableScriptType(script.getAttribute('type')),
	);
}
