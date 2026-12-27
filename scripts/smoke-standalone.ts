import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { readServedOrigin } from '../packages/core/__fixtures__/served-origin.ts';

/**
 * Standalone smoke for an app that builds a server: `ecopages build`, then `dist/` alone, copied to a temporary folder
 * with no `node_modules` above it, runs with `node`, with `bun --no-install`, and with `bun` against a registry that
 * refuses every connection, in an environment with no `NODE_ENV` and no `NODE_PATH`. Every exported Page but the
 * status pages, and every path passed after the project folder, must answer as an in-place `ecopages start` answers,
 * which must answer 200 for every exported Page, and an unknown path 404.
 *
 * @remarks
 * Written in Node so the same script runs on Linux, macOS and Windows. Each server gets its own port and the origin it
 * listens on as `ECOPAGES_BASE_URL`, which is replaced in every body before the comparison. `--except <path>` leaves
 * out a Page that reads the source tree when it renders, which a deploy of `dist/` alone does not have, or one whose
 * content differs between two renders.
 *
 * `--pure-js-under-mb <n>` also asserts that `dist/` is pure JavaScript and small: `dist/server/node_modules` holds no
 * `.node` file and no package of `packages/core/src/build/build-only-packages.json`, and `dist/` is under `n` MB (of 1024 * 1024
 * bytes). `--dist-only` stops after that check, for an app whose Pages differ between two renders.
 *
 * Usage: `node --experimental-strip-types scripts/smoke-standalone.ts <project> [--pure-js-under-mb <n>]
 * [--dist-only] [--except <path>]... [path]...`.
 */
const [projectArg = '.', ...pathArgs] = process.argv.slice(2);
const valueFlags = new Set(['--except', '--pure-js-under-mb']);
const excepted = new Set(pathArgs.filter((_arg, index) => pathArgs[index - 1] === '--except'));
const pureJsUnderMb = pathArgs.find((_arg, index) => pathArgs[index - 1] === '--pure-js-under-mb');
const distOnly = pathArgs.includes('--dist-only');
const extraPaths = pathArgs.filter((arg, index) => !arg.startsWith('--') && !valueFlags.has(pathArgs[index - 1] ?? ''));
const projectDir = path.resolve(projectArg);
const readyTimeoutMs = 120_000;
const shell = process.platform === 'win32';
const ecopages = path.join(projectDir, 'node_modules', '.bin', shell ? 'ecopages.cmd' : 'ecopages');

function findFreePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = net.createServer();
		server.once('error', reject);
		server.listen(0, () => {
			const { port } = server.address() as net.AddressInfo;
			server.close(() => resolve(port));
		});
	});
}

/** The request path of every HTML file the build exported into `dist/client/`, but for status pages such as `404.html`. */
function exportedPages(clientDir: string): string[] {
	return readdirSync(clientDir, { recursive: true, encoding: 'utf8' })
		.filter((file) => file.endsWith('.html') && !/^\d{3}\.html$/u.test(file))
		.map((file) =>
			`/${file.split(path.sep).join('/')}`.replace(/(?:^|\/)index\.html$/u, '/').replace(/\.html$/u, ''),
		)
		.map((pathname) => (pathname === '' ? '/' : pathname))
		.sort();
}

function stop(child: ChildProcess): void {
	if (child.pid === undefined || child.exitCode !== null) return;
	if (shell) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
	else
		try {
			process.kill(-child.pid, 'SIGKILL');
		} catch {}
}

/**
 * Starts a server, requests `paths` and returns the status and body of each answer, without the origin.
 *
 * @remarks
 * Runs of whitespace count as one space. A page can carry the source of a function, as Solid's hydration script does,
 * and Bun prints one with another indentation than Node.
 */
async function serve(
	label: string,
	command: string,
	args: string[],
	cwd: string,
	paths: readonly string[],
	env: (port: number) => NodeJS.ProcessEnv,
): Promise<Record<string, string>> {
	const port = await findFreePort();
	const origin = `http://localhost:${port}`;
	let output = '';
	const child = spawn(command, args, {
		cwd,
		env: env(port),
		stdio: ['ignore', 'pipe', 'pipe'],
		shell,
		detached: !shell,
	});
	child.stdout?.on('data', (chunk) => (output += chunk));
	child.stderr?.on('data', (chunk) => (output += chunk));
	try {
		const deadline = Date.now() + readyTimeoutMs;
		for (;;) {
			if (child.exitCode !== null)
				throw new Error(`${label} exited with ${child.exitCode} before serving\n${output}`);
			if (readServedOrigin(output) !== undefined) break;
			if (Date.now() > deadline)
				throw new Error(`${label} did not listen within ${readyTimeoutMs / 1000}s\n${output}`);
			await new Promise((resolve) => setTimeout(resolve, 500));
		}
		const answered: Record<string, string> = {};
		for (const pathname of paths) {
			const response = await fetch(`${origin}${pathname}`);
			answered[pathname] =
				`${response.status} ${(await response.text()).replaceAll(origin, '<origin>').replace(/\s+/gu, ' ')}`;
		}
		return answered;
	} finally {
		stop(child);
	}
}

/** Every `.node` file and every folder of a package of `packages/core/src/build/build-only-packages.json` under `nodeModulesDir`. */
function buildOnlyFiles(nodeModulesDir: string): string[] {
	const forbidden: string[] = JSON.parse(
		readFileSync(new URL('../packages/core/src/build/build-only-packages.json', import.meta.url), 'utf8'),
	);
	return readdirSync(nodeModulesDir, { recursive: true, encoding: 'utf8' })
		.map((file) => `node_modules/${file.split(path.sep).join('/')}`)
		.filter((file) => {
			const packageName = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)$/u.exec(file)?.[1];
			return (
				file.endsWith('.node') ||
				(packageName !== undefined && forbidden.some((pattern) => path.posix.matchesGlob(packageName, pattern)))
			);
		})
		.sort();
}

