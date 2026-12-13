import { onTestFinished } from 'vitest';
import { PAGE_FORMAT_ENV, type PageFormat } from './page-format.ts';

/**
 * Runs the current browser test in `pageFormat`, as a browser build that defines it would.
 *
 * @remarks
 * Vite's dev server sets the browser project's `process.env` defines on a global object instead of inlining them, so
 * the key core's `toPagePath()` reads is set there and restored when the test finishes. `vi.stubEnv` changes
 * `import.meta.env` only in the browser.
 */
export function stubPageFormat(pageFormat: PageFormat): void {
	const previous = process.env[PAGE_FORMAT_ENV];
	process.env[PAGE_FORMAT_ENV] = pageFormat;
	onTestFinished(() => {
		process.env[PAGE_FORMAT_ENV] = previous;
	});
}
