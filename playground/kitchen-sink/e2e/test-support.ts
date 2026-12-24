import { expect } from '@playwright/test';
import type { APIRequestContext, Page } from 'playwright-core';
import { waitForHmrConnected } from '../../../e2e/utils/hmr.ts';
import { getPrimaryLinkTestId } from '../src/data/primary-links.ts';
export { watchForDocumentReload } from '../../../e2e/utils/document-reload.ts';
export { assertNoForbiddenHmrDiagnostics, trackRuntimeErrors } from '../../../e2e/utils/runtime-error-tracker.ts';

/** Routes `app.ts` registers, which render imported views, so `routes.json` does not list them. */
export const kitchenSinkExplicitRoutes = [
	'/explicit/team',
	'/explicit/react-island',
	'/explicit/package-react-view',
	'/explicit/installed-react-view',
	'/latest',
];

const NAVIGATION_TIMEOUT = 45_000;
const HMR_CLIENT_CONNECT_TIMEOUT_MS = 60_000;
/** Post-mutation assert window for isolated kitchen-sink HMR cells on slower hosts. */
export const HMR_MUTATION_ASSERT_TIMEOUT_MS = 25_000;
/** Post-mutation window for fallback updates that need a full document reload. */
export const HMR_FULL_RELOAD_ASSERT_TIMEOUT_MS = 45_000;

function normalizePath(href: string): string {
	return href.startsWith('/') ? href : `/${href}`;
}

export async function gotoPathSimple(page: Page, href: string) {
	const targetPath = normalizePath(href);
	await page.goto(targetPath, { waitUntil: 'commit', timeout: NAVIGATION_TIMEOUT });
	await page.waitForLoadState('domcontentloaded', { timeout: 15_000 }).catch(() => undefined);
}

export async function gotoPath(page: Page, href: string) {
	await gotoPathSimple(page, href);
}

/** Follows a link of the menu, which is a client navigation. */
export async function clickPrimaryLink(page: Page, href: string) {
	await page.getByTestId(getPrimaryLinkTestId(href)).click();
}

/** DOM click that bypasses Playwright's navigation-gate actionability checks. */
export async function clickByTestId(page: Page, testId: string) {
	await page.getByTestId(testId).click();
}

/**
 * Asserts declared layout/page scripts are served from the HMR dist path on cold start.
 */
export async function assertRegisteredHmrScript(page: Page, scriptPathFragment: string) {
	const script = page.locator(`script[src*="/assets/__eco_dev__/"][src*="${scriptPathFragment}"]`);
	await expect(script, `expected dev transform script containing ${scriptPathFragment}`).toHaveCount(1);
	return script;
}

/** Makes one GET request and throws with the status and response excerpt for non-2xx results. */
export async function requestGetAndWait(request: Pick<APIRequestContext, 'get'>, href: string, timeout = 30000) {
	const response = await request.get(href, { timeout });
	if (response.ok()) return response;

	const bodyExcerpt = (await response.text()).trim().slice(0, 300);
	const details = bodyExcerpt ? `: ${bodyExcerpt}` : '';
	throw new Error(`GET ${href} returned HTTP ${response.status()}${details}`);
}

/**
 * Waits until the HMR client of the page has connected; start it before the page navigates.
 *
 * @remarks
 * The server drops an update no client is connected to receive, so a test that edits a file waits for the open
 * handler of the socket, not for the socket.
 */
export function startEcopagesHmrConnectionWatch(page: Page, timeout = HMR_CLIENT_CONNECT_TIMEOUT_MS): Promise<void> {
	return waitForHmrConnected(page, timeout);
}

const HMR_TIMING_ENABLED = process.env.ECOPAGES_E2E_HMR_TIMING === 'true';

/** Optional phase logger for HMR E2E investigations. */
export function createHmrPhaseTimer(testName: string) {
	const startedAt = Date.now();
	const marks = new Map<string, number>();

	return {
		mark(phase: string) {
			if (!HMR_TIMING_ENABLED) {
				return;
			}

			const now = Date.now();
			marks.set(phase, now);
			const sinceStart = now - startedAt;
			const previousPhase = [...marks.keys()].at(-2);
			const sincePrevious =
				previousPhase && marks.has(previousPhase) ? now - (marks.get(previousPhase) ?? now) : sinceStart;

			console.log(`[e2e-hmr-timing] ${testName} :: ${phase} +${sincePrevious}ms (total ${sinceStart}ms)`);
		},
	};
}
