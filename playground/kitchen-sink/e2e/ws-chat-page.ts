import type { Page } from 'playwright-core';

const CONNECT_TIMEOUT = 30_000;

export async function waitForChatConnected(page: Page) {
	await page.waitForFunction(
		() => document.querySelector('[data-chat-status]')?.textContent?.trim().toLowerCase() === 'connected',
		null,
		{ timeout: CONNECT_TIMEOUT },
	);
	await page.waitForFunction(
		() => {
			const sendButton = document.querySelector<HTMLButtonElement>('[data-chat-send]');
			return sendButton !== null && !sendButton.disabled;
		},
		null,
		{ timeout: CONNECT_TIMEOUT },
	);
}

export async function sendChatMessage(page: Page, text: string) {
	const input = page.locator('[data-chat-input]');
	await input.fill(text);
	await page.locator('[data-chat-form]').evaluate((form: HTMLFormElement) => {
		form.requestSubmit();
	});
}
