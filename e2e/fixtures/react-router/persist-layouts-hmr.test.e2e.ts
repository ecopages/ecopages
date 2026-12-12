import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '../../app-fixture';
import { trackRuntimeErrors } from '../../utils/runtime-error-tracker';
import { gotoAndWait, waitForNavigationOwner } from '../../utils/test-helpers';
import { registerLayoutPersistenceTests } from './layout-persistence.e2e-shared';

test.describe('React Router Persist Layouts - Dev', () => {
	registerLayoutPersistenceTests(test);
});

function patchDocsHeading(content: string, suffix: string) {
	return content.replace('<h1>Documentation</h1>', `<h1>Documentation ${suffix}</h1>`);
}

function patchLayoutMdxLabel(content: string, suffix: string) {
	return content.replace(
		"{ href: '/docs/mdx-docs-1', label: 'MDX Docs 1' }",
		"{ href: '/docs/mdx-docs-1', label: 'MDX Docs 1 " + suffix + "' }",
	);
}

function patchLayoutSidebarLinkLabel(content: string, suffix: string) {
	return content.replace('{children}', `{children} ${suffix}`);
}

function restoreFixtureFile(filePath: string, originalContent: string, options?: { force?: boolean }) {
	const currentContent = fs.readFileSync(filePath, 'utf-8');
	if (options?.force || currentContent !== originalContent) {
		fs.writeFileSync(filePath, originalContent, 'utf-8');
	}
}

type SharedLayoutClientProbeState = {
	initializedAt: string;
	initCount: number;
	lastPathname: string;
	visitedPathnames: string[];
};

async function getSharedLayoutClientProbeState(
	page: import('@playwright/test').Page,
): Promise<SharedLayoutClientProbeState> {
	const probe = page.locator('html[data-e2e-shared-layout-probe]');
	await expect(probe).toHaveCount(1);
	return JSON.parse(
		(await probe.getAttribute('data-e2e-shared-layout-probe')) as string,
	) as SharedLayoutClientProbeState;
}

