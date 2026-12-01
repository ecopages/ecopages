import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { registerReactAppTests } from './react-production-start.e2e-shared';

const distDir = path.join(import.meta.dirname, 'dist-react-production-start-e2e');

function listFilesWrittenAfter(dir: string, timeMs: number): string[] {
	return readdirSync(dir, { withFileTypes: true, recursive: true })
		.filter((entry) => entry.isFile())
		.map((entry) => path.join(entry.parentPath, entry.name))
		.filter((filePath) => statSync(filePath).mtimeMs > timeMs)
		.map((filePath) => path.relative(distDir, filePath));
}

test.describe.configure({ mode: 'serial' });

test.describe('A built React app under `ecopages start`', () => {
	registerReactAppTests(test, {
		rendersRequests: true,
		preloadsModules: true,
		checkReactModule: (reactModule) => {
			expect(reactModule.url).toMatch(/-[A-Za-z0-9_-]{8}\.js$/);
			expect(reactModule.cacheControl).toBe('public, max-age=31536000, immutable');
		},
	});

	for (const { pathname, status, heading } of [
		{ pathname: '/missing', status: 404, heading: 'not-found-page' },
		{ pathname: '/boom', status: 500, heading: 'server-error-page' },
	]) {
		test(`serves the ${status} page for ${pathname} and hydrates its island`, async ({ page }) => {
			const response = await page.goto(pathname);

			expect(response?.status()).toBe(status);
			await expect(page.locator('h1')).toHaveText(heading);
			const counter = page.locator('[data-counter]');
			await expect(counter).toHaveText('count 0');
			await counter.click();
			await expect(counter).toHaveText('count 1');
		});
	}

	test('links the package stylesheet a plain component imports on a dynamic Page, with its font', async ({
		page,
		request,
	}) => {
		await page.goto('/dynamic');

		await expect(page.locator('.package-css-lib-badge')).toHaveCSS('outline-width', '3px');
		const stylesheetUrls = await page
			.locator('link[rel="stylesheet"]')
			.evaluateAll((links) => links.map((link) => (link as HTMLLinkElement).href));
		const stylesheets = await Promise.all(
			stylesheetUrls.map(async (url) => ({ url, text: await (await request.get(url)).text() })),
		);
		const packageStylesheets = stylesheets.filter(({ text }) => text.includes('.package-css-lib-badge'));
		expect(packageStylesheets).toHaveLength(1);
		const fontReference = /url\(["']?([^"')]+\.woff2)["']?\)/.exec(packageStylesheets[0]!.text)?.[1];
		expect(fontReference).toBeDefined();
		const font = await request.get(new URL(fontReference!, packageStylesheets[0]!.url).href);
		expect(font.ok()).toBe(true);
		expect(await font.text()).toBe('package-css-lib font fixture\n');
	});

	test('ships no React Refresh in its browser output', () => {
		const browserFiles = readdirSync(path.join(distDir, 'client'), { withFileTypes: true, recursive: true })
			.filter((entry) => entry.isFile() && /\.(?:js|html)$/u.test(entry.name))
			.map((entry) => path.join(entry.parentPath, entry.name));

		expect(browserFiles.length).toBeGreaterThan(0);
		for (const filePath of browserFiles) {
			expect(readFileSync(filePath, 'utf-8'), path.relative(distDir, filePath)).not.toMatch(
				/react-refresh|__ecoRefresh|performReactRefresh/u,
			);
		}
	});

	test('writes nothing into the build output while it serves', () => {
		const buildFinishedAt = statSync(path.join(distDir, 'server/manifest.json')).mtimeMs;

		expect(listFilesWrittenAfter(distDir, buildFinishedAt)).toEqual([]);
	});
});
