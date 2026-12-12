import { spawnSync } from 'node:child_process';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { copyFixtureApp } from '../../../packages/core/__fixtures__/app/copy-fixture-app.ts';
import { removeAppDir, stopProcessTree } from '../../utils/process-tree.ts';
import {
	isOk,
	reservePort,
	spawnServer,
	waitForResponse,
	waitUntil,
	type ServerProcess,
} from '../../utils/server-process.ts';

const cliPath = fileURLToPath(new URL('../../../packages/ecopages/bin/cli.js', import.meta.url));
const hasBun = spawnSync('bun', ['--version']).status === 0;
const runtimes = (hasBun ? ['node', 'bun'] : ['node']) as Array<'node' | 'bun'>;

function run(appDir: string, args: string[]) {
	return spawnSync(process.execPath, [cliPath, ...args], {
		cwd: appDir,
		env: {
			...process.env,
			VITEST: '',
			NODE_ENV: 'production',
			ECOPAGES_CONFIG_FILE: '',
			ECOPAGES_HOSTNAME: '127.0.0.1',
		},
		encoding: 'utf8',
		timeout: 180_000,
	});
}

/** Leaves the fixture only static Pages, so the build needs no server and writes no `dist/server/`. */
function makeStaticOnly(appDir: string): void {
	for (const file of [
		'src/pages/api',
		'src/pages/dynamic.kita.tsx',
		'src/pages/core-identity.kita.tsx',
		'src/pages/shared.kita.tsx',
		'src/pages/barrel.kita.tsx',
	]) {
		rmSync(path.join(appDir, file), { recursive: true, force: true });
	}
	writeFileSync(
		path.join(appDir, 'app.ts'),
		"import { createApp } from '@ecopages/core/create-app';\n\nconst app = await createApp();\nawait app.start();\nawait import('./src/lib/report.ts');\n",
	);
	writeFileSync(
		path.join(appDir, 'src/lib/report.ts'),
		"import { writeFileSync } from 'node:fs';\nimport { join } from 'node:path';\n\nwriteFileSync(join(process.cwd(), 'report.txt'), 'written after the build');\n",
	);
}

