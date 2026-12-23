import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '../../../e2e/app-fixture';
import { trackHmrBatches } from '../../../e2e/utils/hmr';
import { HMR_MUTATION_ASSERT_TIMEOUT_MS } from './helpers';
import { expectNoGlobalChannels, readAddedNames, visitPageSurface } from './page-surface-tests';

const ISLAND_FILE = 'src/components/react-counter.react.tsx';

test.describe('Page surface in development @hmr', () => {
	let islandFile = '';
	let original = '';
	let saveAndAwaitBatch: ReturnType<typeof trackHmrBatches>;

	test.beforeAll(({ app }) => {
		islandFile = path.join(app.dir, ISLAND_FILE);
		original = fs.readFileSync(islandFile, 'utf-8');
	});

	test.beforeEach(({ page }) => {
		saveAndAwaitBatch = trackHmrBatches(page);
	});

	/** @remarks The worker's tests share one server, so the restore must not reach the page of the next test. */
	test.afterEach(() => saveAndAwaitBatch([[islandFile, original]]));

	test('adds nothing to window or document beyond the allow-list while a React Island is saved', async ({ page }) => {
		const added = await visitPageSurface(page, async () => {
			fs.writeFileSync(
				islandFile,
				original.replace('data-counter-kind="react"', 'data-counter-kind="react-saved"'),
				'utf-8',
			);
			await expect(page.locator('[data-react-counter]').first()).toHaveAttribute(
				'data-counter-kind',
				'react-saved',
				{
					timeout: HMR_MUTATION_ASSERT_TIMEOUT_MS,
				},
			);
		});

		expectNoGlobalChannels(added);
	});

	test('reports a removed channel that a script reintroduces, though the toolbar has an element of that id', async ({
		page,
	}) => {
		expectNoGlobalChannels(await visitPageSurface(page));
		await expect(page.locator('#__ECO_DEV_NAV_TELEMETRY__')).toBeAttached();

		await page.evaluate(() => {
			Reflect.set(window, '__ECO_DEV_NAV_TELEMETRY__', { entries: [] });
		});

		const added = await readAddedNames(page);
		expect(() => expectNoGlobalChannels(added)).toThrow();
	});
});
