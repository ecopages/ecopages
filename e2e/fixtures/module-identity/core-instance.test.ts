import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { copyFixtureApp } from '../../../packages/core/__fixtures__/app/copy-fixture-app.ts';

const cliPath = fileURLToPath(new URL('../../../packages/ecopages/bin/cli.js', import.meta.url));
const hasBun = spawnSync('bun', ['--version']).status === 0;
const runtimes = (hasBun ? ['node', 'bun'] : ['node']) as Array<'node' | 'bun'>;

/**
 * Copies the fixture, whose `node_modules` links the workspace core, and makes it report which core and which copy of
 * each module it runs.
 *
 * @remarks
 * Every report goes to `core.log`, so nothing outside the modules is shared:
 * - the config sets up a Processor that logs each `setup()`; `app.ts` checks it is an instance of the `Processor`
 *   class of its own core import, which holds only when the config and the app share one core;
 * - `shared.ts`, which the config and `app.ts` import, and `app-only.ts`, which `app.ts` imports directly and through
 *   `app-reexport.ts`, log each evaluation;
 * - `app.ts` hands its `eco` to `app-core.ts`, and the Endpoint `/api/core` compares its own `eco` import with it.
 */
function createReportingApp(): { appDir: string; log: () => string[] } {
	const appDir = copyFixtureApp(import.meta.dirname);
	const logFile = path.join(appDir, 'core.log');
	const append = (line: string) => `appendFileSync(${JSON.stringify(logFile)}, ${line} + '\\n');`;
	const evaluation = (name: string) =>
		`import { appendFileSync } from 'node:fs';\n${append(JSON.stringify(`eval ${name}`))}\n`;
	writeFileSync(
		path.join(appDir, 'src/lib/shared.ts'),
		`${evaluation('shared')}export const registry: string[] = [];\n`,
	);
	writeFileSync(path.join(appDir, 'src/lib/app-only.ts'), `${evaluation('app-only')}export const appOnly = {};\n`);
	writeFileSync(path.join(appDir, 'src/lib/app-reexport.ts'), "export { appOnly } from './app-only';\n");
	writeFileSync(
		path.join(appDir, 'src/lib/app-core.ts'),
		'let appEco: unknown;\nexport const setAppCore = (eco: unknown) => { appEco = eco; };\nexport const appCore = () => appEco;\n',
	);
	writeFileSync(
		path.join(appDir, 'src/pages/api/core.api.ts'),
		[
			"import { defineGet, eco } from '@ecopages/core';",
			"import { appCore } from '../../lib/app-core';",
			'',
			'export const GET = defineGet({',
			'\thandler: async ({ response }) => response.json({ sameCoreAsApp: appCore() === eco }),',
			'});',
			'',
		].join('\n'),
	);
	const config = readFileSync(path.join(appDir, 'eco.config.ts'), 'utf8')
		.replace(
			"import { defineConfig } from '@ecopages/core/config';",
			[
				"import { appendFileSync } from 'node:fs';",
				"import { defineConfig } from '@ecopages/core/config';",
				"import { Processor } from '@ecopages/core/processor';",
				"import { registry } from './src/lib/shared';",
				'',
				"registry.push('from the config');",
				'',
				'class SetupLogProcessor extends Processor {',
				"\tconstructor() { super({ name: 'setup-log' }); }",
				`\tasync setup(): Promise<void> { ${append("'setup'")} }`,
				'}',
			].join('\n'),
		)
		.replace(
			'integrations: [kitajsPlugin()],',
			'integrations: [kitajsPlugin()],\n\tprocessors: [new SetupLogProcessor()],',
		);
	writeFileSync(path.join(appDir, 'eco.config.ts'), config);
	const app = readFileSync(path.join(appDir, 'app.ts'), 'utf8')
		.replace(
			"import { createApp } from '@ecopages/core/create-app';",
			[
				"import { appendFileSync } from 'node:fs';",
				"import { eco } from '@ecopages/core';",
				"import { loadEcoPagesConfig } from '@ecopages/core/config';",
				"import { createApp } from '@ecopages/core/create-app';",
				"import { Processor } from '@ecopages/core/processor';",
				"import { setAppCore } from './src/lib/app-core';",
				"import { appOnly } from './src/lib/app-only';",
				"import { appOnly as reexported } from './src/lib/app-reexport';",
				"import { registry } from './src/lib/shared';",
			].join('\n'),
		)
		.replace(
			'export const app = await createApp();',
			[
				'setAppCore(eco);',
				'const appConfig = await loadEcoPagesConfig();',
				'export const app = await createApp({ appConfig });',
				'const configCore = [...appConfig.processors.values()].every((processor) => processor instanceof Processor);',
				append('`app configCore=${configCore} registry=${registry.length} reexport=${appOnly === reexported}`'),
			].join('\n'),
		);
	writeFileSync(path.join(appDir, 'app.ts'), app);
	return {
		appDir,
		log: () => (existsSync(logFile) ? readFileSync(logFile, 'utf8').trim().split('\n') : []),
	};
}

