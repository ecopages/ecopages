import type { Page } from '@playwright/test';
import { readTemplateManifest } from '../../../scripts/template-manifest.ts';
import { expect, test } from '../../app-fixture.ts';
import { trackRuntimeErrors } from '../../utils/runtime-error-tracker.ts';

type Visit = {
	/**
	 * Uses a control that only works with the page's scripts, and expects it to respond. Runs on the home page and on
	 * the page `link` opens.
	 */
	use?: (page: Page) => Promise<void>;
	/** The home page has the starters' counter. */
	hasCounter?: true;
	/** Accessible name of the link on the home page that the visitor follows. */
	link: string;
	/** The `h1` of the page `link` opens. A client router changes the URL before that page is on screen. */
	linkedHeading: string;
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

/**
 * Opens the cart drawer from the header and closes it.
 *
 * @remarks
 * The drawer's script loads when the browser is idle. Before that the cart link opens the order page.
 */
async function useCartDrawer(page: Page): Promise<void> {
	await page.evaluate(async () => {
		await customElements.whenDefined('cart-drawer');
	});
	await page.getByRole('banner').getByRole('link', { name: /cart/iu }).click();
	const drawer = page.getByRole('dialog', { name: 'Your cart' });
	await expect(drawer).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(drawer).toBeHidden();
}

/** Types in the sign-in form, and expects it to say that GitHub sign-in is not set up. */
async function useSignInForm(page: Page): Promise<void> {
	const email = page.getByLabel('Email');
	await email.pressSequentially('ada@example.com');
	await expect(email).toHaveValue('ada@example.com');
	await expect(page.getByText('GitHub sign-in is off.')).toBeVisible();
}

/** Returns to the sign-in page with the window header's button, which its script enables once there is history. */
async function useGoBack(page: Page): Promise<void> {
	const goBack = page.getByRole('button', { name: 'Go back' });
	await expect(goBack).toBeEnabled();
	await goBack.click();
	await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
}

/** The home page of a starter, whose link opens its page of images. */
const starter = {
	use: useThemeToggle,
	hasCounter: true,
	link: 'See image optimization',
	linkedHeading: 'Images',
} as const;
const blog = { use: useThemeToggle, link: 'How this blog works', linkedHeading: 'How this blog works' };

/** What a visitor uses in each template, by its id in the manifest. */
const visits: Readonly<Record<string, Visit>> = {
	'blog-jsx': blog,
	'blog-react': blog,
	'docs-starter': { use: useSearch, link: 'Read introduction', linkedHeading: 'Introduction' },
	'eco-commerce': { use: useCartDrawer, link: 'Your order', linkedHeading: 'Your order' },
	ecoshop: { use: useThemeToggle, link: 'Shipping, returns and other policies', linkedHeading: 'Store policies' },
	electrobun: { link: 'Create an account', linkedHeading: 'Create an account', useLinkedPage: useGoBack },
	html: { ...starter, link: 'Open the about page', linkedHeading: 'About' },
	jsx: starter,
	'jsx-css-modules': starter,
	'jsx-postcss': starter,
	'lit-jsx': starter,
	'llm-wiki': { use: useSearch, link: 'Wiki structure', linkedHeading: 'Wiki structure' },
	radiant: starter,
	react: starter,
	'react-better-auth': {
		use: useThemeToggle,
		link: 'Sign in',
		linkedHeading: 'Sign in',
		useLinkedPage: useSignInForm,
	},
	'react-postcss': starter,
	'react-shadcn': starter,
};

/**
 * Clicks the counter of a starter's home page, and expects its number to change.
 *
 * @remarks
 * Some starters load the counter's script on the first interaction, which must still count the click that starts it.
 */
async function useCounter(page: Page): Promise<void> {
	const increment = page.getByRole('button', { name: 'Increment' });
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
	if (visit.hasCounter) await useCounter(page);
	await visit.use?.(page);

	await page.getByRole('link', { name: visit.link }).first().click();
	await expect(page.getByRole('heading', { level: 1, name: visit.linkedHeading, exact: true })).toBeVisible();
	await page.waitForLoadState('load');
	await waitForHydration(page, template.integrations);
	await visit.use?.(page);
	await visit.useLinkedPage?.(page);

	errors.assertClean();
	expect(errors.consoleErrors).toEqual([]);
});
