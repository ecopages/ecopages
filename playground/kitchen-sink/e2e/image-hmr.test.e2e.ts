import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '../../../e2e/app-fixture';
import { BUILD_ERROR_OVERLAY_ID } from '../../../packages/core/src/hmr/client/build-error-overlay.ts';
import { HMR_MUTATION_ASSERT_TIMEOUT_MS, gotoPath, startEcopagesHmrConnectionWatch } from './test-support';

const IMAGE = 'src/images/kita-kamakura.png';
const OTHER_IMAGE = 'src/images/logo-on-gh-dark.png';

test.describe('imported image @hmr', () => {
	let imageFile = '';
	let original: Buffer;

	test.beforeAll(({ app }) => {
		imageFile = path.join(app.dir, IMAGE);
		original = fs.readFileSync(imageFile);
	});

	test.afterEach(() => {
		if (!fs.readFileSync(imageFile).equals(original)) fs.writeFileSync(imageFile, original);
	});

	test('shows a saved image, keeps it while the file is broken, and recovers with the fix', async ({ page, app }) => {
		const image = page.getByAltText('Kita Kamakura at 320 pixels');
		const overlay = page.locator(`#${BUILD_ERROR_OVERLAY_ID}`);
		const expectSrc = (src: string | RegExp) =>
			expect(image).toHaveAttribute('src', src, { timeout: HMR_MUTATION_ASSERT_TIMEOUT_MS });
		const hmrConnected = startEcopagesHmrConnectionWatch(page);
		await gotoPath(page, '/images');
		await hmrConnected;
		await expectSrc(/^\/assets\/images\/\w+\.webp$/);
		const originalSrc = (await image.getAttribute('src'))!;

		fs.writeFileSync(imageFile, fs.readFileSync(path.join(app.dir, OTHER_IMAGE)));
		await expect(image).not.toHaveAttribute('src', originalSrc, { timeout: HMR_MUTATION_ASSERT_TIMEOUT_MS });
		const savedSrc = (await image.getAttribute('src'))!;

		fs.writeFileSync(imageFile, 'not an image');
		await expect(overlay).toContainText(`Cannot load ${IMAGE}, imported by src/`, {
			timeout: HMR_MUTATION_ASSERT_TIMEOUT_MS,
		});
		await expectSrc(savedSrc);

		fs.writeFileSync(imageFile, original);
		await expectSrc(originalSrc);
		await expect(overlay).toHaveCount(0);
	});
});
