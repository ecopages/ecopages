import { expect, type APIRequestContext, type Locator, type Page, type TestType } from '@playwright/test';
import { collectReports } from '../../../e2e/utils/client-reports.ts';
import { waitForReactHydration } from '../../../e2e/utils/react-hydration.ts';
import { assertRadiantCounterInteractivity } from './counters.ts';
import { getPageTestId, getPrimaryLinkTestId, getRouteLinkTestId } from '../src/data/primary-links';

export type StreamingTestOptions = {
	/**
	 * Whether the server sends the fallbacks before the content. `ecopages start` does; `ecopages dev` sends one
	 * finished document.
	 */
	streams: boolean;
};

export type StreamingDemo = {
	name: string;
	path: string;
	/** The parts a test releases, in order. Each has the `stream-<part>` test ids. */
	parts: readonly string[];
	/** The parts that fail and show `stream-<part>-error` in place of their content. */
	failingParts?: readonly string[];
	/** Fails when an interactive part of the loaded Page does not work. */
	interact(page: Page): Promise<void>;
};

async function expectReactCounterToWork(root: Locator): Promise<void> {
	const increment = root.locator('[data-react-inc]');
	await waitForReactHydration(increment);
	await increment.click();
	await expect(root.locator('[data-react-value]')).toHaveText('1');
}

export const streamingDemos: readonly StreamingDemo[] = [
	{
		name: 'Kita',
		path: '/streaming/kita/',
		parts: ['forecast', 'tides'],
		interact: async (page) => {
			const forecast = page.getByTestId('stream-forecast');
			await expect(forecast.locator('[data-kita-counter="ready"]')).toBeVisible();
			await forecast.locator('[data-kita-inc]').click();
			await expect(forecast.locator('[data-kita-value]')).toHaveText('1');
		},
	},
	{
		name: 'React',
		path: '/streaming/react/',
		parts: ['report'],
		interact: async (page) => {
			await expectReactCounterToWork(page.getByTestId('stream-shell'));
			await expectReactCounterToWork(page.getByTestId('stream-report'));
		},
	},
	{
		name: 'Ecopages JSX',
		path: '/streaming/ecopages-jsx/',
		parts: ['inventory', 'prices'],
		failingParts: ['prices'],
		interact: async (page) => {
			await assertRadiantCounterInteractivity(
				page.getByTestId('stream-inventory').locator('radiant-counter[data-radiant-counter]'),
			);
		},
	},
	{
		name: 'Solid',
		path: '/streaming/solid/',
		parts: ['timetable', 'seats'],
		failingParts: ['seats'],
		interact: async (page) => {
			await expect(page.locator('eco-solid-root:not([data-eco-hydrated])')).toHaveCount(0);
			for (const part of ['stream-shell', 'stream-timetable']) {
				await page.getByTestId(part).locator('[data-solid-inc]').click();
				await expect(page.getByTestId(part).locator('[data-solid-value]')).toHaveText('1');
			}
		},
	},
	{
		name: 'mixed',
		path: '/streaming/mixed/',
		parts: ['island'],
		interact: (page) => expectReactCounterToWork(page.getByTestId('stream-island')),
	},
];

const fallbackOf = (page: Page, part: string) => page.getByTestId(`stream-${part}-fallback`);

const contentOf = (page: Page, demo: StreamingDemo, part: string) =>
	page.getByTestId(demo.failingParts?.includes(part) ? `stream-${part}-error` : `stream-${part}`);

/** Releases each part of a held Page and expects its content where the fallback was. */
async function visitHeldPage(
	page: Page,
	request: APIRequestContext,
	demo: StreamingDemo,
	{ streams }: StreamingTestOptions,
): Promise<void> {
	const gate = crypto.randomUUID();
	const release = (part: string) => request.get(`/streaming/release?gate=${gate}&part=${part}`);
	const navigation = page.goto(`${demo.path}?gate=${gate}`, { waitUntil: 'commit' });

	if (streams) {
		await navigation;
		for (const part of demo.parts) {
			await expect(fallbackOf(page, part)).toBeVisible();
			await expect(contentOf(page, demo, part)).toHaveCount(0);
		}
	}

	for (const [index, part] of demo.parts.entries()) {
		await release(part);
		if (!streams) continue;
		await expect(contentOf(page, demo, part)).toBeVisible();
		await expect(fallbackOf(page, part)).toHaveCount(0);
		for (const held of demo.parts.slice(index + 1)) await expect(fallbackOf(page, held)).toBeVisible();
	}

	const response = (await navigation)!;
	expect(response.status()).toBe(200);
	if (!streams) expect(await response.text()).not.toMatch(/data-testid="stream-[\w-]+-fallback"/);

	for (const part of demo.parts) {
		await expect(contentOf(page, demo, part)).toBeVisible();
		await expect(fallbackOf(page, part)).toHaveCount(0);
	}
	await page.waitForLoadState('load');
}

/** The assertions that hold for the streaming demo pages in development and in a built app. */
export function defineStreamingTests(
	test: TestType<{ page: Page; request: APIRequestContext }, object>,
	options: StreamingTestOptions,
) {
	for (const demo of streamingDemos) {
		test(`shows the late content of the ${demo.name} demo, which then works`, async ({ page, request }) => {
			const reports = collectReports(page);

			await visitHeldPage(page, request, demo, options);
			await demo.interact(page);

			expect(reports).toEqual([]);
		});

		test(`follows a link to the ${demo.name} demo and back without a fallback`, async ({ page }) => {
			const reports = collectReports(page);
			await page.goto('/streaming/');
			await page.waitForLoadState('load');
			await page.evaluate(() => {
				const fallbacks = new Set<string>();
				Object.assign(window, { seenFallbacks: fallbacks });
				new MutationObserver(() => {
					for (const fallback of document.querySelectorAll('[data-testid$="-fallback"]')) {
						fallbacks.add(fallback.getAttribute('data-testid')!);
					}
				}).observe(document, { childList: true, subtree: true });
			});
			const followed = page.waitForRequest((request) => new URL(request.url()).pathname === demo.path);

			await page.getByTestId(getRouteLinkTestId(demo.path)).click();

			expect(await (await followed).allHeaders()).toHaveProperty('x-ecopages-finished-html', '1');
			for (const part of demo.parts) await expect(contentOf(page, demo, part)).toBeVisible();
			await demo.interact(page);

			await page.getByTestId(getPrimaryLinkTestId('/streaming/')).click();
			await expect(page.getByTestId(getPageTestId('/streaming'))).toBeVisible();

			expect(
				await page.evaluate(() => [...(window as unknown as { seenFallbacks: Set<string> }).seenFallbacks]),
			).toEqual([]);
			expect(reports).toEqual([]);
		});
	}
}
