import { expect, test } from '../../app-fixture.ts';
import { describeSolidTemplate, waitForSolidRoots } from './solid-template.ts';

describeSolidTemplate({ path: '/posts/how-this-blog-works/', fallback: 'Loading the comments', content: 'Tomek' });

test('renders MDX post body markup and rehype table wrappers directly through Solid', async ({ page }) => {
	await page.goto('/posts/how-this-blog-works/');
	await waitForSolidRoots(page);

	await expect(page.getByRole('heading', { level: 2, name: 'What you are looking at' })).toBeVisible();
	await expect(page.locator('.table-scroll[tabindex="0"][role="group"] table')).toBeVisible();
	await expect(page.getByRole('cell', { name: 'how-this-blog-works' })).toBeVisible();
});
