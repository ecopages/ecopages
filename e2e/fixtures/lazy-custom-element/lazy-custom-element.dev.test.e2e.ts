import { test } from '../../app-fixture';
import { expectIdleScriptLoads } from './lazy-form.ts';

test('in development, a Component whose root is a nested component custom element loads its on:idle script', async ({
	page,
}) => {
	await expectIdleScriptLoads(page);
});
