import { expect, type ConsoleMessage, type Page } from '@playwright/test';

const runtimeErrorPatterns = [
	/is not defined/i,
	/Invalid hook call/i,
	/Cannot read properties of null \(reading 'useState'\)/i,
	/Cannot read properties of undefined/i,
	/Cannot set properties of null/i,
	/Missing props reference/i,
	/Failed to execute 'appendChild'/i,
	/Failed to resolve module specifier/i,
] as const;

/**
 * What a hydration mismatch leaves in the console, as an error or as a warning.
 *
 * @remarks
 * The React Integration reports a recoverable error with `console.warn`. A production build of React replaces each
 * message with `Minified React error #<code>`, whatever it is, so any minified error counts.
 */
const hydrationErrorPatterns = [/hydrat/i, /Minified React error #\d+/i] as const;

/**
 * Every error the Ecopages client code logs.
 *
 * @remarks
 * Most of them are caught and only logged, such as a failed navigation, a Page that could not start or a hot update
 * that failed, so no `pageerror` reports them.
 */
const ecopagesErrorPattern = /^\[(?:ecopages|EcoRouter)\]/;

const forbiddenHmrDiagnosticPatterns = [
	/HMR script registration failed/i,
	/Timed out registering entrypoint/i,
	/stale-output skips/i,
	/unhandled rejection/i,
	/missing runtime output/i,
] as const;

export function assertNoForbiddenHmrDiagnostics(messages: readonly string[]) {
	const combined = messages.join('\n');
	for (const pattern of forbiddenHmrDiagnosticPatterns) {
		expect(pattern.test(combined), `forbidden HMR diagnostic matched ${pattern}`).toBe(false);
	}
}

/**
 * Collects what the page reports from now on; `assertClean()` fails on any uncaught error, on a hydration error, on an
 * error the Ecopages client code logs and on the other console errors listed here.
 */
export function trackRuntimeErrors(page: Page) {
	const pageErrors: string[] = [];
	const consoleErrors: string[] = [];
	const consoleWarnings: string[] = [];
	const consoleMessages: string[] = [];

	page.on('pageerror', (error: Error) => {
		pageErrors.push(error.message);
	});

	page.on('console', (message: ConsoleMessage) => {
		const text = message.text();
		consoleMessages.push(text);
		if (message.type() === 'error') consoleErrors.push(text);
		if (message.type() === 'warning') consoleWarnings.push(text);
	});

	return {
		pageErrors,
		consoleErrors,
		consoleMessages,
		assertClean() {
			expect(pageErrors, 'uncaught page errors').toEqual([]);
			expect(
				[...consoleErrors, ...consoleWarnings].filter((text) =>
					hydrationErrorPatterns.some((pattern) => pattern.test(text)),
				),
				'hydration errors in the console',
			).toEqual([]);
			expect(
				consoleErrors.filter((text) => runtimeErrorPatterns.some((pattern) => pattern.test(text))),
				'runtime errors in the console',
			).toEqual([]);
			expect(
				consoleErrors.filter((text) => ecopagesErrorPattern.test(text)),
				'errors the Ecopages client code logged',
			).toEqual([]);
			assertNoForbiddenHmrDiagnostics(consoleMessages);
		},
	};
}
