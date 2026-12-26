import { defineConfig, devices } from '@playwright/test';
import { configurePlaywrightColorEnv } from './e2e/playwright/playwright-color-env.mjs';
import './e2e/playwright/strip-inherited-pwdebug.mjs';

configurePlaywrightColorEnv(process.env);

/**
 * @remarks
 * Every docs page loads an analytics script from another host, and `toHaveURL()` with a function waits for the `load`
 * event, which waits for that host. No name but `localhost` resolves here, so a slow host cannot fail a test. A
 * `page.route()` still answers such a request.
 */
export default defineConfig({
	testDir: './e2e/fixtures/docs',
	testMatch: '**/*.test.e2e.ts',
	fullyParallel: true,
	workers: '100%',
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 2 : 0,
	failOnFlakyTests: !!process.env.CI,
	reporter: 'list',
	use: {
		headless: true,
		trace: 'on-first-retry',
		launchOptions: { args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'] },
	},
	projects: [
		{
			name: 'docs-e2e',
			use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:4009' },
		},
	],
	webServer: {
		command: 'pnpm --filter @ecopages/docs run build && pnpm --filter @ecopages/docs run preview',
		url: 'http://localhost:4009',
		timeout: 300_000,
		reuseExistingServer: !process.env.CI,
		env: {
			NODE_ENV: 'production',
			ECOPAGES_PORT: '4009',
			ECOPAGES_PREVIEW_SERVE_ONLY: 'true',
		},
	},
});
