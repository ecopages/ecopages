import { expect } from '../../app-fixture.ts';
import { collectReports } from '../../utils/client-reports.ts';
import { devTest, isSameDocument, markDocument } from './dev-test.ts';
import { expectCounter, hydrated, rootOf } from './solid-page.ts';

devTest.describe('Edits of Solid modules', () => {
	devTest('refreshes a component and keeps the state outside it', async ({ page, edit }) => {
		const reports = collectReports(page);
		await page.goto('/finished/');
		await hydrated(page);
		await markDocument(page);
		await expectCounter(page, 'layout-counter', 0);

		await edit('components/report.solid.tsx', '<h1>', '<h1 data-edited>');

		await expect(page.locator('h1[data-edited]')).toHaveText('Report');
		await expectCounter(page, 'layout-counter', 1);
		await expectCounter(page, 'page-counter', 3);
		expect(await isSameDocument(page)).toBe(true);
		expect(reports).toEqual([]);
	});

	devTest(
		'refreshes a component of lazy that the server rendered, and hydrates its new version',
		async ({ page, edit }) => {
			const reports = collectReports(page);
			await page.goto('/lazy/?first');
			await hydrated(page);
			await markDocument(page);
			await expectCounter(page, 'lazy-counter', 0);

			await edit('components/late-panel.solid.tsx', "'lazy-counter'", "'edited-counter'");

			await expectCounter(page, 'edited-counter', 0);
			expect(await isSameDocument(page)).toBe(true);
			await page.reload();
			await hydrated(page);
			await expectCounter(page, 'edited-counter', 0);
			expect(reports).toEqual([]);
		},
	);

	devTest('refreshes a Page the client router showed, inside the Layouts it kept', async ({ page, edit }) => {
		const reports = collectReports(page);
		await page.goto('/routed/a/');
		await hydrated(page);
		await markDocument(page);
		await expectCounter(page, 'outer', 0);
		await page.getByRole('link', { name: 'b', exact: true }).click();
		await expectCounter(page, 'count-b', 0);

		await edit('components/routed-content.solid.tsx', '<article', '<article data-edited');
		await expect(page.locator('article[data-edited]')).toHaveCount(1);
		await expectCounter(page, 'outer', 1);

		await page.getByRole('link', { name: 'c', exact: true }).click();
		await expect(page.locator('article[data-edited]')).toHaveAttribute('data-testid', 'page-c');
		await expect(page.getByTestId('page-b')).toHaveCount(0);
		await expectCounter(page, 'outer', 2);
		expect(await isSameDocument(page)).toBe(true);
		expect(reports).toEqual([]);
	});

	devTest('shows an edit of a Layout the client router kept', async ({ page, edit }) => {
		await page.goto('/routed/a/');
		await hydrated(page);
		await page.getByRole('link', { name: 'b', exact: true }).click();
		await expect(page.getByTestId('page-b')).toBeVisible();

		await edit('layouts/routed.layout.solid.tsx', '<section>', '<section data-edited>');

		await expect(page.locator('section[data-edited]')).toHaveCount(1);
		await expect(page.getByTestId('page-b')).toBeVisible();
	});

	devTest('names the lazy scripts that do not load after a client navigation', async ({ page }) => {
		const reports = collectReports(page);
		await page.goto('/routed/lazy-script/');
		await hydrated(page);
		await page.getByTestId('lazy-script').click();
		await expect(page.locator('html')).toHaveAttribute('data-lazy-script', 'loaded');
		await page.getByRole('link', { name: 'c', exact: true }).click();
		await expect(page.getByTestId('page-c')).toBeVisible();
		expect(reports).toEqual([]);

		await page.getByRole('link', { name: 'lazy script' }).click();
		await expect(page.getByTestId('lazy-script')).toBeVisible();

		await expect.poll(() => reports).toEqual([expect.stringMatching(/lazy scripts do not load.*lazy-script/u)]);
	});

	devTest('refreshes an Eco Component on a Page of another Integration', async ({ page, edit }) => {
		await page.goto('/');
		await hydrated(page);
		await markDocument(page);
		await expectCounter(page, 'react', 0);

		await edit('components/counter.solid.tsx', '<section>', '<section data-edited>');

		await expect(page.locator('section[data-edited]')).toHaveCount(2);
		await expectCounter(page, 'react', 1);
		await expectCounter(page, 'two', 5);
		await expect(page.getByTestId('badge-child')).toHaveText('child');
		expect(await isSameDocument(page)).toBe(true);
	});

	devTest('refreshes a module that one island has its Component in and another imports', async ({ page, edit }) => {
		await page.goto('/');
		await hydrated(page);
		await markDocument(page);

		await edit('components/counter.solid.tsx', '<button type="button"', '<button data-edited type="button"');

		await expect(page.locator('button[data-edited]')).toHaveCount(3);
		await expectCounter(page, 'one', 0);
		await expectCounter(page, 'panel', 0);
		expect(await isSameDocument(page)).toBe(true);
	});

	for (const [name, file, from, to, selector] of [
		[
			'a Page',
			'pages/finished.solid.tsx',
			'<Report query={props.query} />',
			'<div data-edited><Report query={props.query} /></div>',
			'div[data-edited]',
		],
		['a Layout', 'layouts/main.layout.solid.tsx', '<main>', '<main data-edited>', 'main[data-edited]'],
		['a module without components', 'lib/titles.ts', "'Report'", "'Edited'", 'h1:text("Edited")'],
	] as const) {
		devTest(`shows an edit of ${name}`, async ({ page, edit }) => {
			await page.goto('/finished/');
			await hydrated(page);

			await edit(file, from, to);

			await expect(page.locator(selector)).toBeVisible();
			await hydrated(page);
			await expectCounter(page, 'page-counter', 3);
		});
	}

	devTest('shows an edit of the dependencies of an Eco Component on the next load', async ({ page, edit }) => {
		await page.goto('/');
		await hydrated(page);
		await markDocument(page);

		await edit(
			'components/counter.solid.tsx',
			'	render: (props)',
			"	dependencies: { stylesheets: ['./outlined.css'] },\n	render: (props)",
		);
		expect(await isSameDocument(page)).toBe(true);
		await page.reload();
		await hydrated(page);

		await expect(page.locator('section').first()).toHaveCSS('outline-color', 'rgb(1, 2, 3)');
	});

	devTest('shows an edit of a Foreign Child', async ({ page, edit }) => {
		await page.goto('/mixed/');
		await hydrated(page);

		await edit('components/badge.kita.tsx', '<b safe>', '<b safe data-edited>');

		await expect(page.getByTestId('badge-shell').locator('b[data-edited]')).toBeVisible();
	});

	devTest('shows an edit of a React Component the Page holds as static HTML', async ({ page, edit }) => {
		await page.goto('/shown-again/');
		await hydrated(page);

		await edit('components/react-box.react.tsx', '<div data', '<div data-edited data');

		await expect(page.getByTestId('owners').locator('div[data-edited]')).toHaveText('in React');
	});

	devTest(
		'shows an edit of static HTML from a React module that exports more than Components',
		async ({ page, edit }) => {
			await page.goto('/shown-again/');
			await hydrated(page);

			await edit(
				'components/react-box.react.tsx',
				'<div data-testid="box">{children}</div>,\n});',
				`<div data-edited data-testid="box">{children}</div>,\n});\n\nexport const LABEL = 'Box';`,
			);

			await expect(page.getByTestId('owners').locator('div[data-edited]')).toHaveText('in React');
		},
	);

	for (const url of ['/framed/', '/view']) {
		for (const [name, file, from, to, selector] of [
			[
				'a React module that a Solid Component imports',
				'components/react-frame.react.tsx',
				'<section data',
				'<section data-edited data',
				'section[data-edited]',
			],
			[
				'a React module that a React module imports',
				'components/react-frame-title.react.tsx',
				'<h2>',
				'<h2 data-edited>',
				'h2[data-edited]',
			],
			[
				'a module that only the React module reads there, while another Page loads it',
				'lib/titles.ts',
				"'Report'",
				"'Edited'",
				'section[aria-label="Edited"]',
			],
		] as const) {
			devTest(`shows at ${url} an edit of ${name}`, async ({ page, edit }) => {
				await page.goto('/finished/');
				await hydrated(page);
				await page.goto(url);
				await hydrated(page);

				await edit(file, from, to);

				await expect(page.locator(selector)).toBeVisible();
				await hydrated(page);
				await expectCounter(page, 'framed-counter', 0);
			});
		}
	}

	devTest('shows an edit of a module that the Page and a script of it read', async ({ page, edit }) => {
		await page.goto('/shared-text/');
		await hydrated(page);
		await expect(page.locator('html')).toHaveAttribute('data-shared-text', 'Shared');

		await edit('lib/shared-text.ts', "'Shared'", "'Edited'");

		await expect(page.locator('h1')).toHaveText('Edited');
		await expect(page.locator('html')).toHaveAttribute('data-shared-text', 'Edited');
	});

	devTest('recovers once a module that did not compile is fixed', async ({ page, edit }) => {
		await page.goto('/finished/');
		await hydrated(page);

		await edit('components/report.solid.tsx', '<h1>', '<h1 <');
		await edit('components/report.solid.tsx', '<h1 <', '<h1 data-fixed>');

		await expect(page.locator('h1[data-fixed]')).toBeVisible();
		await hydrated(page);
		await expectCounter(page, 'page-counter', 3);
	});

	devTest('refreshes a declared island in a Solid Layout', async ({ page, edit }) => {
		await page.goto('/declared/');
		await expect(rootOf(page, 'load-in-layout')).toHaveAttribute('data-eco-hydrated');

		await edit('components/load-island.solid.tsx', '<p>', '<p data-edited>');

		await expect(page.locator('p[data-edited]')).toBeVisible();
		await expectCounter(page, 'load-in-layout', 0);
	});

	devTest('shows an edit of an island that still waits', async ({ page, edit }) => {
		const reports = collectReports(page);
		await page.goto('/waiting/');
		await expect(rootOf(page, 'interaction')).not.toHaveAttribute('data-eco-hydrated');

		await edit('components/interaction-island.solid.tsx', '<p>', '<p data-edited>');

		await expect(page.locator('p[data-edited]')).toBeVisible();
		await page.getByTestId('interaction').click();
		await expect(page.getByTestId('interaction')).toHaveText('interaction: 1');
		expect(reports).toEqual([]);
	});
});