test.describe('React Router Persist Layouts - Dev HMR', () => {
	let docsPageFile: string;
	let docsLayoutFile: string;
	let docsLayoutSidebarLinkFile: string;
	let baseLayoutFile: string;
	let originalBaseLayout: string;
	let originalDocsPage: string;
	let originalDocsLayout: string;
	let originalDocsLayoutSidebarLink: string;
	let runtimeErrorTracker: ReturnType<typeof trackRuntimeErrors>;

	test.describe.configure({ mode: 'serial' });

	test.beforeAll(({ app }) => {
		docsPageFile = path.join(app.dir, 'src/pages/docs/index.tsx');
		docsLayoutFile = path.join(app.dir, 'src/layouts/docs-layout.tsx');
		docsLayoutSidebarLinkFile = path.join(app.dir, 'src/layouts/docs-layout-sidebar-link.tsx');
		originalDocsPage = fs.readFileSync(docsPageFile, 'utf-8');
		originalDocsLayout = fs.readFileSync(docsLayoutFile, 'utf-8');
		originalDocsLayoutSidebarLink = fs.readFileSync(docsLayoutSidebarLinkFile, 'utf-8');
		baseLayoutFile = path.join(app.dir, 'src/layouts/base-layout.tsx');
		originalBaseLayout = fs.readFileSync(baseLayoutFile, 'utf-8');
	});

	function restoreAllFixtureFiles(options?: { force?: boolean }) {
		restoreFixtureFile(docsPageFile, originalDocsPage, options);
		restoreFixtureFile(docsLayoutFile, originalDocsLayout, options);
		restoreFixtureFile(docsLayoutSidebarLinkFile, originalDocsLayoutSidebarLink, options);
		restoreFixtureFile(baseLayoutFile, originalBaseLayout, options);
	}

	/**
	 * Restores fixtures and waits for the clean nav label. Soft
	 * `toContainText('MDX Docs 1')` still matches polluted labels like
	 * `MDX Docs 1 (updated)` left over from a previous serial HMR test.
	 */
	async function gotoWithCleanDocsLayout(page: import('@playwright/test').Page, pathname: string) {
		restoreAllFixtureFiles({ force: true });
		await gotoAndWait(page, pathname);
		await expect(page.locator('[data-testid="docs-layout"]')).toBeVisible();
		await expect(page.getByRole('link', { name: 'MDX Docs 1', exact: true })).toBeVisible({
			timeout: 15000,
		});
	}

	test.beforeEach(({ page }) => {
		runtimeErrorTracker = trackRuntimeErrors(page);
	});

	test.afterEach(async () => {
		restoreAllFixtureFiles();
		await new Promise((resolve) => setTimeout(resolve, 50));

		runtimeErrorTracker.assertClean();
	});

	test.afterAll(() => {
		restoreAllFixtureFiles();
	});

	test('HMR refreshes page content with persist layouts enabled', async ({ page }) => {
		await gotoAndWait(page, '/docs');

		await expect(page.locator('[data-testid="docs-layout"]')).toBeVisible();
		await expect(page.locator('h1')).toHaveText('Documentation');

		const updated = patchDocsHeading(originalDocsPage, '(updated)');
		fs.writeFileSync(docsPageFile, updated, 'utf-8');

		await expect(page.locator('h1')).toHaveText('Documentation (updated)', { timeout: 10000 });

		await expect(page.locator('[data-testid="docs-layout"]')).toBeVisible();
	});

	test('same-layout navigation does not reinitialize shared React layout client modules', async ({ page }) => {
		const initLogs: string[] = [];

		page.on('console', (message) => {
			const text = message.text();
			if (text.includes('[e2e-react-layout-chunk:init]')) {
				initLogs.push(text);
			}
		});

		await gotoAndWait(page, '/');
		await expect(page.locator('[data-testid="base-layout"]')).toBeVisible();

		const initialState = await getSharedLayoutClientProbeState(page);

		expect(initialState.initCount).toBe(1);
		expect(initialState.lastPathname).toBe('/');
		expect(initialState.visitedPathnames).toEqual(['/']);
		expect(initLogs).toHaveLength(1);

		await page.click('[data-testid="link-about"]');
		await page.waitForURL('**/about/');
		await expect(page.locator('[data-testid="about-page"]')).toBeVisible();

		const nextState = await getSharedLayoutClientProbeState(page);

		expect(nextState.initializedAt).toBe(initialState.initializedAt);
		expect(nextState.initCount).toBe(1);
		expect(nextState.lastPathname).toBe('/');
		expect(nextState.visitedPathnames).toEqual(['/']);
		expect(initLogs).toHaveLength(1);
	});

	test('HMR updates layout while MDX page is active (persist layouts enabled)', async ({ page }) => {
		await gotoWithCleanDocsLayout(page, '/docs/mdx-docs-1');

		const updatedLayout = patchLayoutMdxLabel(originalDocsLayout, '(updated)');
		fs.writeFileSync(docsLayoutFile, updatedLayout, 'utf-8');

		await expect(page.getByRole('link', { name: 'MDX Docs 1 (updated)', exact: true })).toBeVisible({
			timeout: 10000,
		});

		await expect(page.locator('[data-testid="docs-layout"]')).toBeVisible();
	});

	test('HMR updates layout while TSX page is active (persist layouts enabled)', async ({ page }) => {
		await gotoWithCleanDocsLayout(page, '/docs');

		const updatedLayout = patchLayoutMdxLabel(originalDocsLayout, '(tsx-updated)');
		fs.writeFileSync(docsLayoutFile, updatedLayout, 'utf-8');

		await expect(page.getByRole('link', { name: 'MDX Docs 1 (tsx-updated)', exact: true })).toBeVisible({
			timeout: 10000,
		});

		await expect(page.locator('[data-testid="docs-layout"]')).toBeVisible();
	});

	test('HMR updates a component imported by the active layout (persist layouts enabled)', async ({ page }) => {
		await gotoWithCleanDocsLayout(page, '/docs');

		const updatedSidebarLink = patchLayoutSidebarLinkLabel(originalDocsLayoutSidebarLink, '(component-updated)');
		fs.writeFileSync(docsLayoutSidebarLinkFile, updatedSidebarLink, 'utf-8');

		await expect(page.getByRole('link', { name: 'MDX Docs 1 (component-updated)', exact: true })).toBeVisible({
			timeout: 10000,
		});

		await expect(page.locator('[data-testid="docs-layout"]')).toBeVisible();
	});

	test('HMR updates an eco.layout() layout (persist layouts enabled)', async ({ page }) => {
		restoreAllFixtureFiles({ force: true });
		await gotoAndWait(page, '/');
		await expect(page.getByTestId('base-layout')).toBeVisible();

		fs.writeFileSync(
			baseLayoutFile,
			originalBaseLayout.replace(
				'{children}',
				'{children}\n\t\t\t\t<p data-testid="base-layout-hmr">updated</p>',
			),
			'utf-8',
		);

		await expect(page.getByTestId('base-layout-hmr')).toHaveText('updated', { timeout: 10000 });
	});

	/**
	 * @remarks
	 * The edited layout is not on the index page, so the server answers the edit with an `update` of the layout whose
	 * fallback is the update of the Pages that use it, which the router applies with its cache cleared. The back
	 * traversal waits for that update: earlier, it lands before the update and renders the cached `/docs`. The wait is
	 * for an update newer than the batch the page last heard before the edit, since the restore of the fixture files
	 * that opens the test sends its own update of the same layout.
	 */
	test('navigating back after a layout edit renders the edited layout', async ({ page }) => {
		const layoutUpdates: { batch: number }[] = [];
		let latestBatch = 0;
		page.on('websocket', (socket) =>
			socket.on('framereceived', (frame) => {
				const event = JSON.parse(String(frame.payload)) as { type?: string; path?: string; batch?: number };
				latestBatch = Math.max(latestBatch, event.batch ?? 0);
				if (event.type === 'update' && event.path?.endsWith('/layouts/docs-layout.tsx')) {
					layoutUpdates.push({ batch: event.batch ?? 0 });
				}
			}),
		);
		await gotoWithCleanDocsLayout(page, '/docs');
		await page.getByRole('link', { name: '← Back to Home' }).click();
		await page.waitForURL('**/');
		await expect(page.getByTestId('index-page')).toBeVisible();

		const batchBeforeEdit = latestBatch;
		fs.writeFileSync(docsLayoutFile, patchLayoutMdxLabel(originalDocsLayout, '(edited away)'), 'utf-8');
		await expect.poll(() => layoutUpdates.some((update) => update.batch > batchBeforeEdit)).toBe(true);
		await expect(page.getByTestId('index-page')).toBeVisible();
		await waitForNavigationOwner(page, 'react-router');

		await page.goBack();
		await page.waitForURL('**/docs/');
		await expect(page.getByRole('link', { name: 'MDX Docs 1 (edited away)', exact: true })).toBeVisible({
			timeout: 10000,
		});
	});
});

