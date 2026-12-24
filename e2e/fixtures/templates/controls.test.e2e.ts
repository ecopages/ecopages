import type { Page } from '@playwright/test';
import { readTemplateManifest } from '../../../scripts/template-manifest.ts';
import { expect, test } from '../../app-fixture.ts';
import { trackRuntimeErrors } from '../../utils/runtime-error-tracker.ts';

type Visit = {
	/** Uses the control and expects it to respond. Runs on the home page and on the page `link` opens. */
	use: (page: Page) => Promise<void>;
	/** Accessible name of the link on the home page that the visitor follows. */
	link: string | RegExp;
	/** Uses what only the page `link` opens has. */
	useLinkedPage?: (page: Page) => Promise<void>;
};

/** Clicks the theme toggle and expects it to show another theme. */
async function useThemeToggle(page: Page): Promise<void> {
	const toggle = page.getByRole('banner').getByRole('button', { name: /^Theme|theme/u });
	const before = await toggle.ariaSnapshot();
	await toggle.click();
	await expect.poll(() => toggle.ariaSnapshot()).not.toBe(before);
}

/** Opens the search palette of a docs site and closes it. */
async function useSearch(page: Page): Promise<void> {
	await page
		.getByRole('banner')
		.getByRole('button', { name: /search/iu })
		.click();
	const search = page.getByRole('dialog').getByRole('combobox');
	await expect(search).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(search).toBeHidden();
}

/** Opens the cart drawer from the header and closes it. */
async function useCartDrawer(page: Page): Promise<void> {
	await page.getByRole('banner').getByRole('link', { name: /cart/iu }).click();
	const drawer = page.getByRole('dialog', { name: 'Your cart' });
	await expect(drawer).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(drawer).toBeHidden();
}

/** Types in the email field of the sign-in or sign-up form. */
async function useEmailField(page: Page): Promise<void> {
	const email = page.getByLabel('Email');
	await email.pressSequentially('ada@example.com');
	await expect(email).toHaveValue('ada@example.com');
}

/** Types in the sign-in form, and expects it to say that GitHub sign-in is not set up. */
async function useSignInForm(page: Page): Promise<void> {
	await useEmailField(page);
	await expect(page.getByText('GitHub sign-in is off.')).toBeVisible();
}

/** What a visitor uses in each template, by its id in the manifest. */
const visits: Readonly<Record<string, Visit>> = {
	'blog-jsx': { use: useThemeToggle, link: 'How this blog works' },
	'blog-react': { use: useThemeToggle, link: 'How this blog works' },
	'docs-starter': { use: useSearch, link: 'Read introduction' },
	'eco-commerce': { use: useCartDrawer, link: 'Your order' },
	ecoshop: { use: useThemeToggle, link: 'Shipping, returns and other policies' },
	electrobun: { use: useEmailField, link: 'Create an account' },
	html: { use: useThemeToggle, link: 'About' },
	jsx: { use: useThemeToggle, link: 'See image optimization' },
	'jsx-css-modules': { use: useThemeToggle, link: 'See image optimization' },
	'jsx-postcss': { use: useThemeToggle, link: 'See image optimization' },
	'lit-jsx': { use: useThemeToggle, link: 'See image optimization' },
	'llm-wiki': { use: useSearch, link: 'Wiki structure' },
	radiant: { use: useThemeToggle, link: 'See image optimization' },
	react: { use: useThemeToggle, link: 'See image optimization' },
	'react-better-auth': { use: useThemeToggle, link: 'Sign in', useLinkedPage: useSignInForm },
	'react-postcss': { use: useThemeToggle, link: 'See image optimization' },
	'react-shadcn': { use: useThemeToggle, link: 'See image optimization' },
};

/**
 * Clicks the counter of a starter's home page, when it has one, and expects its number to change.
 *
 * @remarks
 * Some starters load the counter's script on the first interaction, which must still count the click that starts it.
 */
async function useCounter(page: Page): Promise<void> {
	const increment = page.getByRole('button', { name: 'Increment' });
	if ((await increment.count()) === 0) return;
	const count = increment.locator('xpath=preceding-sibling::*[1]');
	await expect(count).toHaveText('0');
	await increment.click();
	await expect(count).toHaveText('1');
}

/**
 * Types in a text field the test adds to a page React hydrated.
 *
 * @remarks
 * A `<body>` in the tree React hydrates freezes the tab on the first `selectionchange` of any text field, and most
 * templates have no field of their own.
 */
async function typeInAddedField(page: Page): Promise<void> {
	const main = page.getByRole('main').first();
	await main.evaluate((element) => {
		const field = document.createElement('input');
		field.setAttribute('aria-label', 'Added by the test');
		element.append(field);
	});
	const field = page.getByLabel('Added by the test');
	await field.pressSequentially('Ada');
	await expect(field).toHaveValue('Ada');
}

/** Waits until the browser hydrated the page, when React renders it. */
async function waitForHydration(page: Page, integrations: readonly string[]): Promise<void> {
	if (!integrations.includes('react')) return;
	await expect(page.locator('body')).toHaveAttribute('data-eco-hydrated', 'true', { timeout: 25_000 });
}

/**
 * Runs for every template of the manifest; see `templateProjects` in `playwright.config.ts` for what each one serves.
 */
test('a control responds on the home page and after a link, and the console has no errors', async ({
	page,
	appOptions,
}) => {
	const template = readTemplateManifest().templates.find(
		(entry) => `templates/${entry.source}` === appOptions?.source,
	);
	const visit = template && visits[template.id];
	if (!visit) throw new Error(`Add a control and a link of ${appOptions?.source} to \`visits\`.`);
	const errors = trackRuntimeErrors(page);

	await page.goto('/');
	await waitForHydration(page, template.integrations);
	if (template.integrations.includes('react')) await typeInAddedField(page);
	await useCounter(page);
	await visit.use(page);

	const home = page.url();
	await page.getByRole('link', { name: visit.link }).first().click();
	await expect(page).not.toHaveURL(home);
	await page.waitForLoadState('load');
	await waitForHydration(page, template.integrations);
	await visit.use(page);
	await visit.useLinkedPage?.(page);

	errors.assertClean();
	expect(errors.consoleErrors).toEqual([]);
});
