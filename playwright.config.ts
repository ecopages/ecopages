import { execFileSync } from 'node:child_process';
import path from 'node:path';
import {
	defineConfig,
	devices,
	type PlaywrightTestOptions,
	type PlaywrightWorkerOptions,
	type Project,
} from '@playwright/test';
import type { AppOptions } from './e2e/app-fixture.ts';
import { configurePlaywrightColorEnv } from './e2e/playwright/playwright-color-env.mjs';
import './e2e/playwright/strip-inherited-pwdebug.mjs';
import { readTemplateManifest } from './scripts/template-manifest.ts';

configurePlaywrightColorEnv(process.env);

const chrome = devices['Desktop Chrome'];

type AppProject = Project<PlaywrightTestOptions, PlaywrightWorkerOptions & { appOptions: AppOptions | undefined }>;

/**
 * Opens every template: from its production build, and also in development when it uses React or Solid, whose hydration
 * differs between the two. The production build also has every page checked for its width and its contrast.
 *
 * @remarks
 * The projects come from the template manifest, so a new template is tested without a change here.
 */
const templateProjects = readTemplateManifest().templates.flatMap((template) => {
	const serves = template.integrations.some((integration) => ['react', 'solid'].includes(integration))
		? (['dev', 'moved-start'] as const)
		: (['moved-start'] as const);
	return serves.map((serve): AppProject => ({
		name: `template-${template.id}-control-${serve === 'dev' ? 'dev' : 'start'}-e2e`,
		testMatch: [
			'e2e/fixtures/templates/controls.test.e2e.ts',
			`e2e/fixtures/templates/${template.id}.test.e2e.ts`,
			...(serve === 'moved-start' ? ['e2e/fixtures/templates/pages.test.e2e.ts'] : []),
		],
		timeout: 60_000,
		use: {
			...chrome,
			appOptions: {
				source: `templates/${template.source}`,
				appPath: template.packageDirectory,
				serve,
				...(template.id === 'electrobun' ? { runtime: 'bun', host: '127.0.0.1' } : {}),
				env: { BETTER_AUTH_SECRET: 'a-secret-for-the-template-browser-tests', CATALOG_SIZE: 'small' },
			},
		},
	}));
});

