import { onTestFinished } from 'vitest';
import { BASE_PATH_ENV } from './base-path.ts';

/**
 * Runs the current browser test under `basePath`, as a browser build that defines it would.
 *
 * @remarks
 * Vite's dev server sets the browser project's `process.env` defines on a global object instead of inlining them, so
 * the key is set there and restored when the test finishes. `vi.stubEnv` changes `import.meta.env` only in the
 * browser.
 */
export function stubBasePath(basePath: string): void {
	const previous = process.env[BASE_PATH_ENV];
	process.env[BASE_PATH_ENV] = basePath;
	onTestFinished(() => {
		process.env[BASE_PATH_ENV] = previous;
	});
}
