import { builtinModules } from 'node:module';

/**
 * The npm packages Bun ships its own version of and lists in `builtinModules`, though Node has no such built-in.
 */
const PACKAGES_BUN_LISTS: ReadonlySet<string> = new Set(['undici', 'ws']);

/**
 * Every specifier `node:module` lists as a built-in, without the `node:` prefix, subpaths such as `fs/promises`
 * included.
 *
 * @remarks
 * `undici` and `ws` stay packages on Bun too, so a build decides the same on either runtime: a standalone build Bun
 * ran copies them for a start on Node, and a browser build bundles their browser entry.
 */
export const nodeBuiltinSpecifiers: ReadonlySet<string> = new Set(
	builtinModules.filter((specifier) => !PACKAGES_BUN_LISTS.has(specifier)),
);

/**
 * Whether `specifier` names a Node built-in, with or without the `node:` prefix.
 *
 * @remarks
 * The one owner of this question: the browser guard and the React client graph both ask it. A package named like a
 * subpath `builtinModules` does not list (`path-browserify`) is not a built-in.
 */
export function isNodeBuiltinSpecifier(specifier: string): boolean {
	return specifier.startsWith('node:') || nodeBuiltinSpecifiers.has(specifier);
}
