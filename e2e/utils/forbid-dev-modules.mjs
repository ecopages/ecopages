/**
 * Preload for `node --import`: throws when a production start loads core's static site generator or static builder,
 * the dev session, the Project Watcher, the HMR manager, the dev toolbar manifest, or `@clack/prompts`.
 *
 * @remarks
 * Narrower than `forbid-build-packages.mjs`: these modules reach a running app only through the app host the CLI
 * registers, which a start has none of, so the start passes it while Integration and config imports still load build
 * packages, and with them the watcher's ignore rules and the dev toolbar's config helpers. The kitchen sink's config
 * imports `@ecopages/dev-toolbar/config`, so the package stays allowed until start stops evaluating the config. The hook matches the
 * resolved URL, under the workspace's `packages/core` or a copied `@ecopages/core`, whose sources are `.js`.
 */
import { registerHooks } from 'node:module';

const forbiddenCoreModules =
	/\/(?:packages\/core|@ecopages\/core)\/src\/(?:static-site-generator\/|adapters\/shared\/hmr\/|(?:adapters\/shared\/runtime\/server-static-builder|adapters\/node\/dev-session|watchers\/project-watcher|dev-toolbar\/dev-toolbar-manifest)\.[jt]s$)/u;
const forbiddenPackages = /\/node_modules\/@clack\/prompts\//u;

registerHooks({
	resolve(specifier, context, nextResolve) {
		const result = nextResolve(specifier, context);
		if (forbiddenCoreModules.test(result.url) || forbiddenPackages.test(result.url)) {
			throw new Error(
				`A production start loaded the build or dev module ${result.url} (${specifier} from ${context.parentURL ?? 'the entry'}).`,
			);
		}
		return result;
	},
});
