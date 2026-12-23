import { expect, type Page, type Request } from '@playwright/test';

type MarkedWindow = Window & { __ecoSameDocument__?: true };

/**
 * Starts watching for a full document load, and returns the check that none happened since.
 *
 * @remarks
 * Call it once the page is ready and before the edit it guards. The mark lives on the document's `window`, so a
 * document that replaced it has none. The navigation requests cover a reload that has started but not committed
 * when the check runs, while the marked document is still on screen. A soft reload fetches the page, which is not a
 * navigation request, so it passes.
 */
export async function watchForDocumentReload(page: Page): Promise<() => Promise<void>> {
	const navigations: string[] = [];
	page.on('request', (request: Request) => {
		if (request.isNavigationRequest() && request.frame() === page.mainFrame()) navigations.push(request.url());
	});
	await page.evaluate(() => {
		(window as MarkedWindow).__ecoSameDocument__ = true;
	});

	return async () => {
		const sameDocument = await page.evaluate(() => (window as MarkedWindow).__ecoSameDocument__ === true);
		expect({ sameDocument, navigations }, 'the page updated without a full document reload').toEqual({
			sameDocument: true,
			navigations: [],
		});
	};
}
