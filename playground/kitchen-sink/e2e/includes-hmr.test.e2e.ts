import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '../../../e2e/app-fixture';
import { trackHmrBatches } from '../../../e2e/utils/hmr';
import {
	createHmrPhaseTimer,
	startEcopagesHmrConnectionWatch,
	gotoPath,
	trackRuntimeErrors,
	watchForDocumentReload,
	HMR_MUTATION_ASSERT_TIMEOUT_MS,
} from './test-support';

const SEO_SUFFIX = '[include-hmr]';
const EXPLICIT_TEAM_SUFFIX = '[explicit-route-hmr]';

function patchSeoTitle(content: string, suffix: string) {
	return content.replace('<title safe>{title}</title>', `<title safe>{\`${'${title}'} ${suffix}\`}</title>`);
}

function patchExplicitRouteHeading(content: string, suffix: string) {
	return content.replace('>Explicit route</h1>', `>Explicit route ${suffix}</h1>`);
}

test('the reload check of the HMR tests fails after a real reload @hmr', async ({ page }) => {
	await gotoPath(page, '/docs');
	await page.waitForLoadState('load');
	const expectNoReload = await watchForDocumentReload(page);
	await expectNoReload();

	const reloaded = page.waitForEvent('load');
	await page.evaluate(() => {
		setTimeout(() => location.reload());
	});
	await reloaded;

	await expect(expectNoReload()).rejects.toThrow('without a full document reload');
});

test.describe('Source mutation HMR @hmr', () => {
	let originalSeoInclude = '';
	let seoIncludeFile = '';
	let originalExplicitTeamView = '';
	let explicitTeamViewFile = '';
	let saveAndAwaitBatch: ReturnType<typeof trackHmrBatches>;

	test.describe.configure({ mode: 'serial' });

	test.beforeAll(({ app }) => {
		seoIncludeFile = path.join(app.dir, 'src/includes/seo.kita.tsx');
		explicitTeamViewFile = path.join(app.dir, 'src/views/explicit-team-view.kita.tsx');
		originalSeoInclude = fs.readFileSync(seoIncludeFile, 'utf-8');
		originalExplicitTeamView = fs.readFileSync(explicitTeamViewFile, 'utf-8');
	});

	test.beforeEach(({ page }) => {
		saveAndAwaitBatch = trackHmrBatches(page);
	});

	/** @remarks The worker's tests share one server, so the restore must not reach the page of the next test. */
	test.afterEach(() =>
		saveAndAwaitBatch([
			[seoIncludeFile, originalSeoInclude],
			[explicitTeamViewFile, originalExplicitTeamView],
		]),
	);

	test('refreshes the current page when a shared include template changes', async ({ page }, testInfo) => {
		const timer = createHmrPhaseTimer(`${testInfo.project.name} :: include template`);
		const runtime = trackRuntimeErrors(page);
		const hmrReady = startEcopagesHmrConnectionWatch(page);

		await gotoPath(page, '/docs');
		timer.mark('navigation-ready');
		await hmrReady;
		timer.mark('hmr-connected');
		await expect(page.getByTestId('page-docs')).toBeVisible();
		await expect(page).toHaveTitle(/^Ecopages(?! \[include-hmr\])/);
		const initialTitle = await page.title();
		const expectNoReload = await watchForDocumentReload(page);

		fs.writeFileSync(seoIncludeFile, patchSeoTitle(originalSeoInclude, SEO_SUFFIX), 'utf-8');
		timer.mark('mutation-applied');
		await expect(page).toHaveTitle(`${initialTitle} ${SEO_SUFFIX}`, { timeout: HMR_MUTATION_ASSERT_TIMEOUT_MS });
		timer.mark('title-updated');
		await expectNoReload();

		runtime.assertClean();
	});

	test('refreshes an explicit route when its view module changes', async ({ page }, testInfo) => {
		const timer = createHmrPhaseTimer(`${testInfo.project.name} :: explicit route view`);
		const runtime = trackRuntimeErrors(page);
		const hmrReady = startEcopagesHmrConnectionWatch(page);

		await gotoPath(page, '/explicit/team');
		timer.mark('navigation-ready');
		await hmrReady;
		timer.mark('hmr-connected');
		await expect(page.getByRole('heading', { name: 'Explicit route' })).toBeVisible();
		const expectNoReload = await watchForDocumentReload(page);

		fs.writeFileSync(
			explicitTeamViewFile,
			patchExplicitRouteHeading(originalExplicitTeamView, EXPLICIT_TEAM_SUFFIX),
			'utf-8',
		);
		timer.mark('mutation-applied');
		await expect(page.getByRole('heading', { name: `Explicit route ${EXPLICIT_TEAM_SUFFIX}` })).toBeVisible({
			timeout: HMR_MUTATION_ASSERT_TIMEOUT_MS,
		});
		timer.mark('heading-updated');
		await expectNoReload();

		runtime.assertClean();
	});
});
