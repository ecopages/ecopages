import type { Page } from '@playwright/test';

/** Collects uncaught errors, and what a client runtime logs, which is where React reports a hydration mismatch. */
export function collectReports(page: Page): string[] {
	const reports: string[] = [];
	page.on('pageerror', (error) => reports.push(error.message));
	page.on('console', (message) => {
		if (['error', 'warning'].includes(message.type())) reports.push(message.text());
	});
	return reports;
}
