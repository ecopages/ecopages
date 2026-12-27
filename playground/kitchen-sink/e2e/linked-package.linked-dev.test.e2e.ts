import fs from 'node:fs';
import path from 'node:path';
import { pageRequest } from '../../../e2e/base-test.ts';
import { DEV_START_ERROR_HEADER } from '../../../packages/ecopages/bin/dev-start-error-server.js';
import { DEV_RELOAD_EVENT } from '../../../packages/core/src/hmr/dev-recovery-events.ts';
import { expect, test } from '../../../e2e/app-fixture';
import { waitForReactHydration } from '../../../e2e/utils/react-hydration';
import { HMR_MUTATION_ASSERT_TIMEOUT_MS, gotoPathSimple } from './test-support';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const ROUTE = '/explicit/package-react-view';
/** A Page that imports a component of the package, which `app.ts` does not. */
const PAGE_ROUTE = '/react-lab/';

/**
 * Writes `original` back to `file` where the test stopped before doing so itself.
 *
 * @remarks
 * Any save of a file of the package restarts the server, even one that changes nothing.
 */
function restore(file: string, original: string): void {
	if (fs.readFileSync(file, 'utf8') !== original) fs.writeFileSync(file, original);
}

/**
 * @remarks
 * The project links `@ecopages/testing` from a copy outside the repository and outside the app copy
 * (`appOptions.linkOutside`), so the view `app.ts` renders sits where no workspace or app root contains it, and the
 * spec edits this worker's copy alone.
 *
 * A linked package file is in `app.ts`'s graph, so an edit restarts the dev server and the open tab reloads when it
 * reconnects ([Watcher and invalidation](/dev/hmr-watcher-invalidation)). A syntax error stops the dev child, and the
 * supervisor serves its error page, marked by `DEV_START_ERROR_HEADER`, until the next change. The fix relaunches the
 * dev child, and while no server listens the spec asks the open tab for the reload a server sends (`DEV_RELOAD_EVENT`):
 * the tab waits for the dev server and ends on the fixed view, not on the browser's connection error page.
 *
 * The test restores the file itself and waits for the tab to show it, so the worker's next test does not open a page
 * on a server that is about to restart.
 */
test('serves an edit of a view of a package linked from outside the workspace, and recovers from an error in it', async ({
	page,
	app,
}) => {
	const packageDir = app.linkedPackages['@ecopages/testing']!;
	expect(path.relative(repoRoot, packageDir).startsWith('..')).toBe(true);
	expect(path.relative(app.dir, packageDir).startsWith('..')).toBe(true);
	expect(fs.realpathSync(path.join(app.dir, 'node_modules/@ecopages/testing'))).toBe(packageDir);
	const viewFile = path.join(packageDir, 'src/kitchen-sink/react-view.react.tsx');
	const original = fs.readFileSync(viewFile, 'utf8');
	const write = (heading: string) =>
		fs.writeFileSync(viewFile, original.replace('<h1>package-react-view</h1>', heading));
	const heading = page.getByTestId('page-package-react-view').locator('h1');
	/** Whether no server listens on the dev port, between the close of the error page and the start of the child. */
	const refused = async () => {
		try {
			await pageRequest(page).get(ROUTE);
			return false;
		} catch {
			return true;
		}
	};
	/** The error page's text, or `''` while the dev server answers or no server listens between restarts. */
	const errorPage = async () => {
		try {
			const response = await pageRequest(page).get(ROUTE);
			return response.headers()[DEV_START_ERROR_HEADER] === undefined ? '' : await response.text();
		} catch {
			return '';
		}
	};

	try {
		await gotoPathSimple(page, ROUTE);
		await waitForReactHydration(page.locator('[data-package-react-inc]'));
		await expect(heading).toHaveText('package-react-view');

		write('<h1>edited outside the workspace</h1>');
		await expect(heading).toHaveText('edited outside the workspace', { timeout: HMR_MUTATION_ASSERT_TIMEOUT_MS });

		write('<h1>broken outside the workspace</h1');
		await expect.poll(errorPage, { timeout: HMR_MUTATION_ASSERT_TIMEOUT_MS }).toContain('react-view.react.tsx');

		write('<h1>fixed outside the workspace</h1>');
		await expect.poll(refused, { intervals: [20], timeout: HMR_MUTATION_ASSERT_TIMEOUT_MS }).toBe(true);
		await page.evaluate((event) => window.dispatchEvent(new Event(event)), DEV_RELOAD_EVENT);
		await expect(heading).toHaveText('fixed outside the workspace', { timeout: HMR_MUTATION_ASSERT_TIMEOUT_MS });
		await waitForReactHydration(page.locator('[data-package-react-inc]'));
		await page.locator('[data-package-react-inc]').click();
		await expect(page.locator('[data-package-react-value]')).toHaveText('1');

		fs.writeFileSync(viewFile, original);
		await expect(heading).toHaveText('package-react-view', { timeout: HMR_MUTATION_ASSERT_TIMEOUT_MS });
	} finally {
		restore(viewFile, original);
	}
});

/**
 * @remarks
 * Only a Page imports the component, so the server starts with the error in it and the first build of the Page fails.
 * No reload is asked for here: the open tab has to show the fix by itself.
 */
test('an open Page shows the fix of an error in a component of a linked package', async ({ page, app }) => {
	const file = path.join(app.linkedPackages['@ecopages/testing']!, 'src/kitchen-sink/react-shell.react.tsx');
	const original = fs.readFileSync(file, 'utf8');
	const label = page.locator('[data-react-shell="react-lab-counter"] .integration-shell__label');
	const shown = { timeout: HMR_MUTATION_ASSERT_TIMEOUT_MS };
	try {
		await gotoPathSimple(page, PAGE_ROUTE);
		await expect(label).toHaveText('React shell · react-lab-counter');

		fs.writeFileSync(file, original.replace('React shell ·', 'Edited shell ·'));
		await expect(label).toHaveText('Edited shell · react-lab-counter', shown);

		fs.writeFileSync(file, original.replace('</section>', '</section'));
		await expect
			.poll(async () => {
				const response = await pageRequest(page)
					.get(PAGE_ROUTE)
					.catch(() => undefined);
				return response?.status() === 500 ? await response.text() : '';
			}, shown)
			.toContain('react-shell.react.tsx');

		fs.writeFileSync(file, original.replace('React shell ·', 'Fixed shell ·'));
		await expect(label).toHaveText('Fixed shell · react-lab-counter', shown);

		fs.writeFileSync(file, original);
		await expect(label).toHaveText('React shell · react-lab-counter', shown);
	} finally {
		restore(file, original);
	}
});
