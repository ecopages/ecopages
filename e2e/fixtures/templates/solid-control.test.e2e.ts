import type { Page } from '@playwright/test';
import { expect, test } from '../../app-fixture.ts';
import { pageRequest } from '../../base-test.ts';
import { trackRuntimeErrors } from '../../utils/runtime-error-tracker.ts';

/** Waits until the browser hydrated every Solid root of the Page. */
async function waitForHydration(page: Page): Promise<void> {
	await expect(page.locator('eco-solid-root').first()).toBeAttached();
	await expect(page.locator('eco-solid-root:not([data-eco-hydrated])')).toHaveCount(0, { timeout: 25_000 });
}

type TemplateCheck = {
	/** The path of a Page to come to the home page from. */
	from: string;
	/** Uses a control of the home page and expects it to respond. */
	useControl: (page: Page) => Promise<void>;
	/** The Page that streams: what its first bytes show in place of the slow content, and that content. */
	streamed: { path: string; fallback: string; content: string };
};

const checks: Readonly<Record<string, TemplateCheck>> = {
	'templates/solid': {
		from: '/about/',
		useControl: async (page) => {
			const counter = page.locator('.counter');
			await expect(counter).toContainText('0');
			await counter.getByRole('button', { name: 'Increment' }).click();
			await expect(counter).toContainText('1');
		},
		streamed: { path: '/streaming/', fallback: 'Loading tides', content: 'High water at 14:20.' },
	},
	'templates/blog-solid': {
		from: '/about/',
		useControl: async (page) => {
			const toggle = page.getByRole('button', { name: /^Theme: / });
			await expect(toggle).toHaveAccessibleName('Theme: System');
			await toggle.click();
			await expect(toggle).toHaveAccessibleName('Theme: Light');
		},
		streamed: { path: '/posts/hello-world/', fallback: 'Loading the comments', content: 'Tomek' },
	},
};

function checkOf(source = ''): TemplateCheck {
	const check = checks[source];
	if (!check) throw new Error(`Add ${source} to \`checks\`, so its hydration and its streamed Page are tested.`);
	return check;
}

/**
 * Runs for every template that lists the Solid Integration, in development and from its production build; see
 * `solidTemplateProjects` in `playwright.config.ts`.
 */
test('a control of the home page responds, and the console has no errors', async ({ page, appOptions }) => {
	const { useControl } = checkOf(appOptions?.source);
	const errors = trackRuntimeErrors(page);

	await page.goto('/');
	await waitForHydration(page);
	await useControl(page);

	errors.assertClean();
	expect(errors.consoleErrors).toEqual([]);
});

test('a control of the home page responds after a followed link', async ({ page, appOptions }) => {
	const { from, useControl } = checkOf(appOptions?.source);
	const errors = trackRuntimeErrors(page);

	await page.goto(from);
	await waitForHydration(page);
	await page.evaluate(() => Object.assign(window, { sameDocument: true }));
	await page.locator('header a[href="/"]').first().click();
	await expect(page).toHaveURL('/');
	await expect(page.locator('h1')).toContainText('Welcome');
	await waitForHydration(page);
	await useControl(page);

	expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true);
	errors.assertClean();
	expect(errors.consoleErrors).toEqual([]);
});

test('an unknown path answers 404, in the shell, with a title and a way home', async ({ page }) => {
	const response = await page.goto('/posts/no-such-page/');

	expect(response?.status()).toBe(404);
	await expect(page).toHaveTitle(/not found/i);
	await expect(page.getByRole('link', { name: 'Back to the home page' })).toBeVisible();
});

test('a Page with slow content shows it, after a fallback in production', async ({ page, appOptions }) => {
	const { path, fallback, content } = checkOf(appOptions?.source).streamed;
	const errors = trackRuntimeErrors(page);

	if (appOptions?.serve !== 'dev') {
		const response = await pageRequest(page).get(path);
		const body = (await response.text()).replace(/<!--.*?-->/gs, '');
		expect(body).toContain(fallback);
		expect(body.indexOf(content)).toBeGreaterThan(body.indexOf(fallback));
	}
	await page.goto(path);
	await expect(page.getByText(content)).toBeVisible();
	await expect(page.getByText(fallback)).toHaveCount(0);
	await waitForHydration(page);

	errors.assertClean();
	expect(errors.consoleErrors).toEqual([]);
});
