import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, it, onTestFinished, vi } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import { isPagesUnifiedGraphPage } from '../../../packages/core/src/build/cache/pages-unified-graph-build';
import { appLogger } from '../../../packages/core/src/global/app-logger';
import { resetRolldownBuildInvocationCounts } from '../../../packages/core/src/build/rolldown/rolldown-build-invocation-metrics';
import { KITCHEN_SINK_REPRESENTATIVE_PAGES, loadKitchenSinkConfig } from './lib/kitchen-sink-fixture';
import {
	resetBenchBuildState,
	loadStaticBuildBenchConfigWithScope,
	runStaticSiteGeneration,
} from './lib/static-build-fixture';

/**
 * Puts the process in the state a production `ecopages build` has when run from `playground/kitchen-sink`,
 * before any import runs.
 *
 * @remarks
 * Each part fixes one failure that appeared when this test ran from the repository root:
 *
 * - `NODE_ENV` is `production` from the start, and again before each test, because `unstubEnvs` resets it
 *   before every test. Setting it only inside the test body is too late: `react` would already have
 *   loaded its development build next to a production `react-dom` server build, and every React page fails
 *   with `dispatcher.getOwner is not a function`.
 * - The working directory is the app root. The Lit static render worker reloads `eco.config.ts` with
 *   the working directory as root, and from the repository root it reads `src/includes/html.kita.tsx`
 *   from the wrong directory.
 * - Node resolves packages without the `development` condition. Vitest starts every worker with
 *   `--conditions development`, so `@lit-labs/ssr` loads the development `@lit/reactive-element`
 *   while the server modules the build emits import the production one, and a page with a
 *   server-rendered Lit script fails with `this.__markUpdated is not a function`.
 *
 * Only `discovery-foreign` exercises the last case, so the test also asserts that no page logged an
 * error: the static site generator logs a failed page and moves on, which would otherwise leave the
 * export without it and still pass.
 */
const original = vi.hoisted(() => {
	const previous = { cwd: process.cwd() };
	vi.stubEnv('NODE_ENV', 'production');
	process.chdir(`${import.meta.dirname}/..`);
	const hooks = process.getBuiltinModule('node:module').registerHooks({
		resolve: (specifier, context, nextResolve) =>
			nextResolve(specifier, {
				...context,
				conditions: context.conditions.filter((condition) => condition !== 'development'),
			}),
	});
	return { ...previous, hooks };
});

const EXPORT_SCOPE = '__bench-static-export__';

/**
 * Puts a ledger from an earlier build in the configured output, which the scoped builds below do not use.
 *
 * @remarks
 * The Lit static-render worker must restore the ledger of the build it renders for; reading this one fails the
 * export with "Run `ecopages build` again". Returns a function that puts back what was there.
 */
function writeStaleDefaultLedger(): () => void {
	const ledgerPath = path.join(import.meta.dirname, '..', 'dist', 'server', 'processed-assets.json');
	const previous = existsSync(ledgerPath) ? readFileSync(ledgerPath) : undefined;
	mkdirSync(path.dirname(ledgerPath), { recursive: true });
	writeFileSync(ledgerPath, JSON.stringify({ version: 1, buildId: 'stale', entries: [] }));
	return () => {
		if (previous) writeFileSync(ledgerPath, previous);
		else rmSync(ledgerPath);
	};
}

function collectHtmlFiles(distDir: string): string[] {
	const files: string[] = [];
	const walk = (currentDir: string): void => {
		for (const entry of readdirSync(currentDir, { withFileTypes: true })) {
			const absolutePath = path.join(currentDir, entry.name);
			if (entry.isDirectory()) walk(absolutePath);
			else if (entry.name.endsWith('.html')) files.push(path.relative(distDir, absolutePath));
		}
	};
	walk(distDir);
	return files;
}

/**
 * Lists the emitted JavaScript files that evaluate lit-html.
 *
 * @remarks
 * lit-html registers its version on `litHtmlVersions`. A global script bundled on its own, beside the app-wide
 * browser build, carries a second copy, which a Page then loads twice.
 */
function collectLitHtmlCopies(distDir: string): string[] {
	const copies: string[] = [];
	const walk = (currentDir: string): void => {
		for (const entry of readdirSync(currentDir, { withFileTypes: true })) {
			const absolutePath = path.join(currentDir, entry.name);
			if (entry.isDirectory()) walk(absolutePath);
			else if (entry.name.endsWith('.js') && readFileSync(absolutePath, 'utf8').includes('litHtmlVersions')) {
				copies.push(path.relative(distDir, absolutePath));
			}
		}
	};
	walk(distDir);
	return copies;
}

describe('kitchen-sink static export from the server-modules map', () => {
	afterAll(() => {
		process.chdir(original.cwd);
		original.hooks.deregister();
	});

	beforeEach(() => {
		vi.stubEnv('NODE_ENV', 'production');
	});

	afterEach(() => {
		resetRolldownBuildInvocationCounts();
	});

	it('marks kitchen-sink template pages as unified-graph eligible', async () => {
		const appConfig = await loadKitchenSinkConfig();

		for (const pagePath of Object.values(KITCHEN_SINK_REPRESENTATIVE_PAGES)) {
			assert.equal(isPagesUnifiedGraphPage(pagePath, appConfig), true, pagePath);
		}
	});

	it('renders every Page from the server-modules map without a logged error', async () => {
		vi.stubEnv('ECOPAGES_ROLLDOWN_BUILD_METRICS', '1');
		const logError = vi.spyOn(appLogger, 'error');
		const restoreDefaultLedger = writeStaleDefaultLedger();
		onTestFinished(restoreDefaultLedger);

		const graphConfig = await loadStaticBuildBenchConfigWithScope(EXPORT_SCOPE);
		resetBenchBuildState(graphConfig);
		fileSystem.remove(graphConfig.absolutePaths.distDir);
		resetRolldownBuildInvocationCounts();
		await runStaticSiteGeneration(graphConfig, { force: true });

		assert.deepEqual(
			logError.mock.calls.map(([message]) => message),
			[],
			'every static page should render without a logged error',
		);
		assert.ok(collectHtmlFiles(graphConfig.absolutePaths.distDir).includes('index.html'), 'index.html is exported');

		const litHtmlCopies = collectLitHtmlCopies(graphConfig.absolutePaths.distDir);
		assert.equal(litHtmlCopies.length, 1, `lit-html should be emitted once: ${litHtmlCopies.join(', ')}`);
	}, 120_000);
});
