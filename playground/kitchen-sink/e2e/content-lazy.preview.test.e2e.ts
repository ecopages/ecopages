import { expect, test } from '../../../e2e/base-test.ts';
import { waitForReactHydration } from '../../../e2e/utils/react-hydration';
import { gotoPath } from './helpers';

test('a production post chunk that keeps failing becomes one full navigation', async ({ page }) => {
	let chunkRequests = 0;
	let documentRequests = 0;
	await page.route(/\/assets\/second-post[^/]*\.js/, async (route) => {
		chunkRequests += 1;
		await route.abort();
	});
	page.on('request', (request) => {
		if (request.resourceType() === 'document' && /\/posts\/second-post\/?$/u.test(request.url())) {
			documentRequests += 1;
		}
	});

	await gotoPath(page, '/posts/first-post/');
	await waitForReactHydration(page.getByTestId('post-content-first-post'));
	await page.getByTestId('next-post-link').click();

	await expect(page.getByTestId('post-content-second-post')).toBeVisible();
	await page.waitForLoadState('networkidle');
	expect(documentRequests).toBe(1);
	expect(chunkRequests).toBe(2);
});
