import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
	existsSync,
	lstatSync,
	mkdirSync,
	readdirSync,
	realpathSync,
	renameSync,
	rmSync,
	symlinkSync,
	unlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test as base } from './base-test.ts';
import { copyFixtureApp } from '../packages/core/__fixtures__/app/copy-fixture-app.ts';
import { ECOPAGES_CONFIG_FILE_ENV } from '../packages/core/src/config/resolve-eco-config-path.ts';
import { readServedOrigin } from '../packages/core/__fixtures__/served-origin.ts';
import { reservePort } from './utils/server-process.ts';

const repoRoot = path.resolve(import.meta.dirname, '..');
const ecopagesCli = path.join(repoRoot, 'packages', 'ecopages', 'bin', 'cli.js');
const DEFAULT_READY_TIMEOUT_MS = 120_000;
const STOP_GRACE_MS = 5_000;
const OUTPUT_TAIL_CHARS = 8_000;

/** The server a project starts for each worker, set through `use.appOptions` in `playwright.config.ts`. */
export type AppOptions = {
	/** Repository-relative folder of the app to copy, such as `playground/kitchen-sink`. */
	source: string;
	/** Folder of the app inside `source`, for an app that reads files beside its own folder. Defaults to `source`. */
	appPath?: string;
	/**
	 * Host name the app answers on. Defaults to `localhost`.
	 *
	 * @remarks
	 * For an app that builds its origin from this host and `ECOPAGES_PORT`: with `host` set, the port is chosen before
	 * the build and passed to both the build and the server in that variable.
	 */
	host?: string;
	/**
	 * What the worker serves. Defaults to `dev`, which runs `ecopages dev` in the copy.
	 *
	 * @remarks
	 * `moved-start` runs `ecopages build` in the copy, moves the whole folder to a directory at another depth, and
	 * runs `ecopages start` there, or `ecopages preview --serve-only` when the build is static and has no server, so a test sees whether a build still works once it no longer sits where it was
	 * built, while the workspace packages it links stay where they were.
	 */
	serve?: 'dev' | 'moved-start';
	/** Runtime passed to the CLI. Defaults to `node`. */
	runtime?: 'bun' | 'node';
	/** Extra environment for the dev server. */
	env?: Record<string, string>;
	/** Config file of the copy, relative to the app root, passed to the server as `ECOPAGES_CONFIG_FILE`. */
	configFile?: string;
	/** Longest the server may take to print its ready line. Defaults to 120 s. */
	readyTimeoutMs?: number;
	/**
	 * Packages the app links, by name, that each worker copies to a folder outside both the repository and the copy
	 * and links into the copy in their place, so a spec can edit a package that sits outside the workspace.
	 */
	linkOutside?: readonly string[];
};

/** A running server and the private copy of the app it serves. */
export type App = {
	/** Absolute folder of this worker's copy. Specs that edit sources edit files under it. */
	dir: string;
	/** Absolute folder `ecopages build` ran in, which no longer exists, when `serve` is `moved-start`. */
	builtDir?: string;
	/** Origin the server listens on. */
	url: string;
	/** Captured tail of the worker's dev-server output, useful when a browser assertion fails. */
	getServerOutput(): string;
	/** The folder of each package of {@link AppOptions.linkOutside}, by name. */
	linkedPackages: Readonly<Record<string, string>>;
};

function waitForReadyLine(child: ChildProcess, readTail: () => string, timeoutMs: number): Promise<void> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => {
			cleanup();
			reject(new Error(`The server did not print its ready line within ${timeoutMs} ms.\n${readTail()}`));
		}, timeoutMs);
		const onData = () => {
			if (readServedOrigin(readTail()) !== undefined) {
				cleanup();
				resolve();
			}
		};
		const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
			cleanup();
			reject(new Error(`The server exited (${signal ?? code}) before it was ready.\n${readTail()}`));
		};
		const cleanup = () => {
			clearTimeout(timer);
			child.stdout?.off('data', onData);
			child.off('exit', onExit);
		};

		child.stdout?.on('data', onData);
		child.once('exit', onExit);
	});
}

async function stopServer(child: ChildProcess): Promise<void> {
	if (child.exitCode !== null || child.signalCode !== null || child.pid === undefined) return;

	const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
	const signalGroup = (signal: NodeJS.Signals) => {
		try {
			process.kill(-child.pid!, signal);
		} catch {
			child.kill(signal);
		}
	};

	signalGroup('SIGTERM');
	const killTimer = setTimeout(() => signalGroup('SIGKILL'), STOP_GRACE_MS);
	await exited;
	clearTimeout(killTimer);
}

