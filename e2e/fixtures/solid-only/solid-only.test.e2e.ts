import { expect, test } from '../../app-fixture.ts';
import { collectReports } from '../../utils/client-reports.ts';
import { watchCspViolations } from '../../utils/csp-violations.ts';

test('hydrates a Page behind middleware in an app where Solid renders the whole document', async ({ page }) => {
	const reports = collectReports(page);
	const readViolations = await watchCspViolations(page);

	const response = await page.goto('/');
	const visit = /data-testid="?visit"?[^>]*>(?:<!--.*?-->)?([\w-]{36})/.exec(await response!.text())![1]!;

	await expect(page).toHaveTitle('Solid & only');
	await expect(page.locator('eco-solid-root[data-eco-hydrated]')).toHaveCount(1);
	await expect(page.getByTestId('visit')).toHaveText(visit);
	await expect(page.getByTestId('late')).toHaveText('from server');
	await page.getByTestId('count').click();
	await expect(page.getByTestId('count')).toHaveText('count: 1');
	await page.getByTestId('layout-count').click();
	await expect(page.getByTestId('layout-count')).toHaveText('layout-count: 1');
	expect(await readViolations()).toEqual([]);
	expect(reports).toEqual([]);
});

test('hydrates a component a workspace package ships uncompiled, without its server code', async ({ page }) => {
	const reports = collectReports(page);
	const scripts: Promise<string>[] = [];
	page.on('response', (response) => {
		if (response.request().resourceType() === 'script') scripts.push(response.text());
	});

	await page.goto('/');
	await expect(page.locator('eco-solid-root[data-eco-hydrated]')).toHaveCount(1);

	await expect(page.getByTestId('note-length')).toHaveText('27');
	await page.getByTestId('kit-meter').click();
	await expect(page.getByTestId('kit-meter')).toHaveText('kit-meter: 1');
	const code = (await Promise.all(scripts)).join('\n');
	expect(code).toContain('kit-meter');
	expect(code).not.toContain('only-on-the-server');
	expect(reports).toEqual([]);
});

test('renders and hydrates an MDX Page with its Layout, HTML/SVG attributes, and embedded Solid counter', async ({
	page,
}) => {
	const reports = collectReports(page);

	await page.goto('/guide/');
	await expect(page).toHaveTitle('Solid MDX Guide');
	await expect(page.locator('eco-solid-root[data-eco-hydrated]')).toHaveCount(1);

	await expect(page.getByRole('heading', { level: 1, name: 'Solid MDX Guide' })).toBeVisible();
	await expect(page.getByTestId('mdx-attrs')).toHaveAttribute('class', 'mdx-panel');
	await expect(page.getByTestId('mdx-attrs')).toHaveAttribute('tabindex', '0');
	await expect(page.getByTestId('mdx-svg')).toHaveAttribute('viewBox', '0 0 12 12');
	await expect(page.getByTestId('mdx-svg').locator('path')).toHaveAttribute('stroke-width', '2');

	await page.getByTestId('mdx-counter').click();
	await expect(page.getByTestId('mdx-counter')).toHaveText('mdx-counter: 1');
	await page.getByTestId('layout-count').click();
	await expect(page.getByTestId('layout-count')).toHaveText('layout-count: 1');
	expect(reports).toEqual([]);
});

test('renders and hydrates an imported MDX component with custom interactive components overrides', async ({
	page,
}) => {
	const reports = collectReports(page);

	await page.goto('/mdx-overrides/');
	await expect(page).toHaveTitle('MDX Overrides');
	await expect(page.locator('eco-solid-root[data-eco-hydrated]')).toHaveCount(1);

	await expect(page.getByTestId('override-wrapper')).toBeVisible();
	await expect(page.getByTestId('override-heading')).toHaveText('Imported Note (0)');
	await page.getByTestId('override-heading').click();
	await expect(page.getByTestId('override-heading')).toHaveText('Imported Note (1)');

	await page.getByTestId('note-counter').click();
	await expect(page.getByTestId('note-counter')).toHaveText('note-counter: 1');
	expect(reports).toEqual([]);
});

test('navigates between Pages without another client router, and keeps the Layout', async ({ page }) => {
	const reports = collectReports(page);
	await page.goto('/guide/');
	await expect(page.locator('eco-solid-root[data-eco-hydrated]')).toHaveCount(1);
	await page.getByTestId('layout-count').click();

	for (const [path, testId] of [
		['/mdx-overrides/', 'note-counter'],
		['/guide/', 'mdx-counter'],
	] as const) {
		await page.evaluate((href) => {
			const link = document.createElement('a');
			link.href = href;
			document.body.append(link);
			link.click();
			link.remove();
		}, path);
		await expect(page).toHaveURL(path);
		await page.getByTestId(testId).click();
		await expect(page.getByTestId(testId)).toHaveText(`${testId}: 1`);
		await expect(page.getByTestId('layout-count')).toHaveText('layout-count: 1');
	}
	await page.goBack();
	await expect(page.getByTestId('note-counter')).toHaveText('note-counter: 0');
	expect(reports).toEqual([]);
});
