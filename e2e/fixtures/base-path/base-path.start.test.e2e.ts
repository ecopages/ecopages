import { test } from '../../app-fixture';
import { expectMountAnswers, expectSiteServedUnderBasePath } from './base-path.shared.ts';

test.describe("basePath '/sub' under ecopages start", () => {
	test('serves every page asset under the prefix', async ({ page }) => {
		await expectSiteServedUnderBasePath(page);
	});

	test('answers the mount and API routes', async ({ request }) => {
		await expectMountAnswers(request);
	});
});