const projects: AppProject[] = [
	...templateProjects,
	{
		name: 'browser-router-e2e',
		testMatch: 'e2e/fixtures/browser-router/**/*.test.e2e.ts',
		testIgnore: [
			'e2e/fixtures/browser-router/hmr-soft-reload.dev.test.e2e.ts',
			'e2e/fixtures/browser-router/toolbar-failure.dev.test.e2e.ts',
			'e2e/fixtures/browser-router/navigation-coordinator.dev.test.e2e.ts',
			'e2e/fixtures/browser-router/cache-control.start.test.e2e.ts',
		],
		use: { ...chrome, baseURL: 'http://localhost:4002' },
	},
	{
		name: 'browser-router-cache-control-start-e2e',
		testMatch: 'e2e/fixtures/browser-router/cache-control.start.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/browser-router', serve: 'moved-start' } },
	},
	{
		name: 'browser-router-hmr-dev-e2e',
		testMatch: [
			'e2e/fixtures/browser-router/hmr-soft-reload.dev.test.e2e.ts',
			'e2e/fixtures/browser-router/toolbar-failure.dev.test.e2e.ts',
			'e2e/fixtures/browser-router/navigation-coordinator.dev.test.e2e.ts',
		],
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/browser-router' } },
	},
	{
		name: 'base-path-dev-e2e',
		testMatch: 'e2e/fixtures/base-path/*.dev.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/base-path' } },
	},
	{
		name: 'base-path-start-e2e',
		testMatch: 'e2e/fixtures/base-path/*.start.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/base-path', serve: 'moved-start' } },
	},
	{
		name: 'core-hmr-dev-e2e',
		testMatch: 'e2e/fixtures/core-hmr/hmr.dev.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/core-hmr' } },
	},
	{
		name: 'core-hmr-postcss-dev-e2e',
		testMatch: 'e2e/fixtures/core-hmr/hmr.postcss.dev.test.e2e.ts',
		timeout: 60_000,
		use: {
			...chrome,
			appOptions: { source: 'e2e/fixtures/core-hmr', configFile: 'eco.config.postcss.ts' },
		},
	},
	{
		name: 'cross-integration-dev-e2e',
		testMatch: 'playground/kitchen-sink/e2e/**/*.test.e2e.ts',
		testIgnore: [
			'playground/kitchen-sink/e2e/**/*.preview.test.e2e.ts',
			'playground/kitchen-sink/e2e/*-hmr.test.e2e.ts',
			'playground/kitchen-sink/e2e/*.fresh-dev.test.e2e.ts',
			'playground/kitchen-sink/e2e/*.start.test.e2e.ts',
			'playground/kitchen-sink/e2e/*.linked-dev.test.e2e.ts',
			'playground/kitchen-sink/e2e/rapid-navigation.test.e2e.ts',
		],
		timeout: 90_000,
		use: { ...chrome, baseURL: 'http://localhost:4007' },
	},
	{
		name: 'cross-integration-rapid-navigation-dev-e2e',
		testMatch: 'playground/kitchen-sink/e2e/rapid-navigation.test.e2e.ts',
		workers: 1,
		timeout: 90_000,
		use: {
			...chrome,
			appOptions: {
				source: 'playground/kitchen-sink',
				env: { ECOPAGES_CROSS_INTEGRATION_E2E: 'true' },
			},
		},
	},
	{
		name: 'cross-integration-bun-parity-e2e',
		testMatch: 'playground/kitchen-sink/e2e/parity.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, baseURL: 'http://localhost:4013' },
	},
	{
		name: 'cross-integration-bun-build-e2e',
		testMatch: 'playground/kitchen-sink/e2e/dependency-discovery.preview.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, baseURL: 'http://localhost:4011' },
	},
	{
		name: 'cross-integration-hmr-node-e2e',
		testMatch: 'playground/kitchen-sink/e2e/*-hmr.test.e2e.ts',
		fullyParallel: true,
		workers: 2,
		timeout: 90_000,
		use: {
			...chrome,
			appOptions: {
				source: 'playground/kitchen-sink',
				env: { ECOPAGES_CROSS_INTEGRATION_E2E: 'true', ECOPAGES_WATCH_CHANGE_DEBOUNCE_MS: '0' },
			},
		},
	},
	{
		name: 'cross-integration-linked-package-dev-e2e',
		testMatch: 'playground/kitchen-sink/e2e/*.linked-dev.test.e2e.ts',
		timeout: 90_000,
		use: {
			...chrome,
			appOptions: {
				source: 'playground/kitchen-sink',
				env: { ECOPAGES_CROSS_INTEGRATION_E2E: 'true', ECOPAGES_WATCH_CHANGE_DEBOUNCE_MS: '0' },
				linkOutside: ['@ecopages/testing'],
			},
		},
	},
	{
		name: 'cross-integration-fresh-dev-e2e',
		testMatch: 'playground/kitchen-sink/e2e/*.fresh-dev.test.e2e.ts',
		timeout: 90_000,
		use: {
			...chrome,
			appOptions: { source: 'playground/kitchen-sink', env: { ECOPAGES_CROSS_INTEGRATION_E2E: 'true' } },
		},
	},
	{
		name: 'cross-integration-moved-start-e2e',
		testMatch: 'playground/kitchen-sink/e2e/*.start.test.e2e.ts',
		testIgnore: 'playground/kitchen-sink/e2e/start-closure.start.test.e2e.ts',
		workers: 1,
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'playground/kitchen-sink', serve: 'moved-start' } },
	},
	{
		name: 'start-closure-e2e',
		testMatch: 'playground/kitchen-sink/e2e/start-closure.start.test.e2e.ts',
		timeout: 180_000,
		use: { ...chrome },
	},
	{
		name: 'start-closure-bun-e2e',
		testMatch: 'playground/kitchen-sink/e2e/start-closure.start.test.e2e.ts',
		timeout: 180_000,
		use: { ...chrome, appOptions: { source: 'playground/kitchen-sink', runtime: 'bun' } },
	},
	{
		name: 'cross-integration-preview-e2e',
		testMatch: 'playground/kitchen-sink/e2e/**/*.preview.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, baseURL: 'http://localhost:4008' },
	},
	{
		name: 'eco-blog-e2e',
		testMatch: 'playground/eco-blog/e2e/**/*.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, baseURL: 'http://localhost:4622' },
	},
	{
		name: 'endpoints-only-e2e',
		testMatch: 'e2e/fixtures/endpoints-only/**/*.test.e2e.ts',
		testIgnore: ['e2e/fixtures/endpoints-only/**/*.dev.test.e2e.ts'],
		use: { ...chrome, baseURL: 'http://localhost:4621' },
	},
	{
		name: 'endpoints-only-dev-e2e',
		testMatch: 'e2e/fixtures/endpoints-only/**/*.dev.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/endpoints-only' } },
	},
	{
		name: 'html-pages-e2e',
		testMatch: 'e2e/fixtures/html-pages/**/*.test.e2e.ts',
		testIgnore: ['e2e/fixtures/html-pages/**/*.dev.test.e2e.ts'],
		use: { ...chrome, baseURL: 'http://localhost:4620' },
	},
	{
		name: 'html-pages-dev-e2e',
		testMatch: 'e2e/fixtures/html-pages/**/*.dev.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/html-pages' } },
	},
	{
		name: 'response-headers-dev-e2e',
		testMatch: 'e2e/fixtures/response-headers/*.dev.test.e2e.ts',
		timeout: 60_000,
		use: {
			...chrome,
			appOptions: { source: 'e2e/fixtures/html-pages', configFile: 'eco.config.headers.ts' },
		},
	},
	{
		name: 'response-headers-preview-e2e',
		testMatch: 'e2e/fixtures/response-headers/*.preview.test.e2e.ts',
		use: { ...chrome, baseURL: 'http://localhost:4624' },
	},
	{
		name: 'react-production-start-preview-e2e',
		testMatch: 'e2e/fixtures/react-production-start/react-production-start.preview.test.e2e.ts',
		use: { ...chrome, baseURL: 'http://localhost:4628' },
	},
	{
		name: 'react-production-start-moved-e2e',
		testMatch: 'e2e/fixtures/react-production-start/react-production-start.moved.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/react-production-start', serve: 'moved-start' } },
	},
	{
		name: 'react-production-start-dev-e2e',
		testMatch: 'e2e/fixtures/react-production-start/react-production-start.dev.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/react-production-start' } },
	},
	{
		name: 'web-workers-dev-e2e',
		testMatch: 'e2e/fixtures/web-workers/web-workers.dev.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/web-workers' } },
	},
	{
		name: 'web-workers-preview-e2e',
		testMatch: 'e2e/fixtures/web-workers/web-workers.test.e2e.ts',
		use: { ...chrome, baseURL: 'http://localhost:4626' },
	},
	{
		name: 'web-workers-start-e2e',
		testMatch: [
			'e2e/fixtures/web-workers/web-workers.test.e2e.ts',
			'e2e/fixtures/web-workers/web-workers.output.test.e2e.ts',
		],
		use: { ...chrome, baseURL: 'http://localhost:4627' },
	},
	{
		name: 'lazy-custom-element-dev-e2e',
		testMatch: 'e2e/fixtures/lazy-custom-element/lazy-custom-element.dev.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/lazy-custom-element' } },
	},
	{
		name: 'lazy-custom-element-preview-e2e',
		testMatch: 'e2e/fixtures/lazy-custom-element/lazy-custom-element.test.e2e.ts',
		use: { ...chrome, baseURL: 'http://localhost:4644' },
	},
	{
		name: 'streaming-start-e2e',
		testMatch: 'e2e/fixtures/streaming/streaming.test.e2e.ts',
		use: { ...chrome, baseURL: 'http://localhost:4645' },
	},
	{
		name: 'streaming-dev-e2e',
		testMatch: 'e2e/fixtures/streaming/streaming.dev.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/streaming' } },
	},
	{
		name: 'react-islands-dev-e2e',
		testMatch: 'e2e/fixtures/react-islands/react-islands.dev.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/react-islands' } },
	},
	{
		name: 'react-islands-start-e2e',
		testMatch: 'e2e/fixtures/react-islands/react-islands.start.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/react-islands', serve: 'moved-start' } },
	},
	{
		name: 'react-islands-router-start-e2e',
		testMatch: 'e2e/fixtures/react-islands/react-islands.router.test.e2e.ts',
		timeout: 60_000,
		use: {
			...chrome,
			appOptions: {
				source: 'e2e/fixtures/react-islands',
				serve: 'moved-start',
				env: { ECOPAGES_E2E_REACT_ROUTER: 'true' },
			},
		},
	},
	{
		name: 'react-server-dev-e2e',
		testMatch: 'playground/react-server/e2e/*.dev.test.e2e.ts',
		workers: 1,
		timeout: 60_000,
		use: {
			...chrome,
			appOptions: {
				source: 'playground/react-server',
				linkOutside: ['playground-react-server-shared'],
				install: ['playground-react-server-kit'],
			},
		},
	},
	{
		name: 'react-server-start-e2e',
		testMatch: 'playground/react-server/e2e/*.start.test.e2e.ts',
		workers: 1,
		timeout: 60_000,
		use: {
			...chrome,
			appOptions: {
				source: 'playground/react-server',
				serve: 'moved-start',
				install: ['playground-react-server-kit'],
			},
		},
	},
	{
		name: 'react-server-bun-start-e2e',
		testMatch: 'playground/react-server/e2e/*.start.test.e2e.ts',
		workers: 1,
		timeout: 60_000,
		use: {
			...chrome,
			appOptions: {
				source: 'playground/react-server',
				serve: 'moved-start',
				runtime: 'bun',
				install: ['playground-react-server-kit'],
			},
		},
	},
	...(['dev', 'moved-start'] as const).map((serve): AppProject => ({
		name: `react-server-no-router-${serve === 'dev' ? 'dev' : 'start'}-e2e`,
		testMatch: 'playground/react-server/e2e/*.plain.test.e2e.ts',
		timeout: 60_000,
		use: {
			...chrome,
			appOptions: { source: 'playground/react-server', serve, env: { DEMO_ROUTER: 'off' } },
		},
	})),
	{
		name: 'react-islands-html-start-e2e',
		testMatch: 'e2e/fixtures/react-islands/react-islands.html.test.e2e.ts',
		timeout: 60_000,
		use: {
			...chrome,
			appOptions: {
				source: 'e2e/fixtures/react-islands',
				serve: 'moved-start',
				env: { ECOPAGES_E2E_REACT_ROUTER: 'true', ECOPAGES_E2E_REACT_HTML: 'true' },
			},
		},
	},
	{
		name: 'react-streaming-dev-e2e',
		testMatch: 'e2e/fixtures/react-streaming/react-streaming.dev.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/react-streaming' } },
	},
	{
		name: 'react-streaming-start-e2e',
		testMatch: 'e2e/fixtures/react-streaming/react-streaming.test.e2e.ts',
		use: { ...chrome, baseURL: 'http://localhost:4650' },
	},
	{
		name: 'react-streaming-router-start-e2e',
		testMatch: 'e2e/fixtures/react-streaming/react-streaming.test.e2e.ts',
		use: { ...chrome, baseURL: 'http://localhost:4651' },
	},
	{
		name: 'react-streaming-bun-start-e2e',
		testMatch: 'e2e/fixtures/react-streaming/react-streaming.test.e2e.ts',
		use: { ...chrome, baseURL: 'http://localhost:4652' },
	},
	{
		name: 'solid-start-e2e',
		testMatch: 'e2e/fixtures/solid/solid{,.foreign,.islands,.router,.streaming}.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/solid', serve: 'moved-start' } },
	},
	{
		name: 'solid-start-bun-e2e',
		testMatch: 'e2e/fixtures/solid/solid{,.foreign,.islands,.router,.streaming}.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/solid', serve: 'moved-start', runtime: 'bun' } },
	},
	{
		name: 'solid-dev-e2e',
		testMatch: 'e2e/fixtures/solid/solid{,.dev,.foreign,.islands,.router}.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/solid' } },
	},
	{
		name: 'solid-static-start-e2e',
		testMatch: 'e2e/fixtures/solid/solid.static.test.e2e.ts',
		timeout: 60_000,
		use: {
			...chrome,
			appOptions: {
				source: 'e2e/fixtures/solid',
				serve: 'moved-start',
				env: { ECOPAGES_E2E_SOLID_STATIC_PAGES: 'true' },
			},
		},
	},
	{
		name: 'solid-static-dev-e2e',
		testMatch: 'e2e/fixtures/solid/solid.static{,.dev}.test.e2e.ts',
		timeout: 60_000,
		use: {
			...chrome,
			appOptions: { source: 'e2e/fixtures/solid', env: { ECOPAGES_E2E_SOLID_STATIC_PAGES: 'true' } },
		},
	},
	{
		name: 'solid-only-start-e2e',
		testMatch: 'e2e/fixtures/solid-only/solid-only.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/solid-only', serve: 'moved-start' } },
	},
	{
		name: 'solid-only-dev-e2e',
		testMatch: 'e2e/fixtures/solid-only/solid-only{,.dev}.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/solid-only' } },
	},
	{
		name: 'recipe-wasm-threads-dev-e2e',
		testMatch: 'e2e/fixtures/recipes/wasm-threads.dev.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'examples/recipes/wasm-threads' } },
	},
	{
		name: 'recipe-wasm-threads-preview-e2e',
		testMatch: 'e2e/fixtures/recipes/wasm-threads.preview.test.e2e.ts',
		use: { ...chrome, baseURL: 'http://localhost:4640' },
	},
	{
		name: 'template-ecoshop-start-e2e',
		testMatch: 'e2e/fixtures/templates/ecoshop.start.test.e2e.ts',
		fullyParallel: false,
		timeout: 120_000,
		use: {
			...chrome,
			appOptions: {
				source: 'templates/ecoshop',
				serve: 'moved-start',
				env: { SHOPIFY_WEBHOOK_SECRET: 'whsec-ecoshop-e2e' },
			},
		},
	},
	{
		name: 'template-ecoshop-dev-e2e',
		testMatch: 'e2e/fixtures/templates/ecoshop.dev.test.e2e.ts',
		fullyParallel: false,
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'templates/ecoshop' } },
	},
	{
		name: 'recipe-auth-gate-dev-e2e',
		testMatch: 'e2e/fixtures/recipes/auth-gate.dev.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'examples/recipes/auth-gate' } },
	},
	{
		name: 'recipe-auth-gate-start-e2e',
		testMatch: 'e2e/fixtures/recipes/auth-gate.start.test.e2e.ts',
		use: { ...chrome, baseURL: 'http://localhost:4641' },
	},
	{
		name: 'recipe-components-and-layouts-dev-e2e',
		testMatch: 'e2e/fixtures/recipes/components-and-layouts.dev.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'examples/recipes/components-and-layouts' } },
	},
	{
		name: 'recipe-components-and-layouts-preview-e2e',
		testMatch: 'e2e/fixtures/recipes/components-and-layouts.preview.test.e2e.ts',
		use: { ...chrome, baseURL: 'http://localhost:4642' },
	},
	{
		name: 'recipe-gfm-dev-e2e',
		testMatch: 'e2e/fixtures/recipes/gfm.dev.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'examples/recipes/gfm' } },
	},
	{
		name: 'recipe-gfm-preview-e2e',
		testMatch: 'e2e/fixtures/recipes/gfm.preview.test.e2e.ts',
		use: { ...chrome, baseURL: 'http://localhost:4643' },
	},
	{
		name: 'template-eco-commerce-dev-e2e',
		testMatch: 'e2e/fixtures/templates/eco-commerce*.dev.test.e2e.ts',
		timeout: 60_000,
		workers: 2,
		use: { ...chrome, appOptions: { source: 'templates/eco-commerce' } },
	},
	{
		name: 'template-eco-commerce-start-e2e',
		testMatch: 'e2e/fixtures/templates/eco-commerce.start.test.e2e.ts',
		fullyParallel: false,
		timeout: 120_000,
		use: {
			...chrome,
			appOptions: {
				source: 'templates/eco-commerce',
				serve: 'moved-start',
				env: { CATALOG_SIZE: 'small', REVALIDATE_TOKEN: 'eco-commerce-e2e' },
			},
		},
	},
	{
		name: 'template-docs-starter-dev-e2e',
		testMatch: 'e2e/fixtures/templates/docs-starter*.dev.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'templates/docs-starter' } },
	},
	{
		name: 'react-router-preview-e2e',
		testMatch: 'e2e/fixtures/react-router/persist-layouts.test.e2e.ts',
		use: { ...chrome, baseURL: 'http://localhost:4004' },
	},
	{
		name: 'react-router-browser-build-start-e2e',
		testMatch: 'e2e/fixtures/react-router/browser-build.production.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/react-router', serve: 'moved-start' } },
	},
	{
		name: 'browser-module-identity-dev-e2e',
		testMatch: 'e2e/fixtures/react-router/browser-module-identity.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/react-router' } },
	},
	{
		name: 'browser-build-reload-dev-e2e',
		testMatch: 'e2e/fixtures/react-router/browser-build-reload.dev.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/react-router' } },
	},
	{
		name: 'browser-build-outdated-files-dev-e2e',
		testMatch: 'e2e/fixtures/react-router/browser-build-outdated-files.dev.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/react-router' } },
	},
	{
		name: 'browser-build-outdated-entry-dev-e2e',
		testMatch: 'e2e/fixtures/react-router/browser-build-outdated-entry.dev.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/react-router' } },
	},
	{
		name: 'browser-build-outdated-chunk-dev-e2e',
		testMatch: 'e2e/fixtures/react-router/browser-build-outdated-chunk.dev.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/react-router' } },
	},
	{
		name: 'react-router-cycle-hmr-dev-e2e',
		testMatch: 'e2e/fixtures/react-router/cycle-hmr.dev.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/react-router' } },
	},
	{
		name: 'browser-build-navigation-dev-e2e',
		testMatch: 'e2e/fixtures/react-router/browser-build-navigation.dev.test.e2e.ts',
		timeout: 60_000,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/react-router' } },
	},
	{
		name: 'react-router-persist-layouts-dev-e2e',
		testMatch: 'e2e/fixtures/react-router/persist-layouts-hmr.test.e2e.ts',
		timeout: 60_000,
		use: {
			...chrome,
			appOptions: { source: 'e2e/fixtures/react-router', env: { ECOPAGES_PERSIST_LAYOUTS: 'true' } },
		},
	},
	{
		name: 'css-modules-dev-e2e',
		testMatch: 'e2e/fixtures/css-modules/**/*.test.e2e.ts',
		timeout: 90_000,
		use: {
			...chrome,
			appOptions: { source: 'e2e/fixtures/css-modules' },
		},
	},
	{
		name: 'react-lazy-first-load-e2e',
		testMatch: 'e2e/fixtures/react-lazy-first-load/**/*.test.e2e.ts',
		timeout: 60_000,
		workers: 1,
		use: {
			...chrome,
			appOptions: { source: 'e2e/fixtures/react-lazy-first-load' },
		},
	},
	{
		name: 'react-direct-hmr-dev-e2e',
		testMatch: 'e2e/fixtures/react-direct-hmr/**/*.test.e2e.ts',
		timeout: 60_000,
		workers: 1,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/react-direct-hmr' } },
	},
	{
		name: 'module-identity-dev-e2e',
		testMatch: 'e2e/fixtures/module-identity/**/*.test.e2e.ts',
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/module-identity' } },
	},
	{
		name: 'module-identity-bun-dev-e2e',
		testMatch: 'e2e/fixtures/module-identity/**/*.test.e2e.ts',
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/module-identity', runtime: 'bun' } },
	},
	{
		name: 'module-identity-start-e2e',
		testMatch: 'e2e/fixtures/module-identity/**/*.test.e2e.ts',
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/module-identity', serve: 'moved-start' } },
	},
	{
		name: 'module-identity-bun-start-e2e',
		testMatch: 'e2e/fixtures/module-identity/**/*.test.e2e.ts',
		use: {
			...chrome,
			appOptions: { source: 'e2e/fixtures/module-identity', serve: 'moved-start', runtime: 'bun' },
		},
	},
	{
		name: 'react-direct-hmr-bun-parity-e2e',
		testMatch: 'e2e/fixtures/react-direct-hmr/**/*.test.e2e.ts',
		timeout: 60_000,
		workers: 1,
		use: { ...chrome, appOptions: { source: 'e2e/fixtures/react-direct-hmr', runtime: 'bun' } },
	},
	{
		name: 'imported-views-dev-e2e',
		testMatch: 'e2e/fixtures/imported-views/**/*.test.e2e.ts',
		timeout: 90_000,
		use: {
			...chrome,
			appOptions: {
				source: 'e2e/fixtures/imported-views',
				env: { ECOPAGES_WATCH_CHANGE_DEBOUNCE_MS: '0' },
			},
		},
	},
	{
		name: 'imported-views-bun-parity-e2e',
		testMatch: 'e2e/fixtures/imported-views/**/*.test.e2e.ts',
		timeout: 90_000,
		use: {
			...chrome,
			appOptions: {
				source: 'e2e/fixtures/imported-views',
				runtime: 'bun',
				env: { ECOPAGES_WATCH_CHANGE_DEBOUNCE_MS: '0' },
			},
		},
	},
];

