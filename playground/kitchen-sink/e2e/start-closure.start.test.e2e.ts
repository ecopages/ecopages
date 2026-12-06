import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test as base, expect, type APIRequestContext } from '@playwright/test';
import { pickFreePort, type AppOptions } from '../../../e2e/app-fixture.ts';
import { listServedPagePathnames } from '../../../e2e/utils/moved-build.ts';
import { copyFixtureApp } from '../../../packages/core/__fixtures__/app/copy-fixture-app.ts';
import { kitchenSinkExplicitRoutes } from './test-support.ts';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const ecopagesCli = path.join(repoRoot, 'packages/ecopages/bin/cli.js');
/**
 * The start command and the preloads of each runtime cell, the project's `appOptions.runtime`.
 *
 * @remarks
 * Node loads a preload with `--import`, Bun with `--preload`; each runtime has its own variant of the two hooks.
 */
const runtimes = {
	node: {
		command: process.execPath,
		preloadFlag: '--import',
		forbidBuildPackages: path.join(repoRoot, 'e2e/utils/forbid-build-packages.mjs'),
		forbidDevModules: path.join(repoRoot, 'e2e/utils/forbid-dev-modules.mjs'),
	},
	bun: {
		command: 'bun',
		preloadFlag: '--preload',
		forbidBuildPackages: path.join(repoRoot, 'e2e/utils/forbid-build-packages.bun.mjs'),
		forbidDevModules: path.join(repoRoot, 'e2e/utils/forbid-dev-modules.bun.mjs'),
	},
};
const OUTPUT_TAIL_CHARS = 8_000;
const READY_TIMEOUT_MS = 60_000;

/**
 * @remarks
 * The server does not inherit `NODE_PATH`, which pnpm's bin shims point at the store's hoisted `node_modules`, so a
 * package resolves only where the app's install puts it.
 */
function productionEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
	const { NODE_PATH: _inheritedNodePath, ...inherited } = process.env;
	return { ...inherited, NODE_ENV: 'production', ...extra };
}

async function waitForServer(origin: string, child: ChildProcess, readTail: () => string): Promise<void> {
	const deadline = Date.now() + READY_TIMEOUT_MS;
	while (Date.now() < deadline) {
		if (child.exitCode !== null || child.signalCode !== null) {
			throw new Error(
				`The start exited (${child.signalCode ?? child.exitCode}) before it served.\n${readTail()}`,
			);
		}
		try {
			await fetch(origin);
			return;
		} catch {
			await new Promise((resolve) => setTimeout(resolve, 200));
		}
	}
	throw new Error(`The start did not answer within ${READY_TIMEOUT_MS} ms.\n${readTail()}`);
}

/** Starts `dist/server/app.mjs` with `command` and `args` and expects every page route and explicit view to answer 200. */
async function expectEveryRouteServed(
	request: APIRequestContext,
	appDir: string,
	command: string,
	args: string[],
): Promise<void> {
	const port = await pickFreePort();
	const origin = `http://127.0.0.1:${port}`;
	const child = spawn(command, [...args, 'dist/server/app.mjs'], {
		cwd: appDir,
		env: productionEnv({
			ECOPAGES_HOSTNAME: '127.0.0.1',
			ECOPAGES_PORT: String(port),
			ECOPAGES_BASE_URL: origin,
		}),
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	let tail = '';
	const collect = (chunk: Buffer) => {
		tail = `${tail}${chunk}`.slice(-OUTPUT_TAIL_CHARS);
	};
	child.stdout.on('data', collect);
	child.stderr.on('data', collect);

	try {
		await waitForServer(origin, child, () => tail);
		const failures: string[] = [];
		for (const pathname of [...listServedPagePathnames(appDir), ...kitchenSinkExplicitRoutes]) {
			const response = await request.get(`${origin}${pathname}`);
			if (response.status() !== 200) failures.push(`${pathname} ${response.status()}`);
		}
		expect(failures, tail).toEqual([]);
	} finally {
		if (child.exitCode === null && child.signalCode === null) {
			const exited = new Promise((resolve) => child.once('exit', resolve));
			child.kill('SIGTERM');
			await exited;
		}
	}
}

/**
 * `runtime` is the project's `appOptions.runtime`, read without the app fixture, which would start an `ecopages dev`
 * server for `request`.
 */
const test = base.extend<{}, { appOptions: AppOptions | undefined; runtime: 'bun' | 'node' }>({
	appOptions: [undefined, { option: true, scope: 'worker' }],
	runtime: [async ({ appOptions }, use) => use(appOptions?.runtime ?? 'node'), { scope: 'worker' }],
});

test.describe.configure({ mode: 'serial' });

/**
 * A production start loads no build-only package: `node --import forbid-build-packages.mjs dist/server/app.mjs`, or
 * `bun --preload forbid-build-packages.bun.mjs dist/server/app.mjs` in the Bun cell, throws as soon as one is loaded.
 *
 * @remarks
 * The start is expected to fail until #1349 empties the serve-closure allowlist. The build and a start without the
 * preload run as ordinary tests first, so a broken build, a port race or a failing route fails the project instead
 * of passing as the expected failure; serial mode skips the expected failure once either fails.
 */
test.describe('A kitchen-sink production start', () => {
	let appDir = '';

	test.afterAll(() => {
		if (appDir && process.env.ECOPAGES_KEEP_E2E_TMP !== 'true') {
			rmSync(path.dirname(appDir), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
		}
	});

	test('builds the kitchen sink', async ({ runtime }) => {
		appDir = path.join(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-start-closure-'))), 'app');
		copyFixtureApp(path.join(repoRoot, 'playground/kitchen-sink'), appDir);
		const build = spawnSync(process.execPath, [ecopagesCli, 'build', '--runtime', runtime], {
			cwd: appDir,
			env: productionEnv(),
			encoding: 'utf8',
		});
		expect(build.status, `${build.stdout}${build.stderr}`.slice(-OUTPUT_TAIL_CHARS)).toBe(0);
	});

	test('serves every route without the preload', async ({ request, runtime }) => {
		await expectEveryRouteServed(request, appDir, runtimes[runtime].command, []);
	});

	test('starts without the static site generator, the dev session, the Project Watcher, the HMR manager, the dev toolbar manifest or the port prompt', async ({
		request,
		runtime,
	}) => {
		const { command, preloadFlag, forbidDevModules } = runtimes[runtime];
		await expectEveryRouteServed(request, appDir, command, [preloadFlag, forbidDevModules]);
	});

	test.fail(
		'starts dist/server/app.mjs without loading a build-only package and serves every route',
		async ({ request, runtime }) => {
			const { command, preloadFlag, forbidBuildPackages } = runtimes[runtime];
			await expectEveryRouteServed(request, appDir, command, [preloadFlag, forbidBuildPackages]);
		},
	);
});
