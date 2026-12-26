import { expect } from '../../app-fixture.ts';
import { devTest } from './dev-test.ts';
import { expectCounter, rootOf } from './solid-page.ts';

devTest.describe('Edits on a Solid Page that does not hydrate', () => {
	for (const [name, file] of [
		['an island', 'components/load-island.solid.tsx'],
		['a component that is HTML', 'components/counter.solid.tsx'],
	] as const) {
		devTest(`shows an edit of ${name}`, async ({ page, edit }) => {
			await page.goto('/declared-in-solid/');
			await expect(rootOf(page, 'load')).toHaveAttribute('data-eco-hydrated');
			const tag = name === 'an island' ? 'p' : 'button';

			await edit(file, `<${tag}`, `<${tag} data-edited`);

			const edited = page.locator(`${tag}[data-edited]`, tag === 'p' ? undefined : { hasText: 'in-page' });
			await expect(edited.first()).toBeVisible();
			await expect(rootOf(page, 'load')).toHaveAttribute('data-eco-hydrated');
			await expectCounter(page, 'load', 0);
		});
	}
});
