import type { Page } from '@playwright/test';

/** @remarks Start waiting before navigation. The HMR client logs this message from the WebSocket open handler. */
export async function waitForHmrConnected(page: Page, timeout?: number): Promise<void> {
	await page.waitForEvent('console', {
		predicate: (message) => message.type() === 'log' && message.text() === '[ecopages] HMR Connected',
		timeout,
	});
}
