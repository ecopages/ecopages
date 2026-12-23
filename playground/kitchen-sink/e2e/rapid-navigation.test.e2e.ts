import { expect, test } from '../../../e2e/app-fixture';
import { integrationMatrixTestIds } from '../src/data/integration-matrix';
import { primaryLinks } from '../src/data/primary-links';
import { assertAllCountersInteractivity, gotoPath, trackRuntimeErrors } from './helpers';
import {
	broadTraversalSequence,
	fireRapidLinkClicks,
	followLinks,
	pageKindSequences,
	readRequestedHops,
} from './rapid-navigation-sequences';

test.describe('Rapid navigation @stress', () => {
	/**
	 * Renders every page of the menu once, before a browser is connected.
	 *
	 * @remarks
	 * A first render can add packages to the vendor graph. When that changes a file of it, the dev server reloads every
	 * connected tab, which drops the hops in flight. This server is the project's own, so no other spec moves the graph
	 * later. The requests run no browser code, so an error of a page still shows in the tests.
	 */
	test.beforeAll(async ({ app }) => {
		test.setTimeout(180_000);
		for (const { href } of primaryLinks) {
			const response = await fetch(new URL(href, app.url));
			await response.text();
			expect(response.status, `GET ${href}`).toBe(200);
		}
	});

	test('ends on the last page of a traversal of the menu', async ({ page }) => {
		const runtime = trackRuntimeErrors(page);

		await gotoPath(page, broadTraversalSequence[0]!);
		await fireRapidLinkClicks(page, broadTraversalSequence.slice(1));
		runtime.assertClean();
	});

	for (const hops of pageKindSequences) {
		test(`leaves an active page of each kind for the next one, from ${hops[0]} to ${hops.at(-1)}`, async ({
			page,
		}) => {
			const runtime = trackRuntimeErrors(page);

			await gotoPath(page, '/');
			await followLinks(page, hops);
			runtime.assertClean();
		});

		test(`ends on ${hops.at(-1)} after rapid hops past a page of every other kind`, async ({ page }) => {
			const runtime = trackRuntimeErrors(page);

			await gotoPath(page, '/');
			await fireRapidLinkClicks(page, hops);
			runtime.assertClean();
		});
	}

	test('ends on the page it started the hops with, across React and Kita Pages', async ({ page }) => {
		const runtime = trackRuntimeErrors(page);

		await gotoPath(page, '/');
		await fireRapidLinkClicks(page, [
			'/docs',
			'/react-lab',
			'/react-content',
			'/postcss',
			'/react-server-files',
			'/docs',
		]);
		runtime.assertClean();
	});

	test('keeps the React-shell matrix counter interactive after rapid hops', async ({ page }) => {
		const runtime = trackRuntimeErrors(page);

		await gotoPath(page, '/');
		await fireRapidLinkClicks(page, [
			'/docs',
			'/react-lab',
			'/react-content',
			'/integration-matrix/lit-entry',
			'/integration-matrix/react-entry',
		]);

		await expect(page.getByTestId(integrationMatrixTestIds.hostShellStack)).toBeVisible({ timeout: 15_000 });
		await assertAllCountersInteractivity(page.getByTestId('integration-matrix-shell-counters-react'));
		runtime.assertClean();
	});

	test('ends on the last page of the hops ECOPAGES_E2E_HOPS asks for', async ({ page }) => {
		const hops = readRequestedHops(14);
		test.skip(hops === undefined, 'runs only when ECOPAGES_E2E_HOPS is set');
		const runtime = trackRuntimeErrors(page);

		await gotoPath(page, '/');
		await fireRapidLinkClicks(page, hops!);
		runtime.assertClean();
	});
});