/** How often each line occurs in `lines`. */
function tally(lines: readonly string[]): Record<string, number> {
	const counts: Record<string, number> = {};
	for (const line of lines) counts[line] = (counts[line] ?? 0) + 1;
	return counts;
}

const childEnv = (port: number) => ({
	...process.env,
	VITEST: '',
	NODE_ENV: 'production',
	ECOPAGES_CONFIG_FILE: '',
	ECOPAGES_HOSTNAME: '127.0.0.1',
	ECOPAGES_BASE_URL: `http://127.0.0.1:${port}`,
	ECOPAGES_PORT: String(port),
});

async function reservePort(): Promise<number> {
	const server = createServer();
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address() as AddressInfo;
	await new Promise<void>((resolve) => server.close(() => resolve()));
	return port;
}

async function waitFor(url: string, server: ChildProcess, output: () => string): Promise<Response> {
	const deadline = Date.now() + 60_000;
	while (Date.now() < deadline) {
		if (server.exitCode !== null) throw new Error(`The server exited before listening.\n${output()}`);
		try {
			return await fetch(url);
		} catch {
			await new Promise((resolve) => setTimeout(resolve, 200));
		}
	}
	throw new Error(`The server did not answer ${url}.\n${output()}`);
}

describe('one core instance per process', () => {
	const appDirs: string[] = [];
	const servers: ChildProcess[] = [];

	afterEach(async () => {
		for (const server of servers.splice(0)) {
			if (server.exitCode !== null || server.signalCode !== null) continue;
			const exited = once(server, 'exit');
			server.kill('SIGKILL');
			await exited;
		}
		for (const appDir of appDirs.splice(0)) rmSync(appDir, { recursive: true, force: true });
	});

	async function serve(appDir: string, command: string[], port: number): Promise<ChildProcess> {
		const server = spawn(process.execPath, [cliPath, ...command], {
			cwd: appDir,
			env: childEnv(port),
			stdio: ['ignore', 'pipe', 'pipe'],
		});
		servers.push(server);
		let output = '';
		server.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()));
		server.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));
		const response = await waitFor(`http://127.0.0.1:${port}/`, server, () => output);
		expect(response.status, output).toBeLessThan(500);
		return server;
	}

	async function expectEndpointOnAppCore(port: number): Promise<void> {
		const response = await fetch(`http://127.0.0.1:${port}/api/core`);
		expect(await response.json()).toEqual({ sameCoreAsApp: true });
	}

	it.each(runtimes)(
		'builds with one core and one Processor setup, the config imports as a copy of their own, and no copy of core in the graph, on %s',
		{ timeout: 200_000 },
		async (runtime) => {
			const { appDir, log } = createReportingApp();
			appDirs.push(appDir);
			const port = await reservePort();

			const result = spawnSync(process.execPath, [cliPath, 'build', '--runtime', runtime], {
				cwd: appDir,
				env: childEnv(port),
				encoding: 'utf8',
				timeout: 180_000,
			});

			expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
			const built = log();
			expect(tally(built)).toEqual({
				setup: 1,
				'eval shared': 2,
				'eval app-only': 1,
				'app configCore=true registry=0 reexport=true': 1,
			});
			const graphFiles = readdirSync(path.join(appDir, 'dist/server'));
			expect(graphFiles.filter((file) => /ecopages-core|packages-core-/u.test(file))).toEqual([]);

			const startPort = await reservePort();
			await serve(appDir, ['start', '--runtime', runtime], startPort);
			expect(tally(log().slice(built.length))).toEqual({
				'eval shared': 1,
				'eval app-only': 1,
				'app configCore=true registry=1 reexport=true': 1,
			});
			await expectEndpointOnAppCore(startPort);
		},
	);

	it.each(runtimes)(
		'previews with one core and one Processor setup in one process, on %s',
		{ timeout: 200_000 },
		async (runtime) => {
			const { appDir, log } = createReportingApp();
			appDirs.push(appDir);
			const port = await reservePort();

			await serve(appDir, ['preview', '--runtime', runtime, '--port', String(port)], port);

			expect(tally(log())).toEqual({
				setup: 1,
				'eval shared': 2,
				'eval app-only': 1,
				'app configCore=true registry=0 reexport=true': 1,
			});
		},
	);
});