describe('the server graph build process', () => {
	const appDirs: string[] = [];
	const blockers: Server[] = [];
	const servers: ServerProcess[] = [];

	afterEach(async () => {
		for (const blocker of blockers.splice(0)) await new Promise<void>((resolve) => blocker.close(() => resolve()));
		for (const server of servers.splice(0)) await stopProcessTree(server.child);
		for (const appDir of appDirs.splice(0)) removeAppDir(appDir);
	});

	function createApp(): string {
		const appDir = copyFixtureApp(import.meta.dirname);
		appDirs.push(appDir);
		return appDir;
	}

	it.each(runtimes)(
		'runs app.mjs as the main module, so an entry guarded by import.meta.main builds, on %s',
		{ timeout: 200_000 },
		(runtime) => {
			const appDir = createApp();
			const entry = path.join(appDir, 'app.ts');
			writeFileSync(
				entry,
				readFileSync(entry, 'utf8').replace('await app.start();', 'if (import.meta.main) await app.start();'),
			);

			const result = run(appDir, ['build', '--runtime', runtime]);

			expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
			expect(existsSync(path.join(appDir, 'dist/server/manifest.json'))).toBe(true);
			expect(existsSync(path.join(appDir, 'dist/client/other/index.html'))).toBe(true);
		},
	);

	it.each(runtimes)(
		'sets process.argv[1] to the real path of app.mjs, so an entry guarded by a process.argv[1] check builds, on %s',
		{ timeout: 200_000 },
		(runtime) => {
			const appDir = createApp();
			const entry = path.join(appDir, 'app.ts');
			writeFileSync(
				entry,
				`import { fileURLToPath } from 'node:url';\n${readFileSync(entry, 'utf8').replace(
					'await app.start();',
					'if (process.argv[1] === fileURLToPath(import.meta.url)) await app.start();',
				)}`,
			);

			const result = run(appDir, ['build', '--runtime', runtime]);

			expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
			expect(existsSync(path.join(appDir, 'dist/server/manifest.json'))).toBe(true);
			expect(existsSync(path.join(appDir, 'dist/client/other/index.html'))).toBe(true);
		},
	);

	it.each(runtimes)(
		'gives app.ts and the modules it imports the import.meta of their emitted files, at build and under start, on %s',
		{ timeout: 200_000 },
		async (runtime) => {
			const appDir = createApp();
			const log = path.join(appDir, 'module-files.log');
			writeFileSync(
				path.join(appDir, 'src/lib/module-file.ts'),
				[
					"import { appendFileSync } from 'node:fs';",
					"import { join } from 'node:path';",
					'',
					'export function recordModuleFiles(entryFile: string): void {',
					"\tappendFileSync(join(process.cwd(), 'module-files.log'), `${JSON.stringify([entryFile, import.meta.filename])}\\n`);",
					'}',
					'',
				].join('\n'),
			);
			const entry = path.join(appDir, 'app.ts');
			writeFileSync(
				entry,
				`import { recordModuleFiles } from './src/lib/module-file';\nrecordModuleFiles(import.meta.filename);\n${readFileSync(entry, 'utf8')}`,
			);
			const readModuleFiles = (): string[][] =>
				existsSync(log)
					? readFileSync(log, 'utf8')
							.trim()
							.split('\n')
							.map((line) => JSON.parse(line) as string[])
					: [];

			const result = run(appDir, ['build', '--runtime', runtime]);
			expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
			expect(readModuleFiles()).toHaveLength(1);

			const port = await reservePort();
			const server = spawnServer(runtime === 'bun' ? 'bun' : process.execPath, ['dist/server/app.mjs'], {
				cwd: appDir,
				env: {
					...process.env,
					VITEST: '',
					NODE_ENV: 'production',
					ECOPAGES_CONFIG_FILE: '',
					ECOPAGES_HOSTNAME: '127.0.0.1',
					ECOPAGES_BASE_URL: `http://127.0.0.1:${port}`,
					ECOPAGES_PORT: String(port),
				},
			});
			servers.push(server);
			await waitUntil(server, 'the start to record its module file', () =>
				readModuleFiles().length >= 2 ? true : undefined,
			);

			const serverDir = path.join(appDir, 'dist/server');
			const moduleFiles = readModuleFiles();
			expect(moduleFiles, 'one record from the build, one from start').toHaveLength(2);
			for (const [entryFile, moduleFile] of moduleFiles) {
				expect(entryFile).toBe(path.join(serverDir, 'app.mjs'));
				expect(path.dirname(moduleFile ?? '')).toBe(serverDir);
				expect(path.basename(moduleFile ?? '')).toMatch(/^src-lib-module-file-.+\.mjs$/u);
			}
		},
	);

	it.each(runtimes)(
		'resolves --entry-file from the working directory when the config sets rootDir, on %s',
		{ timeout: 200_000 },
		(runtime) => {
			const workspace = mkdtempSync(path.join(tmpdir(), 'eco-workspace-'));
			appDirs.push(workspace);
			const appDir = copyFixtureApp(import.meta.dirname, path.join(workspace, 'site'));
			makeStaticOnly(appDir);

			const result = run(workspace, [
				'build',
				'--runtime',
				runtime,
				'--config',
				'site/eco.config.ts',
				'--entry-file',
				'site/app.ts',
			]);

			expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
			expect(existsSync(path.join(appDir, 'dist/client/other/index.html'))).toBe(true);
		},
	);

	it.each(runtimes)(
		'fails, asking to set distDir in eco.config.ts, when the entry passes other directories to loadEcoPagesConfig, on %s',
		{ timeout: 200_000 },
		(runtime) => {
			const appDir = createApp();
			writeFileSync(
				path.join(appDir, 'app.ts'),
				[
					"import { loadEcoPagesConfig } from '@ecopages/core/config';",
					"import { createApp } from '@ecopages/core/create-app';",
					'',
					"const appConfig = await loadEcoPagesConfig({ directories: { distDir: 'out', workDir: '.work' } });",
					'const app = await createApp({ appConfig });',
					'await app.start();',
					'',
				].join('\n'),
			);

			const result = run(appDir, ['build', '--runtime', runtime]);

			const output = `${result.stdout}\n${result.stderr}`;
			expect(result.status, output).not.toBe(0);
			expect(output).toContain('loadEcoPagesConfig({ directories }) sets distDir to');
			expect(output).toContain('Set distDir in eco.config.ts');
			expect(existsSync(path.join(appDir, 'out'))).toBe(false);
			expect(existsSync(path.join(appDir, 'dist/server'))).toBe(false);
		},
	);

	it.each(runtimes)(
		'prepares the build with the core the entry resolves, not one the working directory resolves, on %s',
		{ timeout: 200_000 },
		(runtime) => {
			const workspace = mkdtempSync(path.join(tmpdir(), 'eco-workspace-'));
			appDirs.push(workspace);
			const appDir = copyFixtureApp(import.meta.dirname, path.join(workspace, 'site'));
			makeStaticOnly(appDir);
			const otherCore = path.join(workspace, 'node_modules/@ecopages/core');
			mkdirSync(otherCore, { recursive: true });
			writeFileSync(
				path.join(otherCore, 'package.json'),
				JSON.stringify({
					name: '@ecopages/core',
					type: 'module',
					exports: { './server-graph': './server-graph.js' },
				}),
			);
			writeFileSync(
				path.join(otherCore, 'server-graph.js'),
				"export async function prepareServerGraphEntry() {\n\tthrow new Error('the working directory core prepared the build');\n}\n",
			);

			const result = run(workspace, [
				'build',
				'--runtime',
				runtime,
				'--config',
				'site/eco.config.ts',
				'--entry-file',
				'site/app.ts',
			]);

			expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
			expect(existsSync(path.join(appDir, 'dist/client/other/index.html'))).toBe(true);
		},
	);

	it.each(runtimes)(
		'prepares the build only in the process the CLI launched, not in a child the build forks, on %s',
		{ timeout: 200_000 },
		(runtime) => {
			const appDir = createApp();
			writeFileSync(
				path.join(appDir, 'child.mjs'),
				"import { writeFileSync } from 'node:fs';\nimport { join } from 'node:path';\n\nwriteFileSync(join(process.cwd(), 'child-ran.txt'), 'ran');\n",
			);
			const entry = path.join(appDir, 'app.ts');
			writeFileSync(
				entry,
				[
					"import { fork } from 'node:child_process';",
					"import { writeFileSync } from 'node:fs';",
					"import { join } from 'node:path';",
					"const child = fork(join(process.cwd(), 'child.mjs'), { stdio: 'inherit' });",
					"const childExit = await new Promise((resolve) => child.on('exit', resolve));",
					"writeFileSync(join(process.cwd(), 'child-exit.txt'), String(childExit));",
					readFileSync(entry, 'utf8'),
				].join('\n'),
			);

			const result = run(appDir, ['build', '--runtime', runtime]);

			expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
			expect(readFileSync(path.join(appDir, 'child-ran.txt'), 'utf8')).toBe('ran');
			expect(readFileSync(path.join(appDir, 'child-exit.txt'), 'utf8')).toBe('0');
			expect(`${result.stdout}\n${result.stderr}`).not.toContain('app.start() never ran');
			expect(existsSync(path.join(appDir, 'dist/server/manifest.json'))).toBe(true);
			expect(existsSync(path.join(appDir, 'dist/client/other/index.html'))).toBe(true);
		},
	);

	it.each(runtimes)(
		'lets a static-only entry import from the graph after the build, then removes the graph, on %s',
		{ timeout: 200_000 },
		(runtime) => {
			const appDir = createApp();
			makeStaticOnly(appDir);

			const result = run(appDir, ['build', '--runtime', runtime]);

			expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
			expect(readFileSync(path.join(appDir, 'report.txt'), 'utf8')).toBe('written after the build');
			expect(existsSync(path.join(appDir, 'dist/server'))).toBe(false);
			expect(existsSync(path.join(appDir, 'dist/client/other/index.html'))).toBe(true);
		},
	);

	/** Windows has no SIGTERM: `stopProcessTree()` ends the preview with `taskkill /F`, which no process can handle. */
	it.skipIf(process.platform === 'win32').each(runtimes)(
		'removes the graph of a static-only preview that SIGTERM stops, as a test runner stops it, on %s',
		{ timeout: 200_000 },
		async (runtime) => {
			const appDir = createApp();
			makeStaticOnly(appDir);
			const port = await reservePort();
			const server = spawnServer(
				process.execPath,
				[cliPath, 'preview', '--runtime', runtime, '--port', String(port)],
				{
					cwd: appDir,
					env: {
						...process.env,
						VITEST: '',
						NODE_ENV: 'production',
						ECOPAGES_CONFIG_FILE: '',
						ECOPAGES_HOSTNAME: '127.0.0.1',
					},
				},
			);
			servers.push(server);
			await waitForResponse(server, `http://127.0.0.1:${port}/other`, { ready: isOk, timeoutMs: 180_000 });
			expect(existsSync(path.join(appDir, 'dist/server/app.mjs')), 'the graph serves the preview').toBe(true);

			await stopProcessTree(server.child);

			expect(existsSync(path.join(appDir, 'dist/server')), server.output()).toBe(false);
			expect(existsSync(path.join(appDir, 'dist/client/other/index.html'))).toBe(true);
		},
	);

	it.each(runtimes)(
		'emits a view the entry registers by path after the graph into server-modules.json and the static export, on %s',
		{ timeout: 200_000 },
		async (runtime) => {
			const appDir = createApp();
			writeFileSync(
				path.join(appDir, 'src/views/not-found.kita.tsx'),
				"import { eco } from '@ecopages/core';\n\nexport default eco.page({\n\trender: () => <h1>custom not found</h1>,\n});\n",
			);
			const entry = path.join(appDir, 'app.ts');
			writeFileSync(
				entry,
				`import { join } from 'node:path';\nimport { createViewReference } from '@ecopages/core';\n${readFileSync(
					entry,
					'utf8',
				).replace(
					'await app.start();',
					"app.notFound(createViewReference(join(process.cwd(), 'src/views/not-found.kita.tsx'), 'kitajs'));\nawait app.start();",
				)}`,
			);

			const result = run(appDir, ['build', '--runtime', runtime]);

			expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
			const modules = JSON.parse(readFileSync(path.join(appDir, 'dist/server/server-modules.json'), 'utf8')) as {
				modules: Record<string, string>;
			};
			expect(Object.keys(modules.modules)).toContain('src/views/not-found.kita.tsx');
			expect(readFileSync(path.join(appDir, 'dist/client/404.html'), 'utf8')).toContain('custom not found');
		},
	);

	it.each(
		runtimes.flatMap((runtime) => (['build', 'preview'] as const).map((command) => [runtime, command] as const)),
	)(
		'fails, naming the cause, when the entry never starts the app, on %s %s',
		{ timeout: 200_000 },
		(runtime, command) => {
			const appDir = createApp();
			const entry = path.join(appDir, 'app.ts');
			writeFileSync(
				entry,
				readFileSync(entry, 'utf8').replace('await app.start();', 'if (process.env.NEVER) await app.start();'),
			);

			const result = run(appDir, [command, '--runtime', runtime]);

			expect(result.status, `${result.stdout}\n${result.stderr}`).not.toBe(0);
			expect(`${result.stdout}\n${result.stderr}`).toContain('app.start() never ran');
			expect(existsSync(path.join(appDir, 'dist/server'))).toBe(false);
		},
	);

	it.each(runtimes)(
		'keeps a finished build when preview then fails to listen, on %s',
		{ timeout: 200_000 },
		async (runtime) => {
			const appDir = createApp();
			const blocker = createServer();
			await new Promise<void>((resolve) => blocker.listen(0, '127.0.0.1', resolve));
			blockers.push(blocker);
			const { port } = blocker.address() as AddressInfo;

			const result = run(appDir, ['preview', '--runtime', runtime, '--port', String(port)]);

			expect(result.status, `${result.stdout}\n${result.stderr}`).not.toBe(0);
			expect(existsSync(path.join(appDir, 'dist/server/manifest.json'))).toBe(true);
		},
	);

	it.each(runtimes)(
		'removes the graph of a build that failed, which never wrote its deploy manifest, on %s',
		{ timeout: 200_000 },
		(runtime) => {
			const appDir = createApp();
			writeFileSync(
				path.join(appDir, 'src/pages/broken.kita.tsx'),
				"import { eco } from '@ecopages/core';\n\nexport default eco.page({\n\trender: () => {\n\t\tthrow new Error('broken page');\n\t},\n});\n",
			);

			const result = run(appDir, ['build', '--runtime', runtime]);

			expect(result.status, `${result.stdout}\n${result.stderr}`).not.toBe(0);
			expect(`${result.stdout}\n${result.stderr}`).toContain('broken page');
			expect(existsSync(path.join(appDir, 'dist/server'))).toBe(false);
		},
	);
});