type ProjectWebServer = {
	projects: readonly string[];
	command: string;
	cwd?: string;
	url: string;
	timeout: number;
	reuseExistingServer: boolean;
	env?: Record<string, string>;
};

const projectWebServers: ProjectWebServer[] = [
	{
		projects: ['browser-router-e2e'],
		command: 'node ../../../packages/ecopages/bin/cli.js preview --runtime node --port 4002',
		cwd: 'e2e/fixtures/browser-router',
		url: 'http://localhost:4002',
		timeout: 180_000,
		reuseExistingServer: !process.env.CI,
		env: { NODE_ENV: 'production', ECOPAGES_PORT: '4002', ECOPAGES_E2E_ARTIFACT_SCOPE: 'browser-router-e2e' },
	},
	{
		projects: ['cross-integration-dev-e2e'],
		command: 'node ../../packages/ecopages/bin/cli.js dev --runtime node --port 4007',
		cwd: 'playground/kitchen-sink',
		url: 'http://localhost:4007',
		timeout: 180_000,
		reuseExistingServer: !process.env.CI,
		env: {
			ECOPAGES_PORT: '4007',
			ECOPAGES_E2E_ARTIFACT_SCOPE: 'cross-integration-dev',
			ECOPAGES_CROSS_INTEGRATION_E2E: 'true',
		},
	},
	{
		projects: ['cross-integration-bun-parity-e2e'],
		command: 'node ../../packages/ecopages/bin/cli.js dev --runtime bun --port 4013',
		cwd: 'playground/kitchen-sink',
		url: 'http://localhost:4013',
		timeout: 45_000,
		reuseExistingServer: !process.env.CI,
		env: {
			ECOPAGES_PORT: '4013',
			ECOPAGES_E2E_ARTIFACT_SCOPE: 'cross-integration-bun-parity',
			ECOPAGES_CROSS_INTEGRATION_E2E: 'true',
		},
	},
	{
		projects: ['cross-integration-bun-build-e2e'],
		command: 'pnpm run build:bun && node ../../packages/ecopages/bin/cli.js preview --runtime bun --port 4011',
		cwd: 'playground/kitchen-sink',
		url: 'http://localhost:4011',
		timeout: 300_000,
		reuseExistingServer: !process.env.CI,
		env: {
			NODE_ENV: 'production',
			ECOPAGES_PORT: '4011',
			ECOPAGES_PREVIEW_SERVE_ONLY: 'true',
			ECOPAGES_E2E_ARTIFACT_SCOPE: 'cross-integration-bun-build',
			ECOPAGES_CROSS_INTEGRATION_E2E: 'true',
		},
	},
	{
		projects: ['cross-integration-preview-e2e'],
		command: 'pnpm run build:node && node ../../packages/ecopages/bin/cli.js preview --runtime node --port 4008',
		cwd: 'playground/kitchen-sink',
		url: 'http://localhost:4008',
		timeout: 300_000,
		reuseExistingServer: !process.env.CI,
		env: {
			NODE_ENV: 'production',
			ECOPAGES_PORT: '4008',
			ECOPAGES_PREVIEW_SERVE_ONLY: 'true',
			ECOPAGES_CROSS_INTEGRATION_E2E: 'true',
		},
	},
	{
		projects: ['eco-blog-e2e'],
		command:
			"node -e \"require('node:fs').rmSync('e2e.db', { force: true })\" && pnpm run db:setup && node ../../packages/ecopages/bin/cli.js build --runtime node && node ../../packages/ecopages/bin/cli.js start --runtime node --port 4622",
		cwd: 'playground/eco-blog',
		url: 'http://localhost:4622/login',
		timeout: 240_000,
		reuseExistingServer: !process.env.CI,
		env: {
			NODE_ENV: 'production',
			ECOPAGES_PORT: '4622',
			ECOPAGES_BASE_URL: 'http://localhost:4622',
			BETTER_AUTH_URL: 'http://localhost:4622',
			BETTER_AUTH_SECRET: 'a-secret-for-the-eco-blog-browser-tests',
			DATABASE_URL: 'file:e2e.db',
		},
	},
	{
		projects: ['endpoints-only-e2e'],
		command:
			'node ../../../packages/ecopages/bin/cli.js build --runtime node && ECOPAGES_E2E_FORBID_GENERATED_FILES=1 node ../../../packages/ecopages/bin/cli.js start --runtime node --port 4621 --dist-dir dist-endpoints-only-e2e',
		cwd: 'e2e/fixtures/endpoints-only',
		url: 'http://localhost:4621/health',
		timeout: 180_000,
		reuseExistingServer: !process.env.CI,
		env: {
			NODE_ENV: 'production',
			ECOPAGES_PORT: '4621',
			ECOPAGES_E2E_ARTIFACT_SCOPE: 'endpoints-only-e2e',
		},
	},
	{
		projects: ['html-pages-e2e'],
		command:
			'node ../../../packages/ecopages/bin/cli.js build --runtime node && node ../../../packages/ecopages/bin/cli.js preview --runtime node --port 4620',
		cwd: 'e2e/fixtures/html-pages',
		url: 'http://localhost:4620',
		timeout: 180_000,
		reuseExistingServer: !process.env.CI,
		env: {
			NODE_ENV: 'production',
			ECOPAGES_PORT: '4620',
			ECOPAGES_E2E_ARTIFACT_SCOPE: 'html-pages-e2e',
			ECOPAGES_PREVIEW_SERVE_ONLY: 'true',
		},
	},
	{
		projects: ['response-headers-preview-e2e'],
		command:
			'node ../../../packages/ecopages/bin/cli.js build --runtime node && node ../../../packages/ecopages/bin/cli.js preview --runtime node --port 4624',
		cwd: 'e2e/fixtures/html-pages',
		url: 'http://localhost:4624',
		timeout: 180_000,
		reuseExistingServer: !process.env.CI,
		env: {
			NODE_ENV: 'production',
			ECOPAGES_PORT: '4624',
			ECOPAGES_CONFIG_FILE: 'eco.config.headers.ts',
			ECOPAGES_E2E_ARTIFACT_SCOPE: 'response-headers-e2e',
			ECOPAGES_PREVIEW_SERVE_ONLY: 'true',
		},
	},
	{
		projects: ['react-production-start-preview-e2e'],
		command: 'node ../../../packages/ecopages/bin/cli.js preview --runtime node --port 4628',
		cwd: 'e2e/fixtures/react-production-start',
		url: 'http://localhost:4628',
		timeout: 180_000,
		reuseExistingServer: !process.env.CI,
		env: {
			NODE_ENV: 'production',
			ECOPAGES_PORT: '4628',
			ECOPAGES_E2E_ARTIFACT_SCOPE: 'react-production-start-preview-e2e',
		},
	},
	{
		projects: ['lazy-custom-element-preview-e2e'],
		command: 'node ../../../packages/ecopages/bin/cli.js preview --runtime node --port 4644',
		cwd: 'e2e/fixtures/lazy-custom-element',
		url: 'http://localhost:4644',
		timeout: 180_000,
		reuseExistingServer: !process.env.CI,
		env: { NODE_ENV: 'production', ECOPAGES_PORT: '4644' },
	},
	{
		projects: ['web-workers-preview-e2e'],
		command: 'node ../../../packages/ecopages/bin/cli.js preview --runtime node --port 4626',
		cwd: 'e2e/fixtures/web-workers',
		url: 'http://localhost:4626',
		timeout: 180_000,
		reuseExistingServer: !process.env.CI,
		env: { NODE_ENV: 'production', ECOPAGES_PORT: '4626', ECOPAGES_E2E_ARTIFACT_SCOPE: 'web-workers-preview-e2e' },
	},
	{
		projects: ['web-workers-start-e2e'],
		command:
			'node ../../../packages/ecopages/bin/cli.js build --runtime node && node ../../../packages/ecopages/bin/cli.js start --runtime node --port 4627 --dist-dir dist-web-workers-start-e2e',
		cwd: 'e2e/fixtures/web-workers',
		url: 'http://localhost:4627/health',
		timeout: 180_000,
		reuseExistingServer: !process.env.CI,
		env: { NODE_ENV: 'production', ECOPAGES_PORT: '4627', ECOPAGES_E2E_ARTIFACT_SCOPE: 'web-workers-start-e2e' },
	},
	{
		projects: ['streaming-start-e2e'],
		command:
			'node ../../../packages/ecopages/bin/cli.js build --runtime node && node ../../../packages/ecopages/bin/cli.js start --runtime node --port 4645 --dist-dir dist-streaming-start-e2e',
		cwd: 'e2e/fixtures/streaming',
		url: 'http://localhost:4645',
		timeout: 180_000,
		reuseExistingServer: !process.env.CI,
		env: { NODE_ENV: 'production', ECOPAGES_PORT: '4645', ECOPAGES_E2E_ARTIFACT_SCOPE: 'streaming-start-e2e' },
	},
	{
		projects: ['react-streaming-start-e2e'],
		command:
			'node ../../../packages/ecopages/bin/cli.js build --runtime node && node ../../../packages/ecopages/bin/cli.js start --runtime node --port 4650 --dist-dir dist-react-streaming-start-e2e',
		cwd: 'e2e/fixtures/react-streaming',
		url: 'http://localhost:4650',
		timeout: 180_000,
		reuseExistingServer: !process.env.CI,
		env: {
			NODE_ENV: 'production',
			ECOPAGES_PORT: '4650',
			ECOPAGES_E2E_ARTIFACT_SCOPE: 'react-streaming-start-e2e',
		},
	},
	{
		projects: ['react-streaming-router-start-e2e'],
		command:
			'node ../../../packages/ecopages/bin/cli.js build --runtime node && node ../../../packages/ecopages/bin/cli.js start --runtime node --port 4651 --dist-dir dist-react-streaming-router-start-e2e',
		cwd: 'e2e/fixtures/react-streaming',
		url: 'http://localhost:4651',
		timeout: 180_000,
		reuseExistingServer: !process.env.CI,
		env: {
			NODE_ENV: 'production',
			ECOPAGES_PORT: '4651',
			ECOPAGES_E2E_ARTIFACT_SCOPE: 'react-streaming-router-start-e2e',
			ECOPAGES_E2E_REACT_ROUTER: 'true',
		},
	},
	{
		projects: ['react-streaming-bun-start-e2e'],
		command:
			'node ../../../packages/ecopages/bin/cli.js build --runtime bun && node ../../../packages/ecopages/bin/cli.js start --runtime bun --port 4652 --dist-dir dist-react-streaming-bun-start-e2e',
		cwd: 'e2e/fixtures/react-streaming',
		url: 'http://localhost:4652',
		timeout: 180_000,
		reuseExistingServer: !process.env.CI,
		env: {
			NODE_ENV: 'production',
			ECOPAGES_PORT: '4652',
			ECOPAGES_E2E_ARTIFACT_SCOPE: 'react-streaming-bun-start-e2e',
		},
	},
	{
		projects: ['recipe-wasm-threads-preview-e2e'],
		command:
			'node ../../../packages/ecopages/bin/cli.js build --runtime node && node ../../../packages/ecopages/bin/cli.js preview --runtime node --port 4640',
		cwd: 'examples/recipes/wasm-threads',
		url: 'http://localhost:4640',
		timeout: 180_000,
		reuseExistingServer: !process.env.CI,
		env: { NODE_ENV: 'production', ECOPAGES_PORT: '4640' },
	},
	{
		projects: ['recipe-auth-gate-start-e2e'],
		command:
			'node ../../../packages/ecopages/bin/cli.js build --runtime node && node ../../../packages/ecopages/bin/cli.js start --runtime node --port 4641',
		cwd: 'examples/recipes/auth-gate',
		url: 'http://localhost:4641',
		timeout: 180_000,
		reuseExistingServer: !process.env.CI,
		env: { NODE_ENV: 'production', ECOPAGES_PORT: '4641' },
	},
	{
		projects: ['recipe-components-and-layouts-preview-e2e'],
		command:
			'node ../../../packages/ecopages/bin/cli.js build --runtime node && node ../../../packages/ecopages/bin/cli.js preview --runtime node --port 4642',
		cwd: 'examples/recipes/components-and-layouts',
		url: 'http://localhost:4642',
		timeout: 180_000,
		reuseExistingServer: !process.env.CI,
		env: { NODE_ENV: 'production', ECOPAGES_PORT: '4642' },
	},
	{
		projects: ['recipe-gfm-preview-e2e'],
		command:
			'node ../../../packages/ecopages/bin/cli.js build --runtime node && node ../../../packages/ecopages/bin/cli.js preview --runtime node --port 4643',
		cwd: 'examples/recipes/gfm',
		url: 'http://localhost:4643',
		timeout: 180_000,
		reuseExistingServer: !process.env.CI,
		env: { NODE_ENV: 'production', ECOPAGES_PORT: '4643' },
	},
	{
		projects: ['react-router-preview-e2e'],
		command: 'node ../../../packages/ecopages/bin/cli.js preview --runtime node --port 4004',
		cwd: 'e2e/fixtures/react-router',
		url: 'http://localhost:4004',
		timeout: 180_000,
		reuseExistingServer: !process.env.CI,
		env: {
			NODE_ENV: 'production',
			ECOPAGES_PORT: '4004',
			ECOPAGES_PERSIST_LAYOUTS: 'true',
			ECOPAGES_E2E_ARTIFACT_SCOPE: 'react-router-preview-e2e',
		},
	},
];

