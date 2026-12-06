/**
 * What a production start must not load, as patterns over a resolved module path or `file:` URL, shared by the Node
 * preloads (`forbid-*.mjs`) and their Bun variants (`forbid-*.bun.mjs`).
 */
import { readFileSync } from 'node:fs';

/** @param {string} glob */
function globToPattern(glob) {
	return glob.replace(/[.+?^${}()|[\]\\]/gu, '\\$&').replaceAll('*', '[^/]+');
}

/**
 * A file under a package of `packages/core/src/build/build-only-packages.json`, the list the serve-closure check reads. The first
 * group is the package name.
 */
export const forbiddenPackagePath = new RegExp(
	`/node_modules/(${JSON.parse(
		readFileSync(new URL('../../packages/core/src/build/build-only-packages.json', import.meta.url), 'utf8'),
	)
		.map(globToPattern)
		.join('|')})/`,
	'u',
);

/**
 * Core's static site generator and static builder, the dev session, the Project Watcher, the HMR manager, the dev
 * toolbar manifest, under the workspace's `packages/core` or a copied `@ecopages/core`, whose sources are `.js`, and
 * `@clack/prompts`.
 */
export const forbiddenDevModulePath =
	/\/(?:packages\/core|@ecopages\/core)\/src\/(?:static-site-generator\/|adapters\/shared\/hmr\/|(?:adapters\/shared\/runtime\/server-static-builder|adapters\/node\/dev-session|watchers\/project-watcher|dev-toolbar\/dev-toolbar-manifest)\.[jt]s$)|\/node_modules\/@clack\/prompts\//u;
