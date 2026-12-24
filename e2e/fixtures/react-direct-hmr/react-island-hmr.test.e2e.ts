import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../../app-fixture';
import { watchForDocumentReload } from '../../utils/document-reload';
import { holdModule, trackHmrBatches, waitForHmrConnected, waitForHmrUpdate } from '../../utils/hmr';
import { gotoAndWait, type LoadedRoute } from '../../utils/test-helpers';

const HMR_TIMEOUT_MS = 15_000;
const ISLAND_COUNTER_FILE = 'src/components/islands/island-counter.tsx';
const MIXED_COUNTER_FILE = 'src/components/islands/mixed-counter.tsx';
const LABELED_ISLAND_FILE = 'src/components/islands/labeled-island.tsx';
const PANEL_FILE = 'src/components/islands/panel.tsx';
const BADGE_FILE = 'src/components/islands/badge.tsx';

type MarkedWindow = Window & { __beforeEdit__?: boolean };

/** Opens `url` once its islands hydrated, and sets a property on its window that a reload would drop. */
async function openMarked(page: Page, url: string, route: LoadedRoute = 'page'): Promise<void> {
	await gotoAndWait(page, url, route);
	await markDocument(page);
}

async function waitForIslands(page: Page): Promise<void> {
	await page.waitForFunction(
		() =>
			[...document.querySelectorAll('[data-eco-island]')].every((host) => host.hasAttribute('data-eco-hydrated')),
		null,
		{ timeout: 10_000 },
	);
}

/** Sets a property on the window of the open document, once its islands hydrated, that a reload would drop. */
async function markDocument(page: Page): Promise<void> {
	await waitForIslands(page);
	await page.evaluate(() => {
		(window as MarkedWindow).__beforeEdit__ = true;
	});
}

function isSameDocument(page: Page): Promise<boolean> {
	return page.evaluate(() => (window as MarkedWindow).__beforeEdit__ === true);
}

