import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../../app-fixture.ts';
import { trackHmrBatches } from '../../utils/hmr.ts';

type Edit = (file: string, from: string, to: string) => Promise<void>;

export const markDocument = (page: Page) => page.evaluate(() => Object.assign(window, { sameDocument: true }));
export const isSameDocument = (page: Page) => page.evaluate(() => 'sameDocument' in window);

/** A test that edits files of the app, and gets them back as they were. */
export const devTest = test.extend<{ edit: Edit }>({
	edit: async ({ app, page }, use) => {
		const save = trackHmrBatches(page);
		const originals = new Map<string, string>();
		await use(async (name, from, to) => {
			const file = path.join(app.dir, 'src', name);
			const source = readFileSync(file, 'utf8');
			if (!originals.has(file)) originals.set(file, source);
			expect(source).toContain(from);
			await save([[file, source.replace(from, to)]]);
		});
		await save(originals);
	},
});