/**
 * The folder of this checkout's copies in the OS temp directory, named by a hash of the repository path, so two
 * checkouts never share one.
 */
const copiesDir = path.join(tmpdir(), `eco-e2e-${createHash('sha256').update(repoRoot).digest('hex').slice(0, 12)}`);

/**
 * Creates the empty folder a worker copies its app into.
 *
 * @remarks
 * Each worker has one folder per checkout, so a run replaces what an interrupted run left in it, and no copy outlives
 * the next run of its project.
 */
function createWorkerDir(workerName: string): string {
	const workerDir = path.join(copiesDir, workerName);
	rmSync(workerDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
	mkdirSync(workerDir, { recursive: true });
	return realpathSync(workerDir);
}

/** Runs `ecopages build` in `dir`. */
function build(dir: string, runtime: string, env: NodeJS.ProcessEnv): void {
	const result = spawnSync(process.execPath, [ecopagesCli, 'build', '--runtime', runtime], {
		cwd: dir,
		env,
		encoding: 'utf8',
	});
	if (result.status !== 0) {
		throw new Error(
			`ecopages build exited with ${result.status}.\n${`${result.stdout}${result.stderr}`.slice(-OUTPUT_TAIL_CHARS)}`,
		);
	}
}

/** The CLI command that serves the build in `dir`: `start` needs the server a static-only build does not have. */
function productionCommand(dir: string): string[] {
	return existsSync(path.join(dir, 'dist', 'server')) ? ['start'] : ['preview', '--serve-only'];
}

/** Fills `to`, a new folder, with a link to each entry of the folder `from`. */
function linkEntries(from: string, to: string): void {
	mkdirSync(to);
	for (const entry of readdirSync(from)) symlinkSync(path.join(from, entry), path.join(to, entry));
}

/**
 * Copies each package `names` lists to `<workerDir>/linked/<name>` and links the copy into the app at `appDir`.
 *
 * @remarks
 * The app's `node_modules` is a link to the source app's, which every worker shares, so it becomes a folder of links
 * to the same entries, with the package's scope folder made the same way, and only the package's own link is
 * replaced. The package copy links its own `node_modules` as the app copy does, so its imports resolve to the same
 * installed files as before.
 */
function linkPackagesOutside(appDir: string, names: readonly string[], workerDir: string): Record<string, string> {
	if (names.length === 0) return {};
	const modules = path.join(appDir, 'node_modules');
	const sourceModules = realpathSync(modules);
	unlinkSync(modules);
	linkEntries(sourceModules, modules);
	const linked: Record<string, string> = {};
	for (const name of names) {
		const outsideDir = path.join(workerDir, 'linked', name);
		copyFixtureApp(realpathSync(path.join(sourceModules, name)), outsideDir);
		const scope = path.dirname(name);
		if (scope !== '.' && lstatSync(path.join(modules, scope)).isSymbolicLink()) {
			unlinkSync(path.join(modules, scope));
			linkEntries(path.join(sourceModules, scope), path.join(modules, scope));
		}
		unlinkSync(path.join(modules, name));
		symlinkSync(outsideDir, path.join(modules, name), 'dir');
		linked[name] = realpathSync(outsideDir);
	}
	return linked;
}

/** Copies the source of `options` to `copyDir`, with its app in `appDir`, and links the packages of {@link AppOptions.linkOutside} into it. */
function copyApp(options: AppOptions, copyDir: string, appDir: string, workerDir: string): Record<string, string> {
	copyFixtureApp(path.join(repoRoot, options.source), copyDir);
	if (appDir !== copyDir) copyFixtureApp(path.join(repoRoot, options.source, options.appPath!), appDir);
	return linkPackagesOutside(appDir, options.linkOutside ?? [], workerDir);
}

/**
 * Copies the app of `options` into `workerDir`, and builds and moves it for `moved-start`.
 *
 * @returns The folder to serve the app from, the environment of its server, and its port when the build already knows it.
 */
async function prepareApp(options: AppOptions, workerDir: string) {
	const appPath = options.appPath ?? '';
	const servedCopy = path.join(workerDir, 'app');
	const dir = path.join(servedCopy, appPath);
	const fixedPort = options.host ? await reservePort() : undefined;
	const { NODE_PATH: _inheritedNodePath, ...inheritedEnv } = process.env;
	const envFor = (appDir: string): NodeJS.ProcessEnv => ({
		...inheritedEnv,
		NODE_ENV: options.serve === 'moved-start' ? 'production' : 'development',
		...(options.configFile ? { [ECOPAGES_CONFIG_FILE_ENV]: path.join(appDir, options.configFile) } : {}),
		...(fixedPort ? { ECOPAGES_PORT: String(fixedPort) } : {}),
		...options.env,
	});

	if (options.serve !== 'moved-start') {
		const linkedPackages = copyApp(options, servedCopy, dir, workerDir);
		if (existsSync(path.join(dir, '.eco'))) {
			throw new Error(`The copy at ${dir} carries a .eco cache, so its dev server would not start fresh.`);
		}
		return { dir, builtDir: undefined, env: envFor(dir), fixedPort, linkedPackages };
	}

	const builtCopy = path.join(workerDir, 'build', 'app');
	const builtDir = path.join(builtCopy, appPath);
	const linkedPackages = copyApp(options, builtCopy, builtDir, workerDir);
	build(builtDir, options.runtime ?? 'node', envFor(builtDir));
	renameSync(builtCopy, servedCopy);
	return { dir, builtDir, env: envFor(dir), fixedPort, linkedPackages };
}

/**
 * `test` for specs that run against a server of their own.
 *
 * @remarks
 * `app` is a worker-scoped fixture: the first test of a worker that needs it copies the project's
 * `appOptions.source` to `app` in a fixed folder under the OS temp directory (`eco-e2e-<checkout hash>/<project>-w<workerIndex>`, emptied at the start of each run),
 * starts `ecopages dev` there on a free port, and waits for the ready line; a `dev` copy that carries a `.eco` cache
 * fails the start, so every dev server, and every `*.fresh-dev` spec, starts without one. With
 * `serve: 'moved-start'` ({@link AppOptions.serve}) it builds the copy in `build/app`, one folder deeper, moves that
 * to `app` and serves the build instead. The rename leaves nothing where the build ran, so the server cannot read a file
 * through a path the build recorded, and a recorded relative path that climbs out of the app names another file at the
 * new depth. `baseURL` points at that server, so `page` and `request` reach it, and a worker whose tests never ask for a
 * page or for `app` starts nothing. Every worker has its own folder, so specs edit files under `app.dir` and parallel
 * workers never see each other's edits. The server stops and the folder is removed when the worker ends, unless
 * `ECOPAGES_KEEP_E2E_TMP=true`. The server runs in its own process group so the stop reaches the runtime processes the
 * CLI starts.
 *
 * A copy sits outside the repository on purpose. Inside it the copy would sit in a gitignored folder, and a tool
 * that skips gitignored files treats a scan root inside one as wholly included: Tailwind's scanner then follows the
 * copy's `node_modules` link and reads every installed file on each rescan.
 *
 * The server does not inherit `NODE_PATH`. pnpm's bin shims, which start Playwright, set it to the store's hoisted
 * `node_modules`, where every installed package resolves; without it, a package resolves only where the app's
 * install puts it, as for `node <cli> dev`.
 */
export const test = base.extend<{}, { appOptions: AppOptions | undefined; app: App }>({
	appOptions: [undefined, { option: true, scope: 'worker' }],

	app: [
		async ({ appOptions }, use, workerInfo) => {
			if (!appOptions) {
				throw new Error(`Project "${workerInfo.project.name}" does not set use.appOptions, so it has no app.`);
			}

			const workerDir = createWorkerDir(`${workerInfo.project.name}-w${workerInfo.workerIndex}`);
			let child: ChildProcess | undefined;
			try {
				const { dir, builtDir, env, fixedPort, linkedPackages } = await prepareApp(appOptions, workerDir);
				const port = fixedPort ?? (await reservePort());
				const command = appOptions.serve === 'moved-start' ? productionCommand(dir) : ['dev'];
				child = spawn(
					process.execPath,
					[ecopagesCli, ...command, '--runtime', appOptions.runtime ?? 'node', '--port', String(port)],
					{
						cwd: dir,
						detached: true,
						env,
						stdio: ['ignore', 'pipe', 'pipe'],
					},
				);

				let tail = '';
				const collect = (chunk: Buffer) => {
					tail = `${tail}${chunk}`.slice(-OUTPUT_TAIL_CHARS);
				};
				child.stdout?.on('data', collect);
				child.stderr?.on('data', collect);

				await waitForReadyLine(child, () => tail, appOptions.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS);
				await use({
					dir,
					builtDir,
					url: `http://${appOptions.host ?? 'localhost'}:${port}`,
					getServerOutput: () => tail,
					linkedPackages,
				});
			} finally {
				if (child) await stopServer(child);
				if (process.env.ECOPAGES_KEEP_E2E_TMP !== 'true') {
					rmSync(workerDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
				}
			}
		},
		{ scope: 'worker', timeout: 180_000 },
	],

	baseURL: async ({ app }, use) => {
		await use(app.url);
	},
});

export { expect } from './base-test.ts';
