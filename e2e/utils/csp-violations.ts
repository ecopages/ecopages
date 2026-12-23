import type { Page } from '@playwright/test';

/** Records the directive of every Content Security Policy violation of `page`. Call it before the page loads. */
export async function watchCspViolations(page: Page): Promise<() => Promise<string[]>> {
	await page.addInitScript(() => {
		const violations: string[] = [];
		Object.assign(window, { cspViolations: violations });
		document.addEventListener('securitypolicyviolation', (event) => violations.push(event.violatedDirective));
	});
	return () => page.evaluate(() => (window as unknown as { cspViolations: string[] }).cspViolations);
}
