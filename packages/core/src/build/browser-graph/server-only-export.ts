const MESSAGE = 'is server-only, so the browser has no code for it.';
const MESSAGE_WITH_NAME = new RegExp(`\\[ecopages\\] '([^']+)' ${MESSAGE.replace('.', '\\.')}`, 'gu');

/** The text of {@link createServerOnlyExport} that code can be searched for. */
export const SERVER_ONLY_EXPORT_MARK = MESSAGE;

/**
 * The expression a browser module exports as `name` in place of code that needs a server-only import.
 *
 * @remarks
 * A module cannot tell whether browser code uses an export, and must keep its name for the modules that re-export it. So
 * the export throws where the browser calls it. It names no path and no import, since the browser can get it.
 */
export function createServerOnlyExport(name: string): string {
	return `function () { throw new Error(${JSON.stringify(`[ecopages] '${name}' ${MESSAGE}`)}); }`;
}

/** The names of the exports {@link createServerOnlyExport} made that are in `code`. */
export function findServerOnlyExports(code: string): string[] {
	return [...code.matchAll(MESSAGE_WITH_NAME)].map(([, name]) => name!);
}
