import { expect, type Locator, type Page } from '@playwright/test';

/** Longest wait for React, a recovery reload of the page included. */
const REACT_HYDRATION_TIMEOUT_MS = 25_000;

/**
 * Waits until React owns `element`, which hydration marks with a `__reactFiber` key on the DOM node.
 *
 * @remarks
 * Server HTML renders before React runs, so a click on it does nothing and a text assertion cannot tell the two
 * apart. Call it before an interaction that needs the handler to be attached, and before an edit, since a module that
 * loads after the edit brings it without HMR. A page that reloads to recover ends the
 * check while it runs, which `toPass()` retries and `expect.poll()` does not.
 */
export async function waitForReactHydration(element: Locator): Promise<void> {
	await expect(async () => {
		const hydrated = await element.evaluate((node) =>
			Object.keys(node).some((key) => key.startsWith('__reactFiber')),
		);
		expect(hydrated, 'React hydrated the element').toBe(true);
	}).toPass({ timeout: REACT_HYDRATION_TIMEOUT_MS });
}

/**
 * Collects the uncaught errors React page hydration reports, and returns a function that waits until it handled one.
 *
 * @remarks
 * Page hydration reports the error, then puts the server HTML back on a microtask of the same task, so the server
 * HTML is back before the test sees the report. In production it releases the
 * page root; under `ecopages dev` it keeps the root for the update that brings a fix. The report, not the root,
 * therefore shows the error was handled in both. Call it before the page loads.
 */
export function watchUncaughtPageErrors(page: Page): () => Promise<void> {
	const reports: string[] = [];
	page.on('console', (message) => {
		if (message.text().includes('Uncaught error in the React Page')) reports.push(message.text());
	});
	return async () => {
		await expect.poll(() => reports.length).toBeGreaterThan(0);
	};
}