test.describe('React islands @hmr', () => {
	const sources = new Map<string, string>();
	let showsRestoredSource: (() => Promise<void>) | undefined;
	let saveAndAwaitBatch: ReturnType<typeof trackHmrBatches>;

	test.beforeAll(({ app }) => {
		for (const file of [ISLAND_COUNTER_FILE, MIXED_COUNTER_FILE, LABELED_ISLAND_FILE, PANEL_FILE, BADGE_FILE]) {
			sources.set(file, fs.readFileSync(path.join(app.dir, file), 'utf-8'));
		}
	});

	test.beforeEach(({ page }) => {
		saveAndAwaitBatch = trackHmrBatches(page);
	});

	test.afterEach(async ({ app }) => {
		await saveAndAwaitBatch([...sources].map(([file, source]) => [path.join(app.dir, file), source] as const));
		await showsRestoredSource?.();
		showsRestoredSource = undefined;
	});

	/**
	 * Writes `change` of `file`, and the check that the page shows its original again once restored, so the update
	 * of the restore lands before the next test opens a page.
	 */
	function edit(
		app: { dir: string },
		file: string,
		change: (source: string) => string,
		showsOriginal: () => Promise<void>,
	): void {
		showsRestoredSource = showsOriginal;
		fs.writeFileSync(path.join(app.dir, file), change(sources.get(file)!), 'utf-8');
	}

	test('imports the module of an island at the one URL other modules import it at', async ({ page }) => {
		const urls = new Set<string>();
		page.on('request', (request) => {
			if (request.url().includes('/island-counter.tsx')) urls.add(request.url());
		});

		await gotoAndWait(page, '/kita/island');
		await waitForIslands(page);

		expect([...urls]).toEqual([expect.stringMatching(/[?&]v=\d+/u)]);
	});

	test('applies an edit to an island in place and keeps its state', async ({ page, app }) => {
		await gotoAndWait(page, '/kita/island');
		await waitForIslands(page);
		const counter = page.getByTestId('island-counter');
		await counter.click();
		await counter.click();
		await expect(counter).toHaveText('Count 2');
		const expectNoReload = await watchForDocumentReload(page);

		edit(
			app,
			ISLAND_COUNTER_FILE,
			(source) => source.replace('Count {count}', 'Tally {count}'),
			() => expect(page.getByTestId('island-counter')).toHaveText('Count 0', { timeout: HMR_TIMEOUT_MS }),
		);

		await expect(counter).toHaveText('Tally 2', { timeout: HMR_TIMEOUT_MS });
		await expectNoReload();
		await page.goto('/kita/island');
		await expect(page.getByTestId('island-counter')).toHaveText('Tally 0');
	});

	/** @remarks Once the server rendered a React Page that imports the component, its update is the fallback of the component's. */
	for (const { name, visited } of [
		{ name: 'an island', visited: undefined },
		{ name: 'an island whose component a visited React Page imports too', visited: '/island-reader' },
	]) {
		test(`shows an edit of ${name}, while the page still loads the module at its earlier version`, async ({
			page,
			app,
		}) => {
			if (visited) await gotoAndWait(page, visited);
			const connected = waitForHmrConnected(page);
			const hold = await holdModule(page, '**/island-counter.tsx*');
			const updated = waitForHmrUpdate(page);
			await gotoAndWait(page, '/kita/island');
			await Promise.all([hold.requested, connected]);
			await page.waitForFunction(() => document.readyState === 'complete');

			edit(
				app,
				ISLAND_COUNTER_FILE,
				(source) => source.replace('Count {count}', 'Tally {count}'),
				() => expect(page.getByTestId('island-counter')).toHaveText('Count 0', { timeout: HMR_TIMEOUT_MS }),
			);
			await updated;
			hold.release();

			await expect(page.getByTestId('island-counter')).toHaveText('Tally 0', { timeout: HMR_TIMEOUT_MS });
			await waitForIslands(page);
			await expect(page.getByTestId('island-counter')).toHaveText('Tally 0');
		});
	}

	test('reloads when an island component is declared under another name, which changes its component id', async ({
		page,
		app,
	}) => {
		await openMarked(page, '/kita/island');
		const counter = page.getByTestId('island-counter');
		await counter.click();
		await expect(counter).toHaveText('Count 1');

		edit(
			app,
			ISLAND_COUNTER_FILE,
			(source) =>
				`${source.replace('export const IslandCounter =', 'const Counter =')}\nexport { Counter as IslandCounter };\n`,
			async () => {
				await expect
					.poll(() => isSameDocument(page).catch(() => true), { timeout: HMR_TIMEOUT_MS })
					.toBe(false);
				await expect(page.getByTestId('island-counter')).toHaveText('Count 0');
			},
		);

		await expect.poll(() => isSameDocument(page).catch(() => true), { timeout: HMR_TIMEOUT_MS }).toBe(false);
		await expect(page.getByTestId('island-counter')).toHaveText('Count 0');
		await markDocument(page);
	});

	test('reloads a Kita Page that prints a constant of the island it renders, when the constant changes', async ({
		page,
		app,
	}) => {
		await openMarked(page, '/kita/label');

		edit(
			app,
			LABELED_ISLAND_FILE,
			(source) => source.replace("'Votes'", "'Ballots'"),
			() => expect(page.getByTestId('labeled-island')).toHaveText('Votes 0', { timeout: HMR_TIMEOUT_MS }),
		);

		await expect(page.getByTestId('kita-label')).toHaveText('Ballots', { timeout: HMR_TIMEOUT_MS });
		await expect(page.getByTestId('labeled-island')).toHaveText('Ballots 0');
		expect(await isSameDocument(page)).toBe(false);
	});

	test('reloads a Kita Page that prints a constant of an island it does not render, when the constant changes', async ({
		page,
		app,
	}) => {
		await openMarked(page, '/kita/label-only');

		edit(
			app,
			LABELED_ISLAND_FILE,
			(source) => source.replace("'Votes'", "'Ballots'"),
			() => expect(page.getByTestId('kita-label')).toHaveText('Votes', { timeout: HMR_TIMEOUT_MS }),
		);

		await expect(page.getByTestId('kita-label')).toHaveText('Ballots', { timeout: HMR_TIMEOUT_MS });
		expect(await isSameDocument(page)).toBe(false);
	});

	test('reloads a Kita Page that renders a React Component as static HTML, when the Component changes', async ({
		page,
		app,
	}) => {
		await openMarked(page, '/kita/static');

		edit(
			app,
			PANEL_FILE,
			(source) => source.replace('<h2>Panel</h2>', '<h2>Board</h2>'),
			() => expect(page.getByRole('heading', { name: 'Panel' })).toBeVisible({ timeout: HMR_TIMEOUT_MS }),
		);

		await expect(page.getByRole('heading', { name: 'Board' })).toBeVisible({ timeout: HMR_TIMEOUT_MS });
		await expect(page.getByTestId('kita-child')).toHaveText('kita child');
		expect(await isSameDocument(page)).toBe(false);
	});

	test('reloads a Kita Page that renders static React HTML beside an island, when the island changes', async ({
		page,
		app,
	}) => {
		await openMarked(page, '/kita/mixed');
		const counter = page.getByTestId('mixed-counter');
		await counter.click();
		await expect(counter).toHaveText('Mixed 1');

		edit(
			app,
			MIXED_COUNTER_FILE,
			(source) => source.replace('Mixed {count}', 'Blend {count}'),
			() => expect(page.getByTestId('mixed-counter')).toHaveText('Mixed 0', { timeout: HMR_TIMEOUT_MS }),
		);

		await expect(page.getByTestId('mixed-counter')).toHaveText('Blend 0', { timeout: HMR_TIMEOUT_MS });
		expect(await isSameDocument(page)).toBe(false);
	});

	test('reloads a Kita view a handler renders with React as static HTML, when the Component changes', async ({
		page,
		app,
	}) => {
		await openMarked(page, '/kita/badge');
		await openMarked(page, '/badge-view', 'handler');

		edit(
			app,
			BADGE_FILE,
			(source) => source.replace('<b>Badge</b>', '<b>Token</b>'),
			() => expect(page.getByTestId('static-badge')).toContainText('Badge', { timeout: HMR_TIMEOUT_MS }),
		);

		await expect(page.getByTestId('island-badge')).toHaveText('Token', { timeout: HMR_TIMEOUT_MS });
		await expect(page.getByTestId('static-badge')).toContainText('Token', { timeout: HMR_TIMEOUT_MS });
		expect(await isSameDocument(page)).toBe(false);
	});

	test('updates a React Page that prints a constant of an island on it, when the constant changes', async ({
		page,
		app,
	}) => {
		await openMarked(page, '/island-label');

		edit(
			app,
			LABELED_ISLAND_FILE,
			(source) => source.replace("'Votes'", "'Ballots'"),
			() => expect(page.getByTestId('page-label')).toHaveText('Votes', { timeout: HMR_TIMEOUT_MS }),
		);

		await expect(page.getByTestId('page-label')).toHaveText('Ballots', { timeout: HMR_TIMEOUT_MS });
		await expect(page.getByTestId('labeled-island')).toHaveText('Ballots 0');
	});

	test('updates a Kita Component on a React Page that prints a constant of its island, when the constant changes', async ({
		page,
		app,
	}) => {
		await openMarked(page, '/label-box');

		edit(
			app,
			LABELED_ISLAND_FILE,
			(source) => source.replace("'Votes'", "'Ballots'"),
			() => expect(page.getByTestId('kita-label')).toHaveText('Votes', { timeout: HMR_TIMEOUT_MS }),
		);

		await expect(page.getByTestId('kita-label')).toHaveText('Ballots', { timeout: HMR_TIMEOUT_MS });
		await expect(page.getByTestId('labeled-island')).toHaveText('Ballots 0');
	});

	test('applies an edit to an island on a React Page in place and keeps its state', async ({ page, app }) => {
		await openMarked(page, '/island-label');
		const counter = page.getByTestId('island-counter');
		await counter.click();
		await expect(counter).toHaveText('Count 1');
		const expectNoReload = await watchForDocumentReload(page);

		edit(
			app,
			ISLAND_COUNTER_FILE,
			(source) => source.replace('Count {count}', 'Tally {count}'),
			() => expect(page.getByTestId('island-counter')).toHaveText(/^Count/, { timeout: HMR_TIMEOUT_MS }),
		);

		await expect(counter).toHaveText('Tally 1', { timeout: HMR_TIMEOUT_MS });
		await expectNoReload();
	});
});
