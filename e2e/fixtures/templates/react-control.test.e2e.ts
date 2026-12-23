import type { Page } from '@playwright/test';
import { expect, test } from '../../app-fixture.ts';
import { trackRuntimeErrors } from '../../utils/runtime-error-tracker.ts';

/** Clicks the counter of a starter's home page and expects its number to change. */
async function useCounter(page: Page): Promise<void> {
	const counter = page.locator('.counter');
	await expect(counter).toContainText('0');
	await counter.getByRole('button', { name: 'Increment' }).click();
	await expect(counter).toContainText('1');
}

/**
 * Uses the counter, types in a text field the test adds beside it, and uses the counter again.
 *
 * @remarks
 * A `<body>` in the tree React hydrates freezes the tab on the first `selectionchange` of any text field. The starter
 * has no field of its own.
 */
async function useCounterAndType(page: Page): Promise<void> {
	await useCounter(page);
	const counter = page.locator('.counter');
	await counter.evaluate((element) => element.append(document.createElement('input')));
	await counter.getByRole('textbox').pressSequentially('Ada');
	await counter.getByRole('button', { name: 'Increment' }).click();
	await expect(counter).toContainText('2');
}

/** Clicks the theme toggle in the header and expects its label to change. */
async function useThemeToggle(page: Page): Promise<void> {
	const toggle = page.getByRole('button', { name: /^Theme: / });
	await expect(toggle).toHaveAccessibleName('Theme: System');
	await toggle.click();
	await expect(toggle).toHaveAccessibleName('Theme: Light');
}

/** Waits until the browser hydrated the React Page. */
async function waitForHydration(page: Page): Promise<void> {
	await expect(page.locator('body')).toHaveAttribute('data-eco-hydrated', 'true', { timeout: 25_000 });
}

/** Uses the theme toggle, then types in the sign-in form on a page of its own. */
async function useThemeToggleAndSignIn(page: Page): Promise<void> {
	await useThemeToggle(page);
	await page.goto('/login/');
	await waitForHydration(page);
	const email = page.getByLabel('Email');
	await email.pressSequentially('ada@example.com');
	await expect(email).toHaveValue('ada@example.com');
	await expect(page.getByText('GitHub sign-in is off.')).toBeVisible();
}

/** What a visitor uses on the home page of each React template, by its folder. */
const controls: Readonly<Record<string, (page: Page) => Promise<void>>> = {
	'templates/blog-react': useThemeToggle,
	'templates/react': useCounterAndType,
	'templates/react-better-auth': useThemeToggleAndSignIn,
	'templates/react-postcss': useCounter,
	'templates/react-shadcn': useCounter,
};

/**
 * Runs for every template that lists the React Integration, in development and from its production build; see
 * `reactTemplateProjects` in `playwright.config.ts`.
 */
test('a control of the home page responds, and the console has no errors', async ({ page, appOptions }) => {
	const source = appOptions?.source ?? '';
	const useControl = controls[source];
	if (!useControl) throw new Error(`Add a control of ${source} to \`controls\`, so its hydration is tested.`);
	const errors = trackRuntimeErrors(page);

	await page.goto('/');
	await waitForHydration(page);
	await useControl(page);

	errors.assertClean();
	expect(errors.consoleErrors).toEqual([]);
});
