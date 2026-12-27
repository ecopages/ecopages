import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from '../../app-fixture';
import { watchForDocumentReload } from '../../utils/document-reload';
import { trackHmrBatches, waitForHmrConnected } from '../../utils/hmr';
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

/** Loads `pathname` and waits until the page can hear an edit and react-router handles its links. */
async function openPage(page: Page, pathname: string) {
	const connected = waitForHmrConnected(page);
	await gotoAndWait(page, pathname);
	await connected;
	await waitForNavigationOwner(page, 'react-router');
}

type SharedLayoutClientProbeState = {
	initializedAt: string;
	initCount: number;
	lastPathname: string;
	visitedPathnames: string[];
};

async function getSharedLayoutClientProbeState(page: Page): Promise<SharedLayoutClientProbeState> {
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
	let htmlTemplateFile: string;
	let originalHtmlTemplate: string;
	let originalBaseLayout: string;
	let originalDocsPage: string;
	let originalDocsLayout: string;
	let originalDocsLayoutSidebarLink: string;
	let runtimeErrorTracker: ReturnType<typeof trackRuntimeErrors>;
	let saveAndAwaitBatch: ReturnType<typeof trackHmrBatches>;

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
		htmlTemplateFile = path.join(app.dir, 'src/includes/html.tsx');
		originalHtmlTemplate = fs.readFileSync(htmlTemplateFile, 'utf-8');
	});

	/**
	 * Opens a docs page and checks the exact label of the link the tests edit, since `MDX Docs 1` is also part of an
	 * edited label such as `MDX Docs 1 (updated)`.
	 */
	async function openDocsPage(page: Page, pathname: string) {
		await openPage(page, pathname);
		await expect(page.locator('[data-testid="docs-layout"]')).toBeVisible();
		await expect(page.getByRole('link', { name: 'MDX Docs 1', exact: true })).toBeVisible();
	}

	test.beforeEach(({ page }) => {
		runtimeErrorTracker = trackRuntimeErrors(page);
		saveAndAwaitBatch = trackHmrBatches(page);
	});

	/**
	 * @remarks
	 * The page of the next test must not load before the dev server took the restore: it would name module versions
	 * the restore retires, and reload to recover while that test clicks.
	 */
	test.afterEach(async () => {
		await saveAndAwaitBatch([
			[docsPageFile, originalDocsPage],
			[docsLayoutFile, originalDocsLayout],
			[docsLayoutSidebarLinkFile, originalDocsLayoutSidebarLink],
			[baseLayoutFile, originalBaseLayout],
			[htmlTemplateFile, originalHtmlTemplate],
		]);

		runtimeErrorTracker.assertClean();
	});

	test('HMR refreshes page content with persist layouts enabled', async ({ page }) => {
		await openDocsPage(page, '/docs');
		await expect(page.locator('h1')).toHaveText('Documentation');

		const updated = patchDocsHeading(originalDocsPage, '(updated)');
		fs.writeFileSync(docsPageFile, updated, 'utf-8');

		await expect(page.locator('h1')).toHaveText('Documentation (updated)', { timeout: 10000 });

		await expect(page.locator('[data-testid="docs-layout"]')).toBeVisible();
	});

	test('shows an edit to the HTML template around the page', async ({ page }) => {
		await openDocsPage(page, '/docs');

		fs.writeFileSync(
			htmlTemplateFile,
			originalHtmlTemplate.replace('<body>', '<body data-template="edited">'),
			'utf-8',
		);

		await expect(page.locator('body[data-template="edited"]')).toHaveCount(1, { timeout: 10_000 });
		await expect(page.locator('[data-testid="docs-layout"]')).toBeVisible();
	});

	test('shows the page again once the error it failed with is fixed', async ({ page }) => {
		await openDocsPage(page, '/docs');

		const errorPageConnected = waitForHmrConnected(page);
		fs.writeFileSync(
			docsPageFile,
			originalDocsPage.replace(
				'const queryClient = useQueryClient();',
				"if (Boolean(true)) throw new Error('page failed');\n\t\tconst queryClient = useQueryClient();",
			),
			'utf-8',
		);
		await expect(page.getByRole('heading', { name: '500 - Internal Server Error' })).toBeVisible({
			timeout: 10_000,
		});
		await errorPageConnected;
		fs.writeFileSync(docsPageFile, patchDocsHeading(originalDocsPage, '(fixed)'), 'utf-8');

		await expect(page.locator('h1')).toHaveText('Documentation (fixed)', { timeout: 10_000 });
	});

	test('same-layout navigation does not reinitialize shared React layout client modules', async ({ page }) => {
		const initLogs: string[] = [];

		page.on('console', (message) => {
			const text = message.text();
			if (text.includes('[e2e-react-layout-chunk:init]')) {
				initLogs.push(text);
			}
		});

		await openPage(page, '/');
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
		await openDocsPage(page, '/docs/mdx-docs-1');

		const updatedLayout = patchLayoutMdxLabel(originalDocsLayout, '(updated)');
		fs.writeFileSync(docsLayoutFile, updatedLayout, 'utf-8');

		await expect(page.getByRole('link', { name: 'MDX Docs 1 (updated)', exact: true })).toBeVisible({
			timeout: 10000,
		});

		await expect(page.locator('[data-testid="docs-layout"]')).toBeVisible();
	});

	test('HMR updates layout while TSX page is active (persist layouts enabled)', async ({ page }) => {
		await openDocsPage(page, '/docs');

		const updatedLayout = patchLayoutMdxLabel(originalDocsLayout, '(tsx-updated)');
		fs.writeFileSync(docsLayoutFile, updatedLayout, 'utf-8');

		await expect(page.getByRole('link', { name: 'MDX Docs 1 (tsx-updated)', exact: true })).toBeVisible({
			timeout: 10000,
		});

		await expect(page.locator('[data-testid="docs-layout"]')).toBeVisible();
	});

	test('HMR updates a component imported by the active layout (persist layouts enabled)', async ({ page }) => {
		await openDocsPage(page, '/docs');

		const updatedSidebarLink = patchLayoutSidebarLinkLabel(originalDocsLayoutSidebarLink, '(component-updated)');
		fs.writeFileSync(docsLayoutSidebarLinkFile, updatedSidebarLink, 'utf-8');

		await expect(page.getByRole('link', { name: 'MDX Docs 1 (component-updated)', exact: true })).toBeVisible({
			timeout: 10000,
		});

		await expect(page.locator('[data-testid="docs-layout"]')).toBeVisible();
	});

	test('HMR updates an eco.layout() layout (persist layouts enabled)', async ({ page }) => {
		await openPage(page, '/');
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
	 * traversal waits for that update: earlier, it lands before the update and renders the cached `/docs`.
	 */
	test('navigating back after a layout edit renders the edited layout', async ({ page }) => {
		await openDocsPage(page, '/docs');
		await page.getByRole('link', { name: '← Back to Home' }).click();
		await expect(page).toHaveURL((url) => url.pathname === '/');
		await expect(page.getByTestId('index-page')).toBeVisible();

		await saveAndAwaitBatch([[docsLayoutFile, patchLayoutMdxLabel(originalDocsLayout, '(edited away)')]]);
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
	let saveAndAwaitBatch: ReturnType<typeof trackHmrBatches>;

	test.beforeAll(({ app }) => {
		clickerFile = path.join(app.dir, CLICKER_FILE);
		original = fs.readFileSync(clickerFile, 'utf-8');
	});

	test.beforeEach(({ page }) => {
		saveAndAwaitBatch = trackHmrBatches(page);
	});

	test.afterEach(async ({ page }) => {
		await saveAndAwaitBatch([[clickerFile, original]]);
		await expect(page.getByTestId('clicker')).toHaveText(/^Clicks \d+$/u, { timeout: 15_000 });
	});

	test('applies an edit to a component in place, keeps its state, and keeps the router working', async ({ page }) => {
		await openPage(page, '/');
		const button = page.getByTestId('clicker');
		await button.click();
		await button.click();
		await expect(button).toHaveText('Clicks 2');
		const expectNoReload = await watchForDocumentReload(page);

		fs.writeFileSync(clickerFile, original.replace("'Clicks'", "'Taps'"), 'utf-8');

		await expect(button).toHaveText('Taps 2', { timeout: 15_000 });
		await page.click('[data-testid="link-about"]');
		await expect(page.locator('[data-testid="about-page"]')).toBeVisible();
		await expectNoReload();
		await page.goBack();
		await expect(page.getByTestId('clicker')).toHaveText(/^Taps \d+$/u);
	});

	test('applies the fix of a component that threw while rendering, with no reload, and keeps the router working', async ({
		page,
	}) => {
		await openPage(page, '/');
		const button = page.getByTestId('clicker');
		await button.click();
		await expect(button).toHaveText('Clicks 1');
		const expectNoReload = await watchForDocumentReload(page);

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
		await expectNoReload();
		await page.goBack();
		await expect(page.getByTestId('clicker')).toHaveText(/^Taps \d+$/u);
	});
});
