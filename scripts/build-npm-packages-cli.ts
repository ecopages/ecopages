import { main } from './build-npm-packages.ts';

/**
 * Runs `main` from `build-npm-packages.ts` with the process arguments.
 *
 * @remarks
 * This file has no `import.meta.main` guard: that is undefined under some loaders, which would turn a failed build into a
 * silent success that the next publish step would then act on.
 */
try {
	await main();
} catch (error) {
	console.error(error instanceof Error ? error.message : error);
	process.exitCode = 1;
}
