import type { Page } from '@playwright/test';
import { freshConnection } from '../../../e2e/base-test.ts';
import { expect } from '@playwright/test';
import { waitForReactHydration } from '../../../e2e/utils/react-hydration';
import { gotoPath, trackRuntimeErrors } from './helpers';

/**
 * Names the page itself may add to `window` or `document` while the Ecopages runtimes run.
 *
 * @remarks
 * Everything else a visit adds is a global channel: the browser, Playwright, the React DevTools hook, React DOM's
 * listener marker on its root container and Lit's registries are the only expected sources. Named element access
 * (an element id or name that the browser exposes as a property) is filtered out before the comparison.
 *
 * `Symbol(@ecopages/jsx.dom-renderer)` and `Symbol(@ecopages/radiant.hydrator-installed)` are `Symbol.for`
 * channels that `@ecopages/jsx` and `@ecopages/radiant` register from their own repositories. They stay here
 * until those packages drop them; the removal is tracked in the Radiant repository.
 */
export const ALLOWED_ADDED_SURFACE: ReadonlyArray<string | RegExp> = [
	/^__playwright/u,
	/^__pw/u,
	/^_reactListening/u,
	'__REACT_DEVTOOLS_GLOBAL_HOOK__',
	'litElementHydrateSupport',
	'litElementVersions',
	'litHtmlVersions',
	'litIssuedWarnings',
	'litPropertyMetadata',
	'reactiveElementVersions',
	'Symbol(@ecopages/jsx.dom-renderer)',
	'Symbol(@ecopages/radiant.hydrator-installed)',
];

/** The routes the visit follows, requested once first so a cold development server compiles them before the clicks. */
const ROUTES = ['/react-lab', '/integration-matrix/react-entry', '/discovery'] as const;

const BASELINE_KEY = 'ecopages-page-surface-baseline';

type SurfaceNames = { window: string[]; document: string[] };

/** Records the own property names and symbols of `window` and `document` before any page script runs. */
async function recordBaseline(page: Page): Promise<void> {
	await page.addInitScript((key) => {
		const names = (target: object) => [
			...Object.getOwnPropertyNames(target),
			...Object.getOwnPropertySymbols(target).map((symbol) => String(symbol)),
		];
		sessionStorage.setItem(key, JSON.stringify({ window: names(window), document: names(document) }));
	}, BASELINE_KEY);
}

/**
 * Keys the runtime used to publish on `window` and that must stay absent, whatever they hold.
 *
 * @remarks
 * Some of them name an element too, such as the Dev Toolbar's telemetry JSON, so the named-access filter must not
 * hide them.
 */
const REMOVED_WINDOW_KEYS = [
	'__ECO_PAGES__',
	'__ECO_DEV_NAV_TELEMETRY__',
	'__ECO_DEV_TOOLBAR_APPS__',
	'__ecopages_browser_router__',
] as const;

/**
 * Returns the names `window` and `document` gained since the baseline.
 *
 * @remarks
 * A name that only exposes a DOM element by its id or name is dropped, the way the browser creates it, but only
 * when the property holds that element (or the collection of elements with that name). A script that assigns another
 * value to such a name still counts.
 */
export async function readAddedNames(page: Page): Promise<SurfaceNames> {
	return page.evaluate(
		({ key, removed }) => {
			const baseline = JSON.parse(sessionStorage.getItem(key) ?? 'null') as SurfaceNames | null;
			if (!baseline) throw new Error('The baseline init script did not run');
			const isNamedElement = (target: object, name: string) => {
				const value: unknown = Reflect.get(target, name);
				const byId = document.getElementById(name);
				if (byId !== null && value === byId) return true;
				const byName = document.getElementsByName(name);
				if (byName.length === 0) return false;
				return (
					value === byName[0] ||
					(value instanceof HTMLCollection &&
						value.length === byName.length &&
						Array.from(value).every((element, index) => element === byName[index]))
				);
			};
			const added = (target: object, before: string[]) => {
				const known = new Set(before);
				return [
					...Object.getOwnPropertyNames(target),
					...Object.getOwnPropertySymbols(target).map((symbol) => String(symbol)),
				].filter((name) => !known.has(name) && !isNamedElement(target, name));
			};
			const windowNames = added(window, baseline.window);
			const present = removed.filter((name) => Object.hasOwn(window, name) && !windowNames.includes(name));
			return { window: [...windowNames, ...present], document: added(document, baseline.document) };
		},
		{ key: BASELINE_KEY, removed: [...REMOVED_WINDOW_KEYS] },
	);
}

