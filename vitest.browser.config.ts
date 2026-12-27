import './e2e/playwright/strip-inherited-pwdebug.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineProject } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import { readHydrationScript } from './packages/integrations/solid/src/solid-internals/hydration-script.ts';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineProject({
	resolve: {
		alias: {
			'@': path.resolve(rootDir, 'apps/docs/src'),
		},
	},
	/**
	 * @remarks
	 * Vite pre-bundles a dependency the first time a module imports it. On a cold cache that happens while other test
	 * files are loading, Vite reloads the tester page, and the file loading at that moment fails to import
	 * (`Cannot read properties of undefined (reading 'config')`). A dependency a browser test imports is listed here
	 * so it is bundled before the first file runs. It must be resolvable from the repository root, so the root
	 * `package.json` declares it.
	 *
	 * Solid ships ES modules and only `@ecopages/solid` declares it, so it is left out of pre-bundling.
	 */
	optimizeDeps: {
		include: ['@ecopages/scripts-injector/global', '@ecopages/scripts-injector/triggers'],
		exclude: ['solid-js', '@solidjs/web', '@solidjs/signals'],
	},
	/**
	 * @remarks
	 * Every Ecopages browser build defines the app's Base Path and its `baseUrl` as the page's origin; the tests run at
	 * the origin root. In Vite's dev server a
	 * `process.env.*` define is set on a global `process.env` at startup rather than inlined, so a test runs under a
	 * Base Path by setting the key there (`stubBasePath()` in `packages/core/src/utils/base-path.test-utils.ts`).
	 */
	define: {
		'process.env.__ECOPAGES_BASE_PATH__': JSON.stringify(''),
		'process.env.__ECOPAGES_BASE_URL__': 'globalThis.location.origin',
	},
	test: {
		name: 'browser',
		provide: { solidHydrationScript: readHydrationScript() },
		unstubEnvs: true,
		unstubGlobals: true,
		restoreMocks: true,
		include: [
			'packages/**/*.test.browser.ts',
			'packages/**/*.test.browser.tsx',
			'apps/**/*.test.browser.ts',
			'apps/**/*.test.browser.tsx',
			'templates/docs-starter/**/*.test.browser.ts',
		],
		benchmark: {
			include: [],
		},
		browser: {
			enabled: true,
			provider: playwright(),
			headless: true,
			ui: false,
			instances: [{ browser: 'chromium' }],
		},
	},
});
