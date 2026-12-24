import { expect, test } from '../../../e2e/base-test.ts';
import { getPageTestId } from '../src/data/primary-links';
import { gotoPath, trackRuntimeErrors } from './test-support';

test('a persisted video keeps playing across a client navigation @content', async ({ page }) => {
	const runtime = trackRuntimeErrors(page);
	await gotoPath(page, '/persisted-video');
	const video = page.getByTestId('persisted-video');
	await video.evaluate((element: HTMLVideoElement) => {
		element.dataset.probe = 'first page';
		element.loop = false;
	});
	await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(0.2);
	const before = await video.evaluate((element: HTMLVideoElement) => element.currentTime);

	await page.getByRole('link', { name: 'Open the large player' }).click();

	await expect(page.getByTestId(getPageTestId('/persisted-video/detail'))).toBeVisible();
	await expect(video).toHaveCount(1);
	await expect(video).toHaveAttribute('data-probe', 'first page');
	expect(await video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThanOrEqual(before);
	expect(await video.evaluate((element: HTMLVideoElement) => element.paused && !element.ended)).toBe(false);
	runtime.assertClean();
});
