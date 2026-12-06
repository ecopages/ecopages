import { BROWSER_BUILD_META } from '../../client/navigation-attributes.ts';

/** The query parameter the HMR client sends its document's browser build identity in. */
export const BROWSER_BUILD_PARAM = 'browserBuild';

export function readBrowserBuild(doc: Document): string | null {
	return doc.querySelector(`meta[name="${BROWSER_BUILD_META}"]`)?.getAttribute('content') ?? null;
}

/**
 * @remarks
 * Swapping to another build could load a second instance of a Browser Runtime. Two documents without an
 * identity, such as documents from an older Ecopages build, are treated as the same build.
 */
export function isSameBrowserBuild(next: Document, current: Document = document): boolean {
	return readBrowserBuild(current) === readBrowserBuild(next);
}
