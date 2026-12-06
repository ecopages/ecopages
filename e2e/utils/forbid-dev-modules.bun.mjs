/**
 * Preload for `bun --preload`: the Bun variant of `forbid-dev-modules.mjs`, an `onLoad` guard for the same reason as
 * `forbid-build-packages.bun.mjs`.
 */
import { forbiddenDevModulePath } from './forbidden-at-start.mjs';

Bun.plugin({
	name: 'forbid-dev-modules',
	setup(build) {
		build.onLoad({ filter: forbiddenDevModulePath }, (args) => {
			throw new Error(`A production start loaded the build or dev module ${args.path}.`);
		});
	},
});
