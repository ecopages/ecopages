import { expect, type Locator } from '@playwright/test';

/** Longest wait for the element, a recovery reload of the page included. */
const LIT_HYDRATION_TIMEOUT_MS = 15_000;

/**
 * Waits until the Lit element `host` is defined and has rendered in the browser, which attaches its listeners.
 *
 * @remarks
 * The server sends the element's shadow root, so its content is visible, and takes a click that does nothing, before
 * its script runs. A dev server that refuses the script with `409` reloads the page to recover, and a click before
 * that reload is lost. The reload can also end the check while it runs, which `toPass()` retries and `expect.poll()`
 * does not.
 */
export async function waitForLitHydration(host: Locator): Promise<void> {
	await expect(async () => {
		const hydrated = await host.evaluate(
			(element) =>
				customElements.get(element.localName) !== undefined &&
				(element as HTMLElement & { hasUpdated?: boolean }).hasUpdated === true,
		);
		expect(hydrated, 'the Lit element rendered in the browser').toBe(true);
	}).toPass({ timeout: LIT_HYDRATION_TIMEOUT_MS });
}