type ListedTest = { projectName?: string };
type ListedSpec = { tests?: ListedTest[] };
type ListedSuite = { specs?: ListedSpec[]; suites?: ListedSuite[] };
type PlaywrightListReport = { suites: ListedSuite[] };

function testsFromCliArguments(): string[] {
	const testCommandIndex = process.argv.findIndex((argument, index) => index >= 2 && argument === 'test');
	return testCommandIndex === -1 ? process.argv.slice(2) : process.argv.slice(testCommandIndex + 1);
}

function selectedProjectsFromArguments(args: readonly string[]): Set<string> {
	const selected = new Set<string>();

	for (let index = 0; index < args.length; index += 1) {
		const argument = args[index];
		if (argument === '--project' || argument === '-p') {
			for (index += 1; index < args.length && !args[index].startsWith('-'); index += 1) {
				selected.add(args[index]);
			}
			index -= 1;
		} else if (argument.startsWith('--project=')) {
			selected.add(argument.slice('--project='.length));
		} else if (argument.startsWith('-p=')) {
			selected.add(argument.slice('-p='.length));
		}
	}

	return selected;
}

function matchesProjectSelector(projectName: string, selectors: ReadonlySet<string>): boolean {
	const normalizedProjectName = projectName.toLocaleLowerCase();

	for (const selector of selectors) {
		const normalizedSelector = selector.toLocaleLowerCase();
		if (normalizedSelector.includes('*')) {
			const pattern = new RegExp(`^${normalizedSelector.split('*').map(escapeRegExp).join('.*')}$`, 'i');
			if (pattern.test(projectName)) return true;
		} else if (normalizedSelector === normalizedProjectName) {
			return true;
		}
	}

	return false;
}

