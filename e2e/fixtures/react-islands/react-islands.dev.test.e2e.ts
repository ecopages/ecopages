import { expect } from '@playwright/test';
import { test } from '../../app-fixture';
import { registerIslandTests } from './react-islands.e2e-shared';

test.describe('React islands under `ecopages dev`', () => {
	registerIslandTests(test, { hasReactRouter: false, isDevelopment: true });

	/** @remarks The header makes the server render the Page again instead of answering with the HTML it keeps. */
	test('writes the same HTML for each render of a static Page', async ({ request, app }) => {
		const render = async () => {
			const response = await request.get(`${app.url}/ids/`, { headers: { 'x-ecopages-page-refetch': '1' } });
			return await response.text();
		};
		const html = await render();

		expect(html).toContain('data-eco-component-id="eco-');
		expect(await render()).toBe(html);
	});
});
