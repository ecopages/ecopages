import { expect, type Locator } from '@playwright/test';

/**
 * Waits until React owns `element`, which hydration marks with a `__reactFiber` key on the DOM node.
 *
 * @remarks
 * Server HTML renders before React runs, so a click on it does nothing and a text assertion cannot tell the two
 * apart. Call it before an interaction that needs the handler to be attached.
 */
export async function waitForReactHydration(element: Locator): Promise<void> {
	await expect
		.poll(() => element.evaluate((node) => Object.keys(node).some((key) => key.startsWith('__reactFiber'))))
		.toBe(true);
}
