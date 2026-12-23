import { expect } from '@playwright/test';
import type { Locator } from 'playwright-core';

type CounterExpectations = {
	kita?: string | false;
	lit?: string | false;
	react?: string | false;
};

async function waitForNextPaint(target: Locator) {
	try {
		await target.evaluate(
			() =>
				new Promise<void>((resolve) => {
					requestAnimationFrame(() => {
						requestAnimationFrame(() => resolve());
					});
				}),
		);
	} catch {
		return;
	}
}

async function clickCounter(button: Locator) {
	await expect(button).toBeVisible();
	await button.scrollIntoViewIfNeeded();
	await button.click();
}

/**
 * @remarks
 * React islands expose a hydration marker; other counters use their own readiness checks.
 */
async function waitForReactIslandHydration(button: Locator) {
	const island = button.locator('xpath=ancestor-or-self::*[@data-eco-island-integration="react"][1]');
	if ((await island.count()) === 0) return;

	await expect(island).toHaveAttribute('data-eco-hydrated', 'true');
}

/** Longest wait for a counter, a recovery reload of the page included. */
const COUNTER_READY_TIMEOUT_MS = 15_000;

/** @remarks `toPass()` starts over when the page reloads during the check, which ends an `expect.poll()`. */
async function waitForLitCounterReady(counter: Locator) {
	await expect(counter).toHaveCount(1);
	await expect(async () => {
		const ready = await counter.evaluate(async (element) => {
			const litElement = element as HTMLElement & {
				updateComplete?: Promise<unknown>;
				shadowRoot: ShadowRoot | null;
			};
			const LitCounter = customElements.get('lit-counter');

			if (!LitCounter || !(litElement instanceof LitCounter)) {
				return false;
			}

			await litElement.updateComplete;

			if (!litElement.shadowRoot?.querySelector('[data-lit-value]')) {
				await new Promise<void>((resolve) => {
					requestAnimationFrame(() => resolve());
				});
			}

			return Boolean(litElement.shadowRoot?.querySelector('[data-lit-value]'));
		});
		expect(ready, 'the counter rendered in the browser').toBe(true);
	}).toPass({ intervals: [100, 200, 350, 500], timeout: COUNTER_READY_TIMEOUT_MS });
}

async function readLitCounterValue(counter: Locator) {
	return counter.evaluate((element) => {
		const litElement = element as HTMLElement & { shadowRoot: ShadowRoot | null };
		return litElement.shadowRoot?.querySelector('[data-lit-value]')?.textContent?.trim() ?? '';
	});
}

async function incrementLitCounter(counter: Locator, expectedValue: string) {
	await waitForLitCounterReady(counter);
	await counter.locator('[data-lit-inc]').click();
	await expect.poll(() => readLitCounterValue(counter), { timeout: 5000 }).toBe(expectedValue);
}

async function waitForRadiantCounterReady(counter: Locator) {
	await expect(counter).toHaveCount(1);
	await expect(async () => {
		const ready = await counter.evaluate(async (element) => {
			const tagName = 'radiant-counter';
			if (!customElements.get(tagName)) {
				await customElements.whenDefined(tagName);
			}

			const RadiantCounter = customElements.get(tagName);
			if (!RadiantCounter || !(element instanceof RadiantCounter)) {
				return false;
			}

			const value = element.querySelector('[data-radiant-value]')?.textContent?.trim() ?? '';
			return value !== '';
		});
		expect(ready, 'the counter rendered in the browser').toBe(true);
	}).toPass({ intervals: [100, 200, 350, 500], timeout: COUNTER_READY_TIMEOUT_MS });
}

export async function incrementCounter(button: Locator, value: Locator, expectedValue: string) {
	await waitForReactIslandHydration(button);
	await clickCounter(button);
	await expect(value).toHaveText(expectedValue);
}

export async function assertCounterInteractivity(root: Locator, expectations: CounterExpectations = {}) {
	const kitaValue = root.locator('[data-kita-value]');
	const litCounter = root.locator('lit-counter[data-counter-kind="lit"]');
	const reactValue = root.locator('[data-react-value]');

	if (expectations.kita !== false) {
		const initialKita = expectations.kita ?? '0';
		await expect(kitaValue).toHaveText(initialKita);
		await incrementCounter(root.locator('[data-kita-inc]'), kitaValue, String(Number(initialKita) + 1));
	}

	if (expectations.lit !== false) {
		const initialLit = expectations.lit ?? '0';
		await waitForLitCounterReady(litCounter);
		await expect.poll(() => readLitCounterValue(litCounter), { timeout: 5000 }).toBe(initialLit);
		await incrementLitCounter(litCounter, String(Number(initialLit) + 1));
	}

	if (expectations.react !== false) {
		const initialReact = expectations.react ?? '0';
		await expect(reactValue).toHaveText(initialReact);
		await incrementCounter(root.locator('[data-react-inc]'), reactValue, String(Number(initialReact) + 1));
	}
}

export async function assertRadiantCounterInteractivity(counter: Locator, initialValue = '0') {
	const value = counter.locator('[data-radiant-value]');
	const increment = counter.locator('[data-radiant-inc]');

	await expect(counter).toBeVisible();
	await waitForRadiantCounterReady(counter);
	await expect(value).toHaveText(initialValue);
	await incrementCounter(increment, value, String(Number(initialValue) + 1));
}

export async function assertFourCountersVisible(root: Locator) {
	const kitaCounter = root.locator('[data-kita-counter]');
	const litCounter = root.locator('lit-counter[data-counter-kind="lit"]');
	const reactCounter = root.locator('[data-react-counter]');
	const radiantCounter = root.locator('radiant-counter[data-radiant-counter]');

	await expect(root).toBeVisible();
	await root.scrollIntoViewIfNeeded().catch(() => undefined);
	await waitForNextPaint(root);

	await expect(kitaCounter).toHaveCount(1);
	await waitForLitCounterReady(litCounter);
	await expect(reactCounter).toHaveCount(1);
	await expect(radiantCounter).toHaveCount(1);
	await waitForRadiantCounterReady(radiantCounter);

	await expect(kitaCounter).toBeVisible();
	await expect.poll(() => readLitCounterValue(litCounter), { timeout: 5000 }).not.toBe('');
	await expect(litCounter).toBeVisible();
	await expect(reactCounter).toBeVisible();
	await expect(radiantCounter).toBeVisible();
}

export async function assertAllCountersInteractivity(
	root: Locator,
	options?: CounterExpectations & { radiant?: string },
) {
	await assertFourCountersVisible(root);
	await assertCounterInteractivity(root, options);
	await assertRadiantCounterInteractivity(root.locator('radiant-counter').first(), options?.radiant ?? '0');
}