test.describe('React Fast Refresh in a React Page with react-router @hmr', () => {
	const CLICKER_FILE = 'src/components/clicker.tsx';
	let clickerFile = '';
	let original = '';

	test.beforeAll(({ app }) => {
		clickerFile = path.join(app.dir, CLICKER_FILE);
		original = fs.readFileSync(clickerFile, 'utf-8');
	});

	test.afterEach(async ({ page }) => {
		if (fs.readFileSync(clickerFile, 'utf-8') === original) return;
		fs.writeFileSync(clickerFile, original, 'utf-8');
		await expect(page.getByTestId('clicker')).toHaveText(/^Clicks \d+$/u, { timeout: 15_000 });
	});

	test('applies an edit to a component in place, keeps its state, and keeps the router working', async ({ page }) => {
		await gotoAndWait(page, '/');
		await waitForNavigationOwner(page, 'react-router');
		const button = page.getByTestId('clicker');
		await button.click();
		await button.click();
		await expect(button).toHaveText('Clicks 2');
		await page.evaluate(() => {
			(window as Window & { __beforeEdit__?: boolean }).__beforeEdit__ = true;
		});

		fs.writeFileSync(clickerFile, original.replace("'Clicks'", "'Taps'"), 'utf-8');

		await expect(button).toHaveText('Taps 2', { timeout: 15_000 });
		await page.click('[data-testid="link-about"]');
		await expect(page.locator('[data-testid="about-page"]')).toBeVisible();
		expect(await page.evaluate(() => (window as Window & { __beforeEdit__?: boolean }).__beforeEdit__)).toBe(true);
		await page.goBack();
		await expect(page.getByTestId('clicker')).toHaveText(/^Taps \d+$/u);
	});

	test('applies the fix of a component that threw while rendering, with no reload, and keeps the router working', async ({
		page,
	}) => {
		await gotoAndWait(page, '/');
		await waitForNavigationOwner(page, 'react-router');
		const button = page.getByTestId('clicker');
		await button.click();
		await expect(button).toHaveText('Clicks 1');
		await page.evaluate(() => {
			(window as Window & { __beforeEdit__?: boolean }).__beforeEdit__ = true;
		});

		fs.writeFileSync(
			clickerFile,
			original.replace(
				'const [clicks, setClicks] = useState(0);',
				"const [clicks, setClicks] = useState(0);\n\tif (clicks >= 0) throw new Error('render failed');",
			),
			'utf-8',
		);
		await expect(button).toHaveText('Clicks 0', { timeout: 15_000 });
		fs.writeFileSync(clickerFile, original.replace("'Clicks'", "'Taps'"), 'utf-8');

		await expect(button).toHaveText('Taps 0', { timeout: 15_000 });
		await button.click();
		await expect(button).toHaveText('Taps 1');
		await waitForNavigationOwner(page, 'react-router');
		await page.click('[data-testid="link-about"]');
		await expect(page.locator('[data-testid="about-page"]')).toBeVisible();
		expect(await page.evaluate(() => (window as Window & { __beforeEdit__?: boolean }).__beforeEdit__)).toBe(true);
		await page.goBack();
		await expect(page.getByTestId('clicker')).toHaveText(/^Taps \d+$/u);
	});
});