function escapeRegExp(value: string): string {
	return value.replace(/[|\\{}()[\]^$+?.]/g, '\\$&');
}

function isListArgument(argument: string): boolean {
	return argument === '--list' || argument.startsWith('--list=');
}

function isReporterArgument(argument: string): boolean {
	return argument === '--reporter' || argument.startsWith('--reporter=');
}

function shardProjectsFromList(suites: readonly ListedSuite[]): Set<string> {
	const projectNames = new Set<string>();
	const visit = (suite: ListedSuite) => {
		for (const spec of suite.specs ?? []) {
			for (const test of spec.tests ?? []) {
				if (test.projectName) projectNames.add(test.projectName);
			}
		}
		for (const child of suite.suites ?? []) visit(child);
	};

	for (const suite of suites) visit(suite);
	return projectNames;
}

function selectedProjectsForShard(args: readonly string[]): Set<string> {
	const listArgs: string[] = [];
	for (let index = 0; index < args.length; index += 1) {
		const argument = args[index];
		if (isListArgument(argument)) continue;
		if (isReporterArgument(argument)) {
			if (argument === '--reporter') index += 1;
			continue;
		}
		listArgs.push(argument);
	}
	const playwrightCli = path.resolve('node_modules/playwright/cli.js');
	const report = execFileSync(process.execPath, [playwrightCli, 'test', '--list', '--reporter=json', ...listArgs], {
		cwd: process.cwd(),
		env: { ...process.env, ECOPAGES_RESOLVING_PLAYWRIGHT_SHARD: 'true' },
		encoding: 'utf8',
		maxBuffer: 20 * 1024 * 1024,
	});
	return shardProjectsFromList((JSON.parse(report) as PlaywrightListReport).suites);
}

