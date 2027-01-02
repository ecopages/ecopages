import fs from 'node:fs';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { pageRequest } from '../../base-test.ts';
import { BUILD_ERROR_OVERLAY_ID } from '../../../packages/core/src/hmr/client/build-error-overlay.ts';
import { expect, test } from '../../app-fixture';
import { watchForDocumentReload } from '../../utils/document-reload';
import { trackHmrBatches, waitForHmrConnected } from '../../utils/hmr';
import { gotoAndWait } from '../../utils/test-helpers';
import { waitForSentRequests } from '../../utils/sent-requests';

const PAGE_FILE = 'src/pages/index.tsx';
const HMR_TIMEOUT_MS = 15_000;
const CLICKER_FILE = 'src/components/clicker.tsx';
const LABELED_CLICKER_FILE = 'src/components/labeled-clicker.tsx';
const ECO_CLICKER_FILE = 'src/components/eco-clicker.tsx';
const LIT_WRAPPER_FILE = 'src/components/lit-wrapper.tsx';

/** Loads `url` and waits until the page can hear an edit and React owns it. */
async function openPage(page: Page, url: string): Promise<void> {
	const connected = waitForHmrConnected(page);
	await gotoAndWait(page, url);
	await connected;
	await page.locator('body[data-eco-hydrated]').waitFor({ state: 'attached', timeout: 10_000 });
}

test.describe('A React Page without a router and a foreign Lit Component, in development @hmr', () => {
	let pageFile = '';
	let original = '';
	let saveAndAwaitBatch: ReturnType<typeof trackHmrBatches>;

	test.beforeAll(({ app }) => {
		pageFile = path.join(app.dir, PAGE_FILE);
		original = fs.readFileSync(pageFile, 'utf-8');
	});

	test.beforeEach(({ page }) => {
		saveAndAwaitBatch = trackHmrBatches(page);
	});

	/**
	 * @remarks
	 * Waits for the open page to receive and apply the restore, so its update cannot reach the page of the next test.
	 */
	test.afterEach(async ({ page }) => {
		await saveAndAwaitBatch([[pageFile, original]]);
		await expect(page.getByRole('heading', { name: 'Direct HMR', exact: true })).toBeVisible({
			timeout: HMR_TIMEOUT_MS,
		});
		await expect(page.getByTestId('static-count')).toHaveText('1', { timeout: HMR_TIMEOUT_MS });
		await expect(page.locator('[data-testid="inline"] lit-counter')).toHaveAttribute('count', '1', {
			timeout: HMR_TIMEOUT_MS,
		});
	});

	test('shows the new props of the foreign Lit Component after an edit', async ({ page }) => {
		await openPage(page, '/');
		const expectNoReload = await watchForDocumentReload(page);

		fs.writeFileSync(pageFile, original.replace('count={1}', 'count={2}'), 'utf-8');

		const litCounter = page.locator('[data-testid="inline"] lit-counter');
		await expect(litCounter).toHaveAttribute('count', '2', { timeout: HMR_TIMEOUT_MS });
		expect(await litCounter.evaluate((element) => element.shadowRoot?.textContent?.trim())).toBe('2');
		await expectNoReload();
	});

	test('keeps the server render of the foreign Lit Component after an edit elsewhere on the Page', async ({
		page,
	}) => {
		await openPage(page, '/');
		const expectNoReload = await watchForDocumentReload(page);

		fs.writeFileSync(pageFile, original.replace('Direct HMR</h1>', 'Direct HMR [edited]</h1>'), 'utf-8');

		await expect(page.getByRole('heading', { name: 'Direct HMR [edited]' })).toBeVisible({
			timeout: HMR_TIMEOUT_MS,
		});
		const hasServerShadowRoot = await page
			.locator('[data-testid="inline"] lit-counter')
			.evaluate((element) => element.shadowRoot?.innerHTML.includes('<!--lit-part') ?? false);
		expect(hasServerShadowRoot).toBe(true);
		await expectNoReload();
	});

	test('shows the new props of the Page, in React and in the foreign Lit Component, after an edit', async ({
		page,
	}) => {
		await openPage(page, '/');
		const expectNoReload = await watchForDocumentReload(page);

		fs.writeFileSync(pageFile, original.replace('({ count: 1 })', '({ count: 5 })'), 'utf-8');

		await expect(page.getByTestId('static-count')).toHaveText('5', { timeout: HMR_TIMEOUT_MS });
		const litCounter = page.locator('[data-testid="static"] lit-counter');
		await expect(litCounter).toHaveAttribute('count', '5', { timeout: HMR_TIMEOUT_MS });
		expect(await litCounter.evaluate((element) => element.shadowRoot?.textContent?.trim())).toBe('5');
		await expect
			.poll(() =>
				page.locator('#__ECO_PAGE_DATA__').evaluate((element) => {
					const data: { props?: { count?: number } } = JSON.parse(element.textContent ?? '{}');
					return data.props?.count;
				}),
			)
			.toBe(5);
		await expectNoReload();
	});
});

