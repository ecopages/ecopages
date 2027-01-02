import fs from 'node:fs';
import path from 'node:path';
import type { Page, WebSocketRoute } from '@playwright/test';
import { expect, test } from '../../../e2e/app-fixture';
import { holdModule, trackHmrBatches, waitForHmrConnected, waitForHmrUpdate } from '../../../e2e/utils/hmr';
import { getPrimaryLinkTestId } from '../src/data/primary-links';
import { HMR_FULL_RELOAD_ASSERT_TIMEOUT_MS } from './helpers';
import { watchForDocumentReload } from './test-support';
import { waitForReactHydration } from '../../../e2e/utils/react-hydration';

const timeout = HMR_FULL_RELOAD_ASSERT_TIMEOUT_MS;

const cases = [
	{
		name: 'a Kita Page, which no Integration hydrates',
		url: '/postcss/',
		file: 'src/pages/postcss.kita.tsx',
		from: 'Tailwind CSS</h1>',
	},
	{
		name: 'an Ecopages JSX Page',
		url: '/ecopages-jsx-hmr/',
		file: 'src/pages/ecopages-jsx-hmr.eco.tsx',
		from: 'Ecopages JSX HMR baseline</h1>',
	},
	{
		name: 'a React Page',
		url: '/react-notes/',
		file: 'src/pages/react-notes.react.tsx',
		from: 'React Notes</h1>',
	},
	{
		name: 'a React Island of a Kita Page',
		url: '/integration-matrix/react-entry/',
		file: 'src/components/react-counter.react.tsx',
		from: '+\n				</button>',
	},
] as const;

/** Holds the HMR connections the page opens while `hold()` is in force, and closes the open one with `drop()`. */
async function controlHmrConnection(page: Page) {
	let released: PromiseWithResolvers<void> | undefined;
	let open: WebSocketRoute | undefined;
	await page.routeWebSocket(/\/_hmr/, async (socket) => {
		open = socket;
		socket.onMessage(() => {});
		await released?.promise;
		socket.connectToServer();
	});
	return {
		hold: () => void (released = Promise.withResolvers()),
		release: () => released?.resolve(),
		drop: async () => await open?.close(),
	};
}

/**
 * @remarks
 * A page hears of a save only while its HMR connection is open, so a save between its document and its connection
 * must reach it when it connects. The tests save through a second page, which stays connected.
 */
test.describe('A source change while a page is not connected @hmr', () => {
	const originals = new Map<string, string>();
	let observer: Page;
	let save: ReturnType<typeof trackHmrBatches>;

	test.beforeEach(async ({ context }) => {
		originals.clear();
		observer = await context.newPage();
		save = trackHmrBatches(observer);
		await observer.goto('/ecopages-jsx-hmr/');
	});

	/** @remarks The worker's tests share one server, so the restore must not reach the page of the next test. */
	test.afterEach(() => save(originals));

	const editorOf = (appDir: string, { file, from }: { file: string; from: string }) => {
		const target = path.join(appDir, file);
		const original = fs.readFileSync(target, 'utf-8');
		expect(original).toContain(from);
		originals.set(target, original);
		return (marker: string) => save([[target, original.replace(from, `${marker} ${from}`)]]);
	};

	for (const entry of cases) {
		test(`reaches ${entry.name}, once its connection opens`, async ({ app, page }) => {
			const edit = editorOf(app.dir, entry);
			const connection = await controlHmrConnection(page);
			connection.hold();
			await page.goto(entry.url);

			await edit('MISSED');
			connection.release();

			await expect(page.locator('main')).toContainText('MISSED', { timeout });
		});
	}

	test('reaches a React Page, while the page still loads the module at its earlier version', async ({
		app,
		page,
	}) => {
		const edit = editorOf(app.dir, cases[2]);
		const connected = waitForHmrConnected(page);
		const [hold, updated] = [await holdModule(page, '**/react-notes.react.tsx*'), waitForHmrUpdate(page)];
		await page.goto(cases[2].url, { waitUntil: 'commit' });
		await Promise.all([hold.requested, connected]);

		await edit('MISSED');
		await updated;
		hold.release();

		await expect(page.locator('main')).toContainText('MISSED', { timeout });
		/** The module the page held has run by now, so the text below shows it did not put the earlier one back. */
		await page.waitForLoadState('networkidle');
		await waitForReactHydration(page.locator('main h1'));
		await expect(page.locator('main')).toContainText('MISSED', { timeout });
	});

	test('reaches a page that a client navigation changed, once it connects again', async ({ app, page }) => {
		const edit = editorOf(app.dir, cases[3]);
		const connection = await controlHmrConnection(page);
		await page.goto('/images/');
		await page.getByTestId(getPrimaryLinkTestId('/integration-matrix/react-entry/')).click();
		await expect(page.locator('[data-react-counter]').first()).toBeVisible();

		connection.hold();
		await connection.drop();
		await edit('MISSED');
		connection.release();

		await expect(page.locator('[data-react-counter]').first()).toContainText('MISSED', { timeout });
	});

	/**
	 * @remarks
	 * A server that restarts right after it sends a document refuses every request the document makes. The first
	 * document and its first question for the version are answered so here, and the server is back afterwards.
	 */
	test('reloads a page whose every request was refused as its server restarted', async ({ app, page }) => {
		editorOf(app.dir, cases[2]);
		let refusing = true;
		await page.route('**/assets/**', async (route) => {
			if (!refusing) return route.continue();
			if (route.request().url().endsWith('/@build')) refusing = false;
			await route.abort('connectionrefused');
		});
		const connected = waitForHmrConnected(page);

		await page.goto(cases[2].url);

		await connected;
	});

	test('does not reload a page that connects again and missed nothing', async ({ app, page }) => {
		const edit = editorOf(app.dir, cases[2]);
		const connection = await controlHmrConnection(page);
		const connected = waitForHmrConnected(page);
		await page.goto('/react-notes/');
		await connected;
		const expectSameDocument = await watchForDocumentReload(page);
		await edit('FIRST');
		await expect(page.locator('main')).toContainText('FIRST', { timeout });

		const reconnected = waitForHmrConnected(page);
		await connection.drop();
		await reconnected;
		await edit('SECOND');

		await expect(page.locator('main')).toContainText('SECOND', { timeout });
		await expectSameDocument();
	});

	/**
	 * @remarks
	 * The HMR client blocks rendering and opens the connection, so an edit made while it is held comes before the
	 * connection.
	 */
	test('stops reloading a page that misses a change at every load', async ({ app, page }) => {
		const edit = editorOf(app.dir, cases[0]);
		const stopped = page.waitForEvent('console', {
			predicate: (message) => message.text().includes('so it stopped reloading'),
			timeout,
		});
		let documents = 0;
		await page.route('**/*hmr-runtime.*.js*', async (route) => {
			documents += 1;
			await edit(`LOAD ${documents}`);
			await route.continue();
		});

		await page.goto('/postcss/');
		await stopped;

		expect(documents).toBe(4);
	});
});