/** The bytes of every file under `dir`. */
function sizeOf(dir: string): number {
	return readdirSync(dir, { recursive: true, encoding: 'utf8' })
		.map((file) => statSync(path.join(dir, file)))
		.reduce((total, stats) => total + (stats.isFile() ? stats.size : 0), 0);
}

/** The folders from `dir` up to the root of the file system that hold a `node_modules` folder. */
function nodeModulesAbove(dir: string): string[] {
	const found: string[] = [];
	for (let current = dir; ; current = path.dirname(current)) {
		if (existsSync(path.join(current, 'node_modules'))) found.push(current);
		if (path.dirname(current) === current) return found;
	}
}

const build = spawnSync(ecopages, ['build'], { cwd: projectDir, stdio: 'inherit', shell });
if (build.status !== 0) throw new Error(`ecopages build exited with ${build.status}`);
const distDir = path.join(projectDir, 'dist');
if (!existsSync(path.join(distDir, 'server', 'node_modules'))) {
	throw new Error(`${distDir}/server/node_modules is missing: the build was not standalone.`);
}
const distFailures: string[] = [];
if (pureJsUnderMb !== undefined) {
	const distMb = sizeOf(distDir) / 1024 / 1024;
	console.log(`dist/ is ${distMb.toFixed(1)} MB`);
	if (distMb >= Number(pureJsUnderMb))
		distFailures.push(`dist/ is ${distMb.toFixed(1)} MB, not under ${pureJsUnderMb} MB.`);
	for (const file of buildOnlyFiles(path.join(distDir, 'server', 'node_modules'))) {
		distFailures.push(`dist/server/${file} is build-only: a standalone dist/ is pure JavaScript.`);
	}
}
if (distOnly) {
	if (distFailures.length > 0) throw new Error(distFailures.join('\n'));
	console.log(`PASS dist/ is pure JavaScript under ${pureJsUnderMb} MB`);
	process.exit(0);
}
const unknownPath = '/__smoke-standalone-unknown__';
const exported = exportedPages(path.join(distDir, 'client')).filter((pathname) => !excepted.has(pathname));
const paths = [...new Set([...exported, ...extraPaths])].filter((pathname) => !excepted.has(pathname));
const deployEnv = (extra: NodeJS.ProcessEnv) => (port: number) => ({
	PATH: process.env.PATH,
	HOME: process.env.HOME ?? os.tmpdir(),
	TMPDIR: os.tmpdir(),
	...(shell ? { SystemRoot: process.env.SystemRoot, USERPROFILE: process.env.USERPROFILE } : {}),
	ECOPAGES_PORT: String(port),
	ECOPAGES_BASE_URL: `http://localhost:${port}`,
	...extra,
});

const copyRoot = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'eco-smoke-standalone-')));
try {
	const inPlace = await serve('ecopages start', ecopages, ['start'], projectDir, paths, (port) => ({
		...process.env,
		ECOPAGES_PORT: String(port),
		ECOPAGES_BASE_URL: `http://localhost:${port}`,
	}));
	const failed = exported.filter((pathname) => !inPlace[pathname]?.startsWith('200 '));
	if (failed.length > 0) {
		throw new Error(
			`ecopages start did not answer 200 for ${failed.map((pathname) => `${pathname} (${inPlace[pathname]?.slice(0, 3)})`).join(', ')}`,
		);
	}
	cpSync(distDir, path.join(copyRoot, 'dist'), { recursive: true });
	const above = nodeModulesAbove(copyRoot);
	if (above.length > 0) throw new Error(`The copy has node_modules above it, in ${above.join(', ')}.`);
	const runs = [
		{ label: 'node dist/server/app.mjs', command: process.execPath, args: ['dist/server/app.mjs'], env: {} },
		{
			label: 'bun --no-install dist/server/app.mjs',
			command: 'bun',
			args: ['--no-install', 'dist/server/app.mjs'],
			env: {},
		},
		{
			label: 'bun dist/server/app.mjs with a dead registry',
			command: 'bun',
			args: ['dist/server/app.mjs'],
			env: { BUN_CONFIG_REGISTRY: 'http://127.0.0.1:9' },
		},
	];
	const failures: string[] = [];
	for (const run of runs) {
		const answered = await serve(
			run.label,
			run.command,
			run.args,
			copyRoot,
			[...paths, unknownPath],
			deployEnv(run.env),
		);
		for (const pathname of paths) {
			if (answered[pathname] !== inPlace[pathname]) {
				failures.push(
					`${run.label} answered ${pathname} with ${answered[pathname]?.slice(0, 3)}, unlike ecopages start`,
				);
			}
		}
		if (!answered[unknownPath]?.startsWith('404 '))
			failures.push(`${run.label} did not answer 404 for an unknown path`);
		console.log(`${failures.length === 0 ? 'PASS' : 'CHECK'} ${run.label}: ${paths.length} paths`);
	}
	failures.push(...distFailures);
	if (failures.length > 0) throw new Error(failures.join('\n'));
	console.log(`PASS dist/ alone serves ${paths.length} paths as ecopages start does, on Node and Bun`);
} catch (error) {
	console.error(error instanceof Error ? error.message : error);
	process.exitCode = 1;
} finally {
	rmSync(copyRoot, { recursive: true, force: true });
}
