/**
 * Preload for `bun --preload`: the Bun variant of `forbid-build-packages.mjs`, which throws when the process loads a
 * file of a package a production start must not load.
 *
 * @remarks
 * Bun calls a runtime plugin's `onResolve` for relative specifiers only, never for a bare package specifier, so the
 * guard is an `onLoad` whose filter is `forbiddenPackagePath`: every module of a forbidden package passes through it,
 * whatever imported it. A workspace link loads from its real path under `packages/`, so a forbidden workspace package
 * is not caught here; the Node variant catches it by specifier.
 */
import { forbiddenPackagePath } from './forbidden-at-start.mjs';

Bun.plugin({
	name: 'forbid-build-packages',
	setup(build) {
		build.onLoad({ filter: forbiddenPackagePath }, (args) => {
			throw new Error(
				`A production start loaded the build-only package "${forbiddenPackagePath.exec(args.path)?.[1]}" (${args.path}).`,
			);
		});
	},
});
