import fs from 'node:fs';
import path from 'node:path';
import { DEV_START_ERROR_HEADER } from '../../../packages/ecopages/bin/dev-start-error-server.js';
import { expect, test } from '../../../e2e/app-fixture';
import { waitForReactHydration } from '../../../e2e/utils/react-hydration';
import { HMR_MUTATION_ASSERT_TIMEOUT_MS, gotoPathSimple } from './test-support';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const ROUTE = '/explicit/package-react-view';

/**
 * @remarks
 * The project links `@ecopages/testing` from a copy outside the repository and outside the app copy
 * (`appOptions.linkOutside`), so the view `app.ts` renders sits where no workspace or app root contains it, and the
 * spec edits this worker's copy alone.
 *
 * A linked package file is in `app.ts`'s graph, so an edit restarts the dev server and the open tab reloads when it
 * reconnects ([Watcher and invalidation](/dev/hmr-watcher-invalidation)). A syntax error stops the dev child, and the
 * supervisor serves its error page, marked by `DEV_START_ERROR_HEADER`, until the next change. After the fix the spec
 * navigates again until the view is served: the open tab may itself be reloading while the server restarts.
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
	/** The error page's text, or `''` while the dev server answers or no server listens between restarts. */
	const errorPage = async () => {
		try {
			const response = await page.request.get(ROUTE);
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
		await expect(async () => {
			await gotoPathSimple(page, ROUTE);
			await expect(heading).toHaveText('fixed outside the workspace', { timeout: 2_000 });
		}).toPass({ timeout: HMR_MUTATION_ASSERT_TIMEOUT_MS });
		await waitForReactHydration(page.locator('[data-package-react-inc]'));
		await page.locator('[data-package-react-inc]').click();
		await expect(page.locator('[data-package-react-value]')).toHaveText('1');
	} finally {
		fs.writeFileSync(viewFile, original);
	}
});
