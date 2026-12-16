import { test } from '@playwright/test';
import { expectIdleScriptLoads } from './lazy-form.ts';

test('a Component whose root is a nested component custom element loads its on:idle script', async ({ page }) => {
	await expectIdleScriptLoads(page);
});
