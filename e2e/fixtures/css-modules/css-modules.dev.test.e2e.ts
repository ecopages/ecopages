import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../../app-fixture';
import { watchForDocumentReload } from '../../utils/document-reload';
import { trackHmrBatches } from '../../utils/hmr';
import { waitForLitHydration } from '../../utils/lit-hydration';
import { waitForReactHydration } from '../../utils/react-hydration';

/** The `class` attribute of the element with `data-testid`, from the HTML text the server sent. */
function classInServerHtml(html: string, testId: string): string | undefined {
	const tag = new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`).exec(html)?.[0];
	return /\sclass="([^"]*)"/.exec(tag ?? '')?.[1];
}

/** Clicks a React island once React owns it, since a click on the server HTML before hydration does nothing. */
async function clickHydrated(page: Page, testId: string) {
	const element = page.getByTestId(testId);
	await waitForReactHydration(element);
	await element.click();
}

/** Clicks the Lit card once its element rendered in the browser, since the server HTML shows it before then. */
async function clickLitCard(page: Page) {
	await waitForLitHydration(page.getByTestId('lit-card-host'));
	await page.getByTestId('lit-card').click();
}

/** Waits until the React island responds, which means it hydrated. */
async function waitForHydration(page: Page) {
	await clickHydrated(page, 'react-button');
	await expect(page.getByTestId('react-button')).toContainText('React 1');
}

/** App-relative files the tests edit, each restored after the test that edited it. */
const BUTTON_MODULE = 'src/components/button.module.css';
const CARD_SCRIPT = 'src/components/card.script.ts';

test.describe('CSS Modules under ecopages dev', () => {
	const originals = new Map<string, string>();
	let saveAndAwaitBatch: ReturnType<typeof trackHmrBatches>;

	test.beforeAll(({ app }) => {
		for (const file of [BUTTON_MODULE, CARD_SCRIPT]) {
			originals.set(file, readFileSync(path.join(app.dir, file), 'utf8'));
		}
	});

	test.beforeEach(({ page }) => {
		saveAndAwaitBatch = trackHmrBatches(page);
	});

	/**
	 * Puts back each edited file, waits until the dev server took it, and checks that a new page has it.
	 *
	 * @remarks
	 * The worker's tests share one app copy, so an edit a test leaves behind becomes the next test's starting point:
	 * a later test would read a red `.primary` as its last good stylesheet, or count Lit clicks by two. An edit that
	 * only adds a class leaves the color as it was, so the class map is checked beside it. The page alone cannot tell
	 * that a broken script was restored, since the server answers with the last good one until then, so the restore
	 * waits for its batch.
	 */
	test.afterEach(async ({ app, page }) => {
		const restore = async (file: string): Promise<boolean> => {
			const original = originals.get(file)!;
			const target = path.join(app.dir, file);
			if (readFileSync(target, 'utf8') === original) return false;
			await saveAndAwaitBatch([[target, original]]);
			return true;
		};
		if (await restore(BUTTON_MODULE)) {
			await page.goto('/');
			await expect(page.getByTestId('react-button')).toHaveCSS('color', 'rgb(0, 0, 255)');
			await expect(page.getByTestId('react-button')).toHaveAttribute('data-classes', 'primary');
		}
		if (await restore(CARD_SCRIPT)) {
			await page.goto('/lit');
			await clickLitCard(page);
			await expect(page.getByTestId('lit-card')).toContainText('Lit 1');
		}
	});

	test('the server HTML and the hydrated page use the same scoped class names', async ({ page, request }) => {
		const html = await (await request.get('/')).text();
		await page.goto('/');
		await waitForHydration(page);
		await clickHydrated(page, 'kit-button');
		await expect(page.getByTestId('kit-button')).toContainText('Kit 1');

		const kit = classInServerHtml(html, 'kit-button');
		expect(kit, 'the package CSS Module has no scoped class in the server HTML').toMatch(/\w+_kit/);
		await expect(page.getByTestId('kit-button')).toHaveAttribute('class', kit!);
		await clickHydrated(page, 'kit-lib-react');
		await expect(page.getByTestId('kit-lib-react')).toContainText('Kit lib 1');
		for (const testId of ['kit-lib-eco', 'kit-lib-react']) {
			expect(classInServerHtml(html, testId), `${testId} has another class than the package CSS Module`).toBe(
				kit,
			);
			await expect(page.getByTestId(testId)).toHaveAttribute('class', kit!);
			await expect(page.getByTestId(testId)).toHaveCSS('color', 'rgb(128, 0, 128)');
		}
		const badge = classInServerHtml(html, 'eco-jsx-badge');
		expect(badge, 'Eco JSX has no scoped class in the server HTML').toMatch(/\w+_label \w+_badge/);
		await expect(page.getByTestId('eco-jsx-badge')).toHaveAttribute('class', badge!);
		const button = classInServerHtml(html, 'react-button');
		expect(button, 'the React island has no scoped class in the server HTML').toMatch(/\w+_primary/);
		await expect(page.getByTestId('react-button')).toHaveAttribute('class', button!);
	});

	test('the Lit component the server rendered and the element the browser defined use the same class name', async ({
		page,
		request,
	}) => {
		const html = await (await request.get('/lit')).text();
		await page.goto('/lit');
		await clickLitCard(page);
		await expect(page.getByTestId('lit-card')).toContainText('Lit 1');

		const server = classInServerHtml(html, 'lit-card-host');
		expect(server, 'the Lit component has no scoped class in the server HTML').toMatch(/\w+_card/);
		await expect(page.getByTestId('lit-card-host')).toHaveAttribute('class', server!);
		await expect(page.getByTestId('lit-card')).toHaveAttribute('class', server!);
	});

	test('links the scoped CSS that styles the Eco JSX component and the React island', async ({ page }) => {
		await page.goto('/');
		await waitForHydration(page);

		await expect(page.getByTestId('eco-jsx-badge')).toHaveCSS('color', 'rgb(0, 128, 0)');
		await expect(page.getByTestId('react-button')).toHaveCSS('color', 'rgb(0, 0, 255)');
		await expect(page.getByTestId('kit-button')).toHaveCSS('color', 'rgb(128, 0, 128)');
	});

	test('a CSS-only edit refreshes the stylesheet in place and keeps the page and its class names', async ({
		page,
		app,
	}) => {
		await page.goto('/');
		await waitForHydration(page);
		const expectNoReload = await watchForDocumentReload(page);
		const className = await page.getByTestId('react-button').getAttribute('class');
		const file = path.join(app.dir, 'src/components/button.module.css');

		writeFileSync(file, readFileSync(file, 'utf8').replace('rgb(0, 0, 255)', 'rgb(255, 0, 0)'));

		await expect(page.getByTestId('react-button')).toHaveCSS('color', 'rgb(255, 0, 0)', { timeout: 30_000 });
		await expect(page.getByTestId('react-button')).toHaveAttribute('class', className!);
		await expect(page.getByTestId('react-button')).toContainText('React 1');
		await expectNoReload();
	});

	test('an edit that changes the class map reaches the island without a reload', async ({ page, app }) => {
		await page.goto('/');
		await waitForHydration(page);
		const expectNoReload = await watchForDocumentReload(page);
		await expect(page.getByTestId('react-button')).toHaveAttribute('data-classes', 'primary');
		const file = path.join(app.dir, 'src/components/button.module.css');

		writeFileSync(file, `${readFileSync(file, 'utf8')}\n.secondary {\n\tcolor: rgb(0, 128, 0);\n}\n`);

		await expect(page.getByTestId('react-button')).toHaveAttribute('data-classes', 'primary,secondary', {
			timeout: 30_000,
		});
		await expectNoReload();
	});

	test('keeps the last good stylesheet while a CSS Module is broken and recovers when a save fixes it', async ({
		page,
		app,
	}) => {
		await page.goto('/');
		await waitForHydration(page);
		const file = path.join(app.dir, 'src/components/button.module.css');
		const good = readFileSync(file, 'utf8');

		writeFileSync(file, `${good}\n}\n`);
		await expect.poll(() => app.getServerOutput(), { timeout: 30_000 }).toContain('Failed to process stylesheet');
		await expect(page.getByTestId('react-button')).toHaveCSS('color', 'rgb(0, 0, 255)');

		writeFileSync(file, good.replace('rgb(0, 0, 255)', 'rgb(255, 0, 0)'));

		await expect(page.getByTestId('react-button')).toHaveCSS('color', 'rgb(255, 0, 0)', { timeout: 30_000 });
	});

	test('answers a page request 200 with the last good stylesheet and the error overlay while a CSS Module is broken', async ({
		page,
		request,
		app,
	}) => {
		await page.goto('/');
		await waitForHydration(page);
		const file = path.join(app.dir, 'src/components/button.module.css');
		const good = readFileSync(file, 'utf8');
		const overlay = page.locator('#__ecopages_build_error__');

		writeFileSync(file, `${good}\n}\n`);
		await expect(overlay).toBeVisible({ timeout: 30_000 });

		const response = await request.get('/');
		expect(response.status()).toBe(200);
		await page.reload();
		await expect(overlay).toBeVisible({ timeout: 30_000 });
		await expect(page.getByTestId('react-button')).toHaveCSS('color', 'rgb(0, 0, 255)');

		writeFileSync(file, good.replace('rgb(0, 0, 255)', 'rgb(255, 0, 0)'));

		await expect(overlay).toBeHidden({ timeout: 30_000 });
		await expect(page.getByTestId('react-button')).toHaveCSS('color', 'rgb(255, 0, 0)', { timeout: 30_000 });
	});

	test('answers a page request 200 with the last good script and the error overlay while a script is broken', async ({
		page,
		request,
		app,
	}) => {
		await page.goto('/lit');
		await clickLitCard(page);
		await expect(page.getByTestId('lit-card')).toContainText('Lit 1');
		const file = path.join(app.dir, 'src/components/card.script.ts');
		const good = readFileSync(file, 'utf8');
		const overlay = page.locator('#__ecopages_build_error__');

		writeFileSync(file, `${good}\nexport const broken = ;\n`);
		await expect(overlay).toBeVisible({ timeout: 30_000 });

		const response = await request.get('/lit');
		expect(response.status()).toBe(200);
		await page.reload();
		await expect(overlay).toBeVisible({ timeout: 30_000 });
		await expect(overlay).toContainText('card.script.ts');
		await clickLitCard(page);
		await expect(page.getByTestId('lit-card')).toContainText('Lit 1');

		writeFileSync(file, good.replace('this.count += 1', 'this.count += 2'));

		await expect(overlay).toBeHidden({ timeout: 30_000 });
		await expect(async () => {
			await page.reload();
			await clickLitCard(page);
			await expect(page.getByTestId('lit-card')).toContainText('Lit 2', { timeout: 2_000 });
		}).toPass({ timeout: 30_000 });
		expect(await (await request.get('/lit')).text()).toContain('shadowrootmode');
	});

	/**
	 * @remarks
	 * Any page with the HMR client imports the module an update names, even one without the card, and that request
	 * would find the failure first. The tab therefore only listens to the HMR socket during the save, from a plain
	 * text answer of the server, and logs the line `trackHmrBatches()` waits for in place of the HMR client. The
	 * card's page is then the first to ask for the broken script.
	 */
	test('runs the last good script on a page loaded right after a save broke it', async ({ page, app }) => {
		await page.goto('/lit');
		await clickLitCard(page);
		await expect(page.getByTestId('lit-card')).toContainText('Lit 1');
		await page.goto('/assets/__eco_dev__/@build');
		await page.evaluate(
			() =>
				new Promise<void>((resolve, reject) => {
					const socket = new WebSocket(`ws://${location.host}/_hmr`);
					Object.assign(window, { hmrSocket: socket });
					socket.addEventListener('open', () => {
						console.log('[ecopages] HMR Connected');
						resolve();
					});
					socket.addEventListener('error', () => reject(new Error('The HMR socket did not open')));
				}),
		);
		const file = path.join(app.dir, CARD_SCRIPT);
		const good = readFileSync(file, 'utf8');
		const overlay = page.locator('#__ecopages_build_error__');

		await saveAndAwaitBatch([[file, `${good}\nexport const broken = ;\n`]]);
		await page.goto('/lit');

		await expect(overlay).toContainText('card.script.ts', { timeout: 30_000 });
		await clickLitCard(page);
		await expect(page.getByTestId('lit-card')).toContainText('Lit 1');
	});
});