test.describe('React Fast Refresh in a React Page without a router @hmr', () => {
	const sources = new Map<string, string>();
	let saveAndAwaitBatch: ReturnType<typeof trackHmrBatches>;

	test.beforeAll(({ app }) => {
		for (const file of [CLICKER_FILE, LABELED_CLICKER_FILE, ECO_CLICKER_FILE, LIT_WRAPPER_FILE, PAGE_FILE]) {
			sources.set(file, fs.readFileSync(path.join(app.dir, file), 'utf-8'));
		}
	});

	test.beforeEach(({ page }) => {
		saveAndAwaitBatch = trackHmrBatches(page);
	});

	/**
	 * @remarks
	 * Waits for the open page to receive and apply the restore of every file, so its update cannot reach the page of
	 * the next test, which would then reload during that test's own navigation.
	 */
	test.afterEach(async ({ app, page }) => {
		await saveAndAwaitBatch([...sources].map(([file, source]) => [path.join(app.dir, file), source] as const));
		await expect(page.getByTestId('clicker')).toHaveText(/^Clicks \d+$/u, { timeout: HMR_TIMEOUT_MS });
		await expect(page.getByTestId('labeled-clicker')).toHaveText(/^Presses \d+$/u, { timeout: HMR_TIMEOUT_MS });
		await expect(page.getByTestId('eco-clicker')).toHaveText(/^Hits \d+$/u, { timeout: HMR_TIMEOUT_MS });
		await expect(page.locator('[data-testid="wrapped"] lit-counter')).toHaveAttribute('count', '1', {
			timeout: HMR_TIMEOUT_MS,
		});
		await expect(page.getByRole('heading', { name: 'Direct HMR', exact: true })).toBeVisible({
			timeout: HMR_TIMEOUT_MS,
		});
		await expect(page.locator(`#${BUILD_ERROR_OVERLAY_ID}`)).toHaveCount(0, { timeout: HMR_TIMEOUT_MS });
	});

	function edit(app: { dir: string }, file: string, change: (source: string) => string): void {
		fs.writeFileSync(path.join(app.dir, file), change(sources.get(file)!), 'utf-8');
	}

	/** Opens `url`, clicks the button twice, and returns it with the check that the document stayed since. */
	async function openWithClicks(
		page: Page,
		testId: string,
		label: string,
		url = '/',
	): Promise<{ button: Locator; expectNoReload: () => Promise<void> }> {
		await openPage(page, url);
		const button = page.getByTestId(testId);
		await button.click();
		await button.click();
		await expect(button).toHaveText(`${label} 2`);
		return { button, expectNoReload: await watchForDocumentReload(page) };
	}

	test('applies an edit to a component in place and keeps its state', async ({ page, app }) => {
		const { button, expectNoReload } = await openWithClicks(page, 'clicker', 'Clicks');

		edit(app, CLICKER_FILE, (source) => source.replace("'Clicks'", "'Taps'"));

		await expect(button).toHaveText('Taps 2', { timeout: HMR_TIMEOUT_MS });
		await expectNoReload();
	});

	test('keeps applying edits in place after a Page that shares the component was only prefetched', async ({
		page,
		app,
	}) => {
		const { button, expectNoReload } = await openWithClicks(page, 'clicker', 'Clicks');
		expect((await pageRequest(page).get('/prefetched')).ok()).toBe(true);

		edit(app, CLICKER_FILE, (source) => source.replace("'Clicks'", "'Taps'"));

		await expect(button).toHaveText('Taps 2', { timeout: HMR_TIMEOUT_MS });
		await expectNoReload();
	});

	test('applies the last of two saves within one debounce window in place, and keeps the state', async ({
		page,
		app,
	}) => {
		const { button, expectNoReload } = await openWithClicks(page, 'clicker', 'Clicks');

		edit(app, CLICKER_FILE, (source) => source.replace("'Clicks'", "'Taps'"));
		edit(app, CLICKER_FILE, (source) => source.replace("'Clicks'", "'Knocks'"));

		await expect(button).toHaveText('Knocks 2', { timeout: HMR_TIMEOUT_MS });
		await expect(page.locator(`#${BUILD_ERROR_OVERLAY_ID}`)).toHaveCount(0);
		await expectNoReload();
	});

	/** @remarks The server refuses a version the module no longer has, which a slow browser asks for after the second save. */
	test('keeps the state when a second save comes before the browser asked for the first', async ({ page, app }) => {
		const save = trackHmrBatches(page);
		const file = path.join(app.dir, CLICKER_FILE);
		const source = sources.get(CLICKER_FILE)!;
		const { button, expectNoReload } = await openWithClicks(page, 'clicker', 'Clicks');
		const saved = Promise.withResolvers<void>();
		await page.route(
			'**/clicker.tsx*',
			async (route) => {
				await saved.promise;
				await route.continue();
			},
			{ times: 1 },
		);

		const asked = page.waitForRequest('**/clicker.tsx*');
		await save([[file, source.replace("'Clicks'", "'Taps'")]]);
		await asked;
		await save([[file, source.replace("'Clicks'", "'Knocks'")]]);
		const refused = page.waitForResponse((response) => response.status() === 409);
		const currentNamed = page.waitForResponse((response) => response.url().includes('/@build?url='));
		saved.resolve();
		await refused;
		await (await currentNamed).finished();
		await waitForSentRequests(page);

		await expect(button).toHaveText('Knocks 2', { timeout: HMR_TIMEOUT_MS });
		await expectNoReload();
	});

	async function expectRecoveryFromRenderError(app: { dir: string }, button: Locator): Promise<void> {
		edit(app, CLICKER_FILE, (source) =>
			source.replace(
				'const [clicks, setClicks] = useState(0);',
				"const [clicks, setClicks] = useState(0);\n\tif (clicks >= 0) throw new Error('render failed');",
			),
		);
		await expect(button).toHaveText('Clicks 0', { timeout: HMR_TIMEOUT_MS });
		edit(app, CLICKER_FILE, (source) => source.replace("'Clicks'", "'Taps'"));

		await expect(button).toHaveText('Taps 0', { timeout: HMR_TIMEOUT_MS });
		await button.click();
		await expect(button).toHaveText('Taps 1');
	}

	test('applies the fix of a component that threw while rendering, with no reload', async ({ page, app }) => {
		const { button, expectNoReload } = await openWithClicks(page, 'clicker', 'Clicks');

		await expectRecoveryFromRenderError(app, button);
		await expectNoReload();
	});

	test('applies the fix of a component that threw while rendering when another React root is mounted', async ({
		page,
		app,
	}) => {
		const { button, expectNoReload } = await openWithClicks(page, 'clicker', 'Clicks', '/second-root');
		await expect(page.getByTestId('second-root')).toHaveCount(1);

		await expectRecoveryFromRenderError(app, button);
		await expectNoReload();
		await expect(page.getByTestId('second-root')).toHaveCount(1);
		await openPage(page, '/');
	});

	test('keeps a style a CSS-in-JS library inserted when a component refreshes', async ({ page, app }) => {
		const { button, expectNoReload } = await openWithClicks(page, 'clicker', 'Clicks');
		await page.evaluate(() => {
			const style = document.createElement('style');
			style.setAttribute('data-emotion', 'css');
			style.textContent = '.css-runtime { color: red; }';
			document.head.append(style);
		});

		edit(app, CLICKER_FILE, (source) => source.replace("'Clicks'", "'Taps'"));

		await expect(button).toHaveText('Taps 2', { timeout: HMR_TIMEOUT_MS });
		await expect(page.locator('#__ecopages_build_error__')).toHaveCount(0);
		await expect.poll(() => page.locator('style[data-emotion]').count()).toBe(1);
		await expectNoReload();
	});

	test('applies a stylesheet a component starts importing before the component renders with it', async ({
		page,
		app,
	}) => {
		const { button, expectNoReload } = await openWithClicks(page, 'clicker', 'Clicks');
		await page.route(/clicker-frame[^/]*\.css/u, async (route) => {
			await new Promise((resolve) => setTimeout(resolve, 1_000));
			await route.continue();
		});
		await page.evaluate(() => {
			const observer = new MutationObserver(() => {
				const clicker = document.querySelector<HTMLElement>('[data-testid="clicker"]');
				if (!clicker?.textContent?.startsWith('Taps')) return;
				(window as Window & { __borderAtRender__?: string }).__borderAtRender__ =
					getComputedStyle(clicker).borderBottomWidth;
				observer.disconnect();
			});
			observer.observe(document.body, { subtree: true, childList: true, characterData: true });
		});

		edit(app, CLICKER_FILE, (source) =>
			source
				.replace(
					"import { useState } from 'react';",
					"import { useState } from 'react';\nimport './clicker-frame.css';",
				)
				.replace("'Clicks'", "'Taps'"),
		);

		await expect(button).toHaveText('Taps 2', { timeout: HMR_TIMEOUT_MS });
		expect(await page.evaluate(() => (window as Window & { __borderAtRender__?: string }).__borderAtRender__)).toBe(
			'5px',
		);
		await expectNoReload();
	});

	test('shows a Lit child of a refreshed component with its new props', async ({ page, app }) => {
		const { expectNoReload } = await openWithClicks(page, 'clicker', 'Clicks');
		const litCounter = page.locator('[data-testid="wrapped"] lit-counter');
		await expect(litCounter).toHaveAttribute('count', '1');

		edit(app, LIT_WRAPPER_FILE, (source) => source.replace('count={1}', 'count={2}'));

		await expect(litCounter).toHaveAttribute('count', '2', { timeout: HMR_TIMEOUT_MS });
		expect(await litCounter.evaluate((element) => element.shadowRoot?.textContent?.trim())).toBe('2');
		await expect(page.getByTestId('clicker')).toHaveText('Clicks 2');
		await expectNoReload();
	});

	test('does not reload a tab when a Page it does not show is edited', async ({ page, app }) => {
		await gotoAndWait(page, '/');
		await openPage(page, '/other');
		const expectNoReload = await watchForDocumentReload(page);

		edit(app, LABELED_CLICKER_FILE, (source) => source.replace("'Presses'", "'Pushes'"));
		await expect(page.getByTestId('labeled-clicker')).toHaveText('Pushes 0', { timeout: HMR_TIMEOUT_MS });
		edit(
			app,
			PAGE_FILE,
			(source) =>
				`${source.replace('Direct HMR</h1>', 'Direct HMR [edited]</h1>')}\nif (typeof window !== 'undefined') (window as Window & { __editedPageEvaluated__?: boolean }).__editedPageEvaluated__ = true;\n`,
		);

		await page.waitForFunction(
			() => (window as Window & { __editedPageEvaluated__?: boolean }).__editedPageEvaluated__ === true,
			null,
			{ timeout: HMR_TIMEOUT_MS },
		);
		await expectNoReload();
		await openPage(page, '/');
	});

	test('remounts a component whose hooks changed', async ({ page, app }) => {
		const { button, expectNoReload } = await openWithClicks(page, 'clicker', 'Clicks');

		edit(app, CLICKER_FILE, (source) =>
			source
				.replace("'Clicks'", "'Taps'")
				.replace(
					'const [clicks, setClicks] = useState(0);',
					"const [clicks, setClicks] = useState(0);\n\tconst [suffix] = useState('');",
				)
				.replace('{LABEL} {clicks}', '{LABEL} {clicks}{suffix}'),
		);

		await expect(button).toHaveText('Taps 0', { timeout: HMR_TIMEOUT_MS });
		await expectNoReload();
	});

	test('applies an edit to an eco.component in place and keeps its state', async ({ page, app }) => {
		const { button, expectNoReload } = await openWithClicks(page, 'eco-clicker', 'Hits');

		edit(app, ECO_CLICKER_FILE, (source) => source.replace('Hits {hits}', 'Strikes {hits}'));

		await expect(button).toHaveText('Strikes 2', { timeout: HMR_TIMEOUT_MS });
		await expectNoReload();
	});

	test('remounts an eco.component whose hooks changed', async ({ page, app }) => {
		const { button, expectNoReload } = await openWithClicks(page, 'eco-clicker', 'Hits');

		edit(app, ECO_CLICKER_FILE, (source) =>
			source
				.replace(
					'const [hits, setHits] = useState(0);',
					"const [hits, setHits] = useState(0);\n\t\tconst [suffix] = useState('');",
				)
				.replace('Hits {hits}', 'Strikes {hits}{suffix}'),
		);

		await expect(button).toHaveText('Strikes 0', { timeout: HMR_TIMEOUT_MS });
		await expectNoReload();
	});

	test('updates the Page, not the component alone, when the module also exports a non-component', async ({
		page,
		app,
	}) => {
		const { button, expectNoReload } = await openWithClicks(page, 'labeled-clicker', 'Presses');

		edit(app, LABELED_CLICKER_FILE, (source) => source.replace("'Presses'", "'Pushes'"));

		await expect(button).toHaveText('Pushes 0', { timeout: HMR_TIMEOUT_MS });
		await expectNoReload();
	});

	test('keeps the component and its state through a syntax error, then applies the fix', async ({ page, app }) => {
		const { button, expectNoReload } = await openWithClicks(page, 'clicker', 'Clicks');

		edit(app, CLICKER_FILE, (source) => source.replace('return (', 'return ((('));

		await expect(page.locator(`#${BUILD_ERROR_OVERLAY_ID}`)).toBeVisible({ timeout: HMR_TIMEOUT_MS });
		await expect(button).toHaveText('Clicks 2');

		edit(app, CLICKER_FILE, (source) => source.replace("'Clicks'", "'Taps'"));

		await expect(button).toHaveText('Taps 2', { timeout: HMR_TIMEOUT_MS });
		await expect(page.locator(`#${BUILD_ERROR_OVERLAY_ID}`)).toHaveCount(0);
		await expectNoReload();
	});
});

test('shows an edit of a module that a Component of the Page and a script of it read @hmr', async ({ app, page }) => {
	const file = path.join(app.dir, 'src/lib/shared-text.ts');
	const source = fs.readFileSync(file, 'utf-8');
	const save = trackHmrBatches(page);
	await openPage(page, '/shared-text/');
	await expect(page.locator('html')).toHaveAttribute('data-shared-text', 'Shared');

	try {
		await save([[file, source.replace('Shared', 'Edited')]]);
		await expect(page.getByTestId('shared-text')).toHaveText('Edited', { timeout: HMR_TIMEOUT_MS });
		await expect(page.locator('html')).toHaveAttribute('data-shared-text', 'Edited');
	} finally {
		await save([[file, source]]);
	}
});
