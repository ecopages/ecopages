import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '../../app-fixture';
import { trackHmrBatches, waitForHmrConnected } from '../../utils/hmr';
import { gotoAndWait } from '../../utils/test-helpers';

/** The source of each file a test edits, by absolute path. */
const originals = new Map<string, string>();
let saveAndAwaitBatch: ReturnType<typeof trackHmrBatches>;

test.beforeEach(({ page }) => {
	originals.clear();
	saveAndAwaitBatch = trackHmrBatches(page);
});

test.afterEach(() => saveAndAwaitBatch(originals));

test('reloads a Page when its classic script changes while a module script is watched', async ({ page, app }) => {
	const greetingFile = path.join(app.dir, 'src/pages/classic/greeting.ts');
	const original = readFileSync(greetingFile, 'utf8');
	originals.set(greetingFile, original);
	const main = page.locator('main');

	await Promise.all([waitForHmrConnected(page), gotoAndWait(page, '/about')]);
	await expect(page.locator('my-counter button')).toHaveText('Count: 2');

	await Promise.all([waitForHmrConnected(page), gotoAndWait(page, '/landing')]);
	await expect(main).toHaveAttribute('data-greeting', 'Bonjour Ecopages');

	await writeFile(greetingFile, original.replace('Bonjour', 'Salut'), { flush: true });

	await expect(main).toHaveAttribute('data-greeting', 'Salut Ecopages', { timeout: 15_000 });
});
