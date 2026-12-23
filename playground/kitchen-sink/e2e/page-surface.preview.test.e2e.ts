import { test } from '../../../e2e/base-test.ts';
import { expectNoGlobalChannels, visitPageSurface } from './page-surface-tests';

test('a production visit adds nothing to window or document beyond the allow-list', async ({ page }) => {
	expectNoGlobalChannels(await visitPageSurface(page));
});