const cliArgs = testsFromCliArguments();
const explicitlySelectedProjects = selectedProjectsFromArguments(cliArgs);
const hasShard = cliArgs.some((argument) => argument === '--shard' || argument.startsWith('--shard='));
const isListingTests = cliArgs.some(isListArgument);
const resolvingShard = process.env.ECOPAGES_RESOLVING_PLAYWRIGHT_SHARD === 'true';
const shouldFilterWebServers = resolvingShard || isListingTests || hasShard || explicitlySelectedProjects.size > 0;
const selectedProjects =
	resolvingShard || isListingTests
		? new Set<string>()
		: hasShard
			? selectedProjectsForShard(cliArgs)
			: explicitlySelectedProjects;
const webServer = (
	shouldFilterWebServers
		? projectWebServers.filter((definition) =>
				definition.projects.some((name) => matchesProjectSelector(name, selectedProjects)),
			)
		: projectWebServers
).map((definition) => ({
	command: definition.command,
	cwd: definition.cwd,
	url: definition.url,
	timeout: definition.timeout,
	reuseExistingServer: definition.reuseExistingServer,
	env: definition.env,
}));

type TestFilter = string | RegExp | Array<string | RegExp>;

const repositoryRoot = import.meta.dirname.replaceAll('\\', '/');

/**
 * Prefixes each glob in `filter` with the repository root.
 *
 * @remarks
 * Playwright matches a relative glob anywhere under `testDir` (the repository root), so
 * `e2e/fixtures/browser-router/...` also matched a copy inside a gitignored folder such as an audit's notes, which
 * then ran as a test. Playwright does not read `.gitignore`; anchoring the globs keeps each project to its own
 * folder. Regular expressions are left as they are.
 */
function anchorToRoot(filter: TestFilter | undefined): TestFilter | undefined {
	if (filter === undefined) return undefined;
	return [filter].flat().map((pattern) => (typeof pattern === 'string' ? `${repositoryRoot}/${pattern}` : pattern));
}

function anchoredToRoot(project: (typeof projects)[number]): (typeof projects)[number] {
	return { ...project, testMatch: anchorToRoot(project.testMatch), testIgnore: anchorToRoot(project.testIgnore) };
}

export default defineConfig<object, { appOptions: AppOptions | undefined }>({
	testDir: '.',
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
	},
	projects: projects.map(anchoredToRoot),
	webServer,
});
