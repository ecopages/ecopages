/**
 * Preload for `node --import`: throws when the process resolves a package a production start must not load.
 *
 * @remarks
 * The list is `packages/core/src/build/build-only-packages.json`, the one the serve-closure check reads. `registerHooks` runs
 * the resolve hook synchronously, so it sees `import`, `import()` and `require()` alike. The hook checks the bare
 * specifier and the resolved URL, whose last `node_modules` segment names the package behind a pnpm store path. A
 * workspace link resolves to its real path under `packages/`, so a forbidden workspace package is caught by its
 * specifier only.
 */
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';

const forbiddenPatterns = JSON.parse(
	readFileSync(new URL('../../packages/core/src/build/build-only-packages.json', import.meta.url), 'utf8'),
);

/** @param {string} name */
function isForbidden(name) {
	return forbiddenPatterns.some((pattern) => path.posix.matchesGlob(name, pattern));
}

/** @param {string} specifier */
function packageNameOf(specifier) {
	const segments = specifier.split('/');
	return specifier.startsWith('@') ? segments.slice(0, 2).join('/') : segments[0];
}

/** @param {string} url */
function packageNameOfUrl(url) {
	const marker = '/node_modules/';
	const index = url.lastIndexOf(marker);
	return index === -1 ? undefined : packageNameOf(url.slice(index + marker.length));
}

registerHooks({
	resolve(specifier, context, nextResolve) {
		const result = nextResolve(specifier, context);
		const bare = !/^[./#]/u.test(specifier) && !/^[a-z][a-z0-9+.-]*:/iu.test(specifier);
		const name = [bare ? packageNameOf(specifier) : undefined, packageNameOfUrl(result.url)].find(
			(candidate) => candidate && isForbidden(candidate),
		);
		if (name) {
			throw new Error(
				`A production start loaded the build-only package "${name}" (${specifier} from ${context.parentURL ?? 'the entry'}).`,
			);
		}
		return result;
	},
});
