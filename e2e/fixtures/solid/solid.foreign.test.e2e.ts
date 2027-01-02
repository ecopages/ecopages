import type { Page } from '@playwright/test';
import { expect, test } from '../../app-fixture.ts';
import { fetchRoute } from '../../base-test.ts';
import { collectReports } from '../../utils/client-reports.ts';
import { countReplaced, expectCounter, hydrated, markServerElements } from './solid-page.ts';

const reactHydrated = (page: Page) =>
	expect(page.locator('[data-eco-island-integration=react]:not([data-eco-hydrated])')).toHaveCount(0);

test.describe('Solid beside other Integrations', () => {
	test('hydrates Solid islands of a Kita Page and keeps their server children', async ({ page }) => {
		const reports = collectReports(page);
		await markServerElements(page);

		await page.goto('/');
		await hydrated(page);

		await expect(page.locator('eco-solid-root[data-eco-island][data-eco-island-integration=solid]')).toHaveCount(3);
		await expectCounter(page, 'one', 0);
		await expectCounter(page, 'two', 5);
		await expect(page.getByTestId('one')).toHaveText('one: 1');
		await expect(page.getByTestId('badge-child')).toHaveText('child');
		await expectCounter(page, 'react', 0);
		expect(await countReplaced(page)).toBe(0);
		expect(reports).toEqual([]);
	});

	for (const [owner, child] of [
		['react', 'solid'],
		['solid', 'react'],
	] as const) {
		test(`keeps a ${child} island interactive when its ${owner} owner detaches and reinserts it`, async ({
			page,
		}) => {
			const reports = collectReports(page);
			await page.goto('/island-lifecycle/');
			await hydrated(page);
			await reactHydrated(page);
			const ownedCounter = page.getByTestId(`nested-${child}`);
			const ownerContent = page.getByTestId(`${owner}-owner`);
			const toggle = ownerContent.getByRole('button', { name: /Toggle/ });
			const childHost = await ownerContent.locator(`[data-eco-island-integration="${child}"]`).elementHandle();

			await expectCounter(page, `nested-${child}`, 0);
			await toggle.click();
			await expect(ownedCounter).toHaveCount(0);
			expect(await childHost.evaluate((host) => host.hasAttribute('data-eco-hydrated'))).toBe(true);
			await toggle.click();
			await expect(ownedCounter).toHaveText(`nested-${child}: 1`);
			await expectCounter(page, `nested-${child}`, 1);

			await toggle.click();
			await ownerContent.evaluate((content) => content.closest('[data-eco-island]')?.remove());
			await expect.poll(() => childHost.evaluate((host) => host.hasAttribute('data-eco-hydrated'))).toBe(false);
			expect(reports).toEqual([]);
		});
	}

	test('loads React partial CSS before insertion and retains one stylesheet on repeat swaps', async ({ page }) => {
		const reports = collectReports(page);
		await page.goto('/partial-delivery/');
		await page.evaluate(() => {
			const root = document.querySelector('[data-testid=partial-target]')!;
			new MutationObserver(() => {
				const counter = root.querySelector('[data-testid=partial-react-counter]');
				if (counter && !root.getAttribute('data-insert-color'))
					root.setAttribute('data-insert-color', getComputedStyle(counter).color);
			}).observe(root, { childList: true });
		});
		const trigger = page.getByRole('button', { name: 'Load React' });
		const target = page.getByTestId('partial-target');
		const counter = page.getByTestId('partial-react-counter');
		const before = await page.locator('head link[rel=stylesheet]').count();

		await trigger.click();
		await expect(target).toHaveAttribute('data-insert-color', 'rgb(12, 34, 56)');
		await expect(target).toHaveAttribute('data-loaded-partial', '/partial-delivery/react');
		await counter.click();
		await expect(counter).toHaveText('React partial: 1');
		await expect(page.locator('head link[rel=stylesheet]')).toHaveCount(before + 1);
		await trigger.click();
		await expect(counter).toHaveText('React partial: 0');
		await expect(page.locator('head link[rel=stylesheet]')).toHaveCount(before + 1);
		expect(reports).toEqual([]);
	});

	test('hydrates a structured Solid partial and its lazy module on a Page without the Solid recorder', async ({
		page,
	}) => {
		const reports = collectReports(page);
		await page.goto('/partial-delivery/');
		expect(await page.evaluate(() => '_$HY' in window)).toBe(false);

		await page.getByRole('button', { name: 'Load Solid' }).click();
		const target = page.getByTestId('partial-target');
		await expect(target).toHaveAttribute('data-loaded-partial', '/partial-delivery/solid');
		await expect(target.locator('script[data-eco-partial-hydration]')).toHaveCount(1);
		await expectCounter(page, 'partial-solid-counter', 0);
		expect(reports).toEqual([]);
	});

	test('hydrates a Lit partial in its declarative shadow root', async ({ page }) => {
		const reports = collectReports(page);
		await page.goto('/partial-delivery/');
		expect(await page.evaluate(() => customElements.get('lit-counter'))).toBeUndefined();

		await page.getByRole('button', { name: 'Load Lit' }).click();
		const target = page.getByTestId('partial-target');
		await expect(target).toHaveAttribute('data-loaded-partial', '/partial-delivery/lit');
		expect(
			await target.locator('lit-counter').evaluate((host) => host.shadowRoot?.querySelector('button') !== null),
		).toBe(true);
		await expectCounter(page, 'partial-lit-counter', 0);
		expect(reports).toEqual([]);
	});

	test('styles an HTML Page partial and runs its script', async ({ page }) => {
		const reports = collectReports(page);
		await page.goto('/partial-delivery/');

		await page.getByRole('button', { name: 'Load HTML' }).click();
		await expect(page.getByTestId('partial-notes')).toHaveCSS('color', 'rgb(65, 43, 21)');
		await expect(page.locator('html')).toHaveAttribute('data-notes-script', 'loaded');
		expect(reports).toEqual([]);
	});

	test('hydrates the other islands while one module does not arrive', async ({ page, request }) => {
		let release = () => {};
		const held = new Promise<void>((resolve) => (release = resolve));
		const html = await (await request.get('/')).text();
		const [, panelModule] = /data-eco-root-module="([^"]+)"[^>]*>(?:<!--.*?-->)*<aside/.exec(html)!;
		await page.route(
			(url) => url.pathname === panelModule.split('?')[0],
			async (route) => {
				await held;
				await route.continue();
			},
		);

		await page.goto('/', { waitUntil: 'commit' });
		await expect(page.locator('eco-solid-root[data-eco-hydrated]')).toHaveCount(2);
		await expectCounter(page, 'one', 0);

		release();
		await hydrated(page);
		await expectCounter(page, 'panel', 0);
	});

	test('tries an island whose module failed to load again after a navigation that keeps it', async ({ page }) => {
		const panel = /(<eco-solid-root)([^>]*data-eco-root-module="([^"]+)"[^>]*>(?:<!--.*?-->)*<aside)/;
		let panelModule = '';
		await page.route(
			(url) => url.pathname === '/',
			async (route) => {
				const response = await fetchRoute(route);
				const html = await response.text();
				panelModule = panel.exec(html)![3]!.split('?')[0]!;
				await route.fulfill({ response, body: html.replace(panel, '$1 data-eco-persist="panel"$2') });
			},
		);
		let offline = true;
		await page.route(
			(url) => url.pathname === panelModule,
			(route) => (offline ? route.abort() : route.continue()),
		);

		await page.goto('/');
		await expect(page.locator('eco-solid-root[data-eco-hydrated]')).toHaveCount(2);
		const kept = await page.locator('[data-eco-persist="panel"]').elementHandle();

		offline = false;
		await page.evaluate(() => {
			const link = document.querySelector<HTMLAnchorElement>('[data-testid="to-mixed"]')!;
			link.href = '/?again';
			link.click();
		});
		await expect(page).toHaveURL(/again/);

		await hydrated(page);
		await expectCounter(page, 'panel', 0);
		expect(await kept!.evaluate((element) => element.isConnected)).toBe(true);
	});

	test('hosts Components of every other Integration in a Solid Page', async ({ page }) => {
		const reports = collectReports(page);
		await markServerElements(page);

		await page.goto('/mixed/');
		await hydrated(page);
		await reactHydrated(page);

		await expect(page.getByTestId('badge-shell')).toHaveText('shellfrom Solid');
		await expect(page.getByTestId('badge-late')).toHaveText('late');
		expect(await countReplaced(page)).toBe(0);
		for (const name of [
			'after-badge',
			'react-in-solid',
			'lit-in-solid',
			'jsx-in-solid',
			'react-late',
			'late-counter',
		])
			await expectCounter(page, name, 0);
		expect(reports).toEqual([]);
	});

	test('shows the server HTML of a Foreign Child when Solid renders it again', async ({ page }) => {
		await page.goto('/mixed/');
		await hydrated(page);
		await expectCounter(page, 'lit-toggled', 0);

		await page.getByTestId('toggle').click();
		await expect(page.getByTestId('lit-toggled')).toHaveCount(0);
		await page.getByTestId('toggle').click();

		await expectCounter(page, 'lit-toggled', 0);
	});

	test('shows each Foreign Child its own children when only those differ', async ({ page }) => {
		const reports = collectReports(page);
		await page.goto('/shown-again/');
		await hydrated(page);
		const badges = (name: string) => page.getByTestId(name).getByTestId('badge-same');

		await expect(badges('pair')).toHaveText(['samefirst', 'samesecond', 'samein-badge: 0']);
		await page.getByTestId('toggle-pair').click();
		await expect(badges('pair')).toHaveText(['samefirst']);
		await page.getByTestId('toggle-pair').click();
		await expect(badges('pair')).toHaveText(['samefirst', 'samesecond', 'samein-badge: 0']);
		await expectCounter(page, 'in-badge', 0);

		await page.getByTestId('toggle-door').click();
		await expect(badges('door')).toHaveText(['sameclosed']);
		await page.getByTestId('toggle-door').click();
		await expect(badges('door')).toHaveText(['sameopen']);

		const boxes = page.getByTestId('owners').getByTestId('box');
		await expect(boxes).toHaveText(['in React', 'in Lit', 'in JSX']);
		await reactHydrated(page);
		await page.getByTestId('toggle-owners').click();
		await expect(boxes).toHaveCount(0);
		await page.getByTestId('toggle-owners').click();
		await expect(boxes).toHaveText(['in React', 'in Lit', 'in JSX']);

		await page.getByTestId('reverse').click();
		await expect(badges('list')).toHaveText(['samec', 'sameb', 'samea']);
		await page.getByTestId('only-b').click();
		await expect(badges('list')).toHaveText(['sameb']);
		await page.getByTestId('all').click();
		await expect(badges('list')).toHaveText(['samec', 'sameb', 'samea', 'samed']);
		expect(reports).toEqual([]);
	});

	for (const [path, counter, start] of [
		['finished', 'page-counter', 3],
		['mixed', 'after-badge', 0],
	] as const) {
		test(`navigates to ${path} in the browser and back`, async ({ page }) => {
			const reports = collectReports(page);
			await page.goto('/');
			await hydrated(page);
			await page.evaluate(() => Object.assign(window, { sameDocument: true }));

			await page.getByTestId(`to-${path}`).click();
			await expect(page.getByTestId(counter)).toBeVisible();
			await hydrated(page);
			await expectCounter(page, counter, start);
			if (path === 'mixed') {
				await reactHydrated(page);
				await expectCounter(page, 'react-late', 0);
			}
			await page.goBack();
			await expect(page.getByTestId('two')).toBeVisible();
			await hydrated(page);

			await expectCounter(page, 'two', 5);
			expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true);
			expect(reports).toEqual([]);
		});
	}

	test('renders a partial whose props JSON would change', async ({ request }) => {
		const response = await request.get('/dated');

		expect(response.status()).toBe(200);
		expect(await response.text()).toContain('1970-01-01T00:00:00.000Z');
	});

	test('renders a partial', async ({ request }) => {
		const response = await request.get('/partial');

		expect(response.status()).toBe(200);
		expect((await response.text()).replace(/<!--.*?-->/g, '')).toMatch(/<button[^>]*>partial: 2<\/button>/);
	});
});