function isAllowed(name: string): boolean {
	return ALLOWED_ADDED_SURFACE.some((allowed) =>
		typeof allowed === 'string' ? allowed === name : allowed.test(name),
	);
}

/** Follows `href` the way a visitor does, with a click the browser router turns into a client navigation. */
async function followLink(page: Page, href: string): Promise<void> {
	await page.evaluate((target) => {
		const anchor = document.createElement('a');
		anchor.href = target;
		anchor.dataset.pageSurfaceLink = 'true';
		anchor.textContent = target;
		anchor.style.cssText = 'position:fixed;top:0;left:0;z-index:2147483647;background:#fff;color:#000';
		document.body.append(anchor);
	}, href);
	await page.locator('[data-page-surface-link]').click();
	await expect(page).toHaveURL(new RegExp(`${href.replace(/\//gu, '\\/')}\\/?$`, 'u'), { timeout: 30_000 });
	await page.evaluate(() => document.querySelectorAll('[data-page-surface-link]').forEach((el) => el.remove()));
}

/**
 * Waits until React owns every counter Island of the page.
 *
 * @remarks
 * Each Island hydrates on its own. One that hydrates after its module was saved runs the new code against the HTML
 * of the old one, which React reports as a mismatch.
 */
async function waitForCounterHydration(page: Page): Promise<void> {
	const counters = page.locator('[data-react-counter]');
	await expect(counters.first()).toBeVisible();
	for (const counter of await counters.all()) await waitForReactHydration(counter);
}

/**
 * Visits a Layout with the browser router, a React Page, a React Island and a lazy Browser Script, then
 * returns the names `window` and `document` gained since before the first page script.
 *
 * @remarks
 * The page surface is read after every step, so a name that a step adds and a later step removes still counts.
 * `edit` runs once every React Island on screen is hydrated and is where the dev test saves the Island's module.
 */
export async function visitPageSurface(page: Page, edit?: () => Promise<void>): Promise<SurfaceNames> {
	const runtime = trackRuntimeErrors(page);
	for (const route of ROUTES) {
		await page.request.get(route, { timeout: 60_000 }, freshConnection);
	}
	await recordBaseline(page);
	const seen: SurfaceNames = { window: [], document: [] };
	const snapshot = async () => {
		const added = await readAddedNames(page);
		for (const target of ['window', 'document'] as const) {
			seen[target] = [...new Set([...seen[target], ...added[target]])];
		}
	};
	await gotoPath(page, '/');
	await snapshot();
	await followLink(page, ROUTES[0]);
	await page.locator('body[data-eco-hydrated]').waitFor({ state: 'attached', timeout: 10_000 });
	await snapshot();
	await followLink(page, ROUTES[1]);
	await waitForCounterHydration(page);
	await snapshot();
	await edit?.();
	await snapshot();
	await followLink(page, ROUTES[2]);
	await page.locator('discovery-counter').scrollIntoViewIfNeeded();
	await expect
		.poll(() => page.evaluate(() => Boolean(customElements.get('discovery-counter'))), { timeout: 10_000 })
		.toBe(true);
	runtime.assertClean();
	await snapshot();
	return seen;
}

/** Fails when `window` or `document` gained a name outside {@link ALLOWED_ADDED_SURFACE}. */
export function expectNoGlobalChannels(added: SurfaceNames): void {
	for (const target of ['window', 'document'] as const) {
		const unexpected = added[target].filter((name) => !isAllowed(name));
		expect(unexpected, `${target} gained properties outside the allow-list`).toEqual([]);
	}
}
