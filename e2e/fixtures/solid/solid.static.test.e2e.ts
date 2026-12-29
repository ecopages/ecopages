import { expect, test } from '../../app-fixture.ts';
import { collectReports } from '../../utils/client-reports.ts';
import {
	collectSolidScripts,
	expectCounter,
	expectStaticCounter,
	openHolding,
	openWithoutSolid,
	readBootstraps,
	rootOf,
} from './solid-page.ts';

test.describe('Solid Pages that do not hydrate', () => {
	test('hydrates the islands of one and of its Layout, and nothing around them', async ({ page }) => {
		const reports = collectReports(page);

		await page.goto('/declared-in-solid/');
		await expect(rootOf(page, 'load')).toHaveAttribute('data-eco-hydrated');

		await expectCounter(page, 'load', 0);
		await expectCounter(page, 'load-in-kita', 0);
		await expectCounter(page, 'load-in-layout', 0);
		await expect(rootOf(page, 'interaction')).not.toHaveAttribute('data-eco-hydrated');
		await page.getByTestId('interaction').click();
		await expect(page.getByTestId('interaction')).toHaveText('interaction: 1');
		await expectStaticCounter(page, 'in-page');
		await expectStaticCounter(page, 'static-in-layout');
		expect(reports).toEqual([]);
	});

	test('answers the clicks made before the bootstraps loaded, on islands with and without a trigger', async ({
		page,
	}) => {
		const reports = collectReports(page);
		const loadSolid = await openWithoutSolid(page, '/declared-in-solid/');
		await page.getByTestId('interaction').click();
		await page.getByTestId('load').click();
		loadSolid();

		await expect(page.getByTestId('load')).toHaveText('load: 1');
		await expect(page.getByTestId('interaction')).toHaveText('interaction: 1');
		await expectCounter(page, 'interaction', 1);
		expect(reports).toEqual([]);
	});

	test('keeps the click on a waiting island when its bootstrap arrives after the other one', async ({ page }) => {
		const reports = collectReports(page);
		const bootstraps = await readBootstraps(page, '/declared-in-solid/');
		const late = 'ecopages-solid-late-bootstrap';
		const direct = 'ecopages-solid-bootstrap';
		expect([...bootstraps.keys()]).toEqual([late, direct]);
		const directLoaded = page.waitForResponse((response) => response.url().includes(bootstraps.get(direct)!));
		const loadLate = await openHolding(page, '/declared-in-solid/', [bootstraps.get(late)!]);
		await (await directLoaded).finished();
		await page.evaluate(async () => {
			const preloads = document.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"]');
			await Promise.all([...preloads].map((link) => import(link.href)));
			await new Promise(requestAnimationFrame);
		});

		await page.getByTestId('interaction').click();
		await page.getByTestId('load').click();
		loadLate();

		await expect(page.getByTestId('load')).toHaveText('load: 1');
		await expect(page.getByTestId('interaction')).toHaveText('interaction: 1');
		expect(reports).toEqual([]);
	});

	test('sends no Solid with one that has no island', async ({ page }) => {
		const solidScripts = collectSolidScripts(page);

		await page.goto('/no-island/', { waitUntil: 'networkidle' });

		await expectStaticCounter(page, 'alone');
		expect(await solidScripts.read()).toEqual([]);
		expect(await page.content()).not.toContain('_$HY');
	});

	test('puts late content in place', async ({ page }) => {
		const reports = collectReports(page);

		await page.goto('/mixed/');

		await expect(page.getByTestId('badge-late')).toBeVisible();
		await expectCounter(page, 'react-late', 0);
		expect(reports).toEqual([]);
	});

	for (const path of ['report', 'finished']) {
		test(`shows the error content of a boundary that fails in ${path}`, async ({ page }) => {
			const reports = collectReports(page);

			const response = await page.goto(`/${path}/?failing=1`);

			await expect(page.getByTestId('failing-error')).toBeVisible();
			await expect(page.getByTestId('first')).toContainText('first from server');
			await expectStaticCounter(page, 'first-counter');
			expect(await response!.text()).not.toContain('service is down');
			expect(reports).toEqual([]);
		});

		test(`keeps the fallback of ${path} for content that misses the time limit`, async ({
			page,
			request,
			appOptions,
		}) => {
			const streams = path === 'report' && appOptions?.serve === 'moved-start';
			const reports = collectReports(page);
			const gate = `gate-${crypto.randomUUID()}`;
			if (path === 'report') await request.get(`/release?gate=${gate}&name=first`);

			await page.goto(`/${path}/?gate=${gate}`);

			if (streams) await expect(page.getByTestId('first')).toContainText('first from server');
			await expect(page.getByTestId('outer-fallback')).toBeVisible();
			await expect(page.getByTestId('outer')).toHaveCount(0);
			await expect(page.locator('eco-solid-root')).toHaveCount(0);
			expect(reports).toEqual([]);
		});
	}

	test('has no client router', async ({ page }) => {
		const html = await (await page.goto('/declared-in-solid/'))!.text();

		expect(html).not.toContain('ecopages-solid-router');
		expect(html).not.toContain('solid-router"');
		await expect(page.locator('eco-solid-outlet, [data-eco-root-router]')).toHaveCount(0);
	});
});
