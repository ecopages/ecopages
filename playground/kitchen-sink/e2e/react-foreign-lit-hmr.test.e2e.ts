import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '../../../e2e/app-fixture';
import { trackHmrBatches } from '../../../e2e/utils/hmr';
import {
	assertCounterInteractivity,
	gotoPath,
	HMR_MUTATION_ASSERT_TIMEOUT_MS,
	startEcopagesHmrConnectionWatch,
	trackRuntimeErrors,
	watchForDocumentReload,
} from './helpers';

const PAGE_FILE = 'src/pages/react-content.mdx';
const COMPONENT_FILE = 'src/components/lit-counter.lit.tsx';

test.describe('React MDX Page with a foreign Lit Component HMR @hmr', () => {
	let pageFile = '';
	let original = '';
	let componentFile = '';
	let originalComponent = '';
	let saveAndAwaitBatch: ReturnType<typeof trackHmrBatches>;

	test.beforeAll(({ app }) => {
		pageFile = path.join(app.dir, PAGE_FILE);
		original = fs.readFileSync(pageFile, 'utf-8');
		componentFile = path.join(app.dir, COMPONENT_FILE);
		originalComponent = fs.readFileSync(componentFile, 'utf-8');
	});

	test.beforeEach(({ page }) => {
		saveAndAwaitBatch = trackHmrBatches(page);
	});

	/** @remarks The worker's tests share one server, so the restore must not reach the page of the next test. */
	test.afterEach(() =>
		saveAndAwaitBatch([
			[pageFile, original],
			[componentFile, originalComponent],
		]),
	);

	test('renders the edited props of the foreign Lit Component without a reload', async ({ page }) => {
		const runtime = trackRuntimeErrors(page);
		const hmrReady = startEcopagesHmrConnectionWatch(page);
		await gotoPath(page, '/react-content');
		await hmrReady;
		await page.locator('body[data-eco-hydrated]').waitFor({ state: 'attached', timeout: 10_000 });
		const expectNoReload = await watchForDocumentReload(page);

		fs.writeFileSync(
			pageFile,
			original
				.replace('# React MDX', '# React MDX [hmr]')
				.replace('<LitCounter count={1} />', '<LitCounter count={5} />'),
			'utf-8',
		);

		await expect(page.getByRole('heading', { name: 'React MDX [hmr]' })).toBeVisible({
			timeout: HMR_MUTATION_ASSERT_TIMEOUT_MS,
		});
		await assertCounterInteractivity(page.getByTestId('page-react-content'), { kita: false, lit: '5' });
		await expectNoReload();
		runtime.assertClean();
	});

	/**
	 * React's island takes the Lit Component from its stub module and never imports `lit-counter.lit.tsx`, so this
	 * checks that an edit of that file still reaches the open React Page.
	 */
	test('renders an edit of the foreign Lit Component file on the open React Page', async ({ page }) => {
		const runtime = trackRuntimeErrors(page);
		const hmrReady = startEcopagesHmrConnectionWatch(page);
		await gotoPath(page, '/react-content');
		await hmrReady;
		await page.locator('body[data-eco-hydrated]').waitFor({ state: 'attached', timeout: 10_000 });

		fs.writeFileSync(
			componentFile,
			originalComponent.replace('data-counter-kind="lit"', 'data-counter-kind="lit" data-hmr-edit="1"'),
			'utf-8',
		);

		await expect(page.locator('[data-testid="page-react-content"] lit-counter[data-hmr-edit="1"]')).toBeAttached({
			timeout: HMR_MUTATION_ASSERT_TIMEOUT_MS,
		});
		await assertCounterInteractivity(page.getByTestId('page-react-content'), { kita: false, lit: '1' });
		runtime.assertClean();
	});
});
