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
 * Copies the fixture, whose `node_modules` links the workspace core, and makes it report which core it runs.
 *
 * @remarks
 * The config sets up a Processor that logs each `setup()`, and adds the `eco` object of the core it imports to a
 * process-wide set; `app.ts` adds its own once `createApp()` returned and logs the size of the set. One core
 * instance gives one object. A second core beside the build's fails `createApp()` (`takePreparedServerGraphApp`).
 *
 * Two project modules log each evaluation: `shared.ts`, which the config and `app.ts` import, and `app-only.ts`,
 * which `app.ts` imports directly and through `app-reexport.ts`. `app.ts` logs how often each was evaluated.
 */
function createReportingApp(): { appDir: string; log: () => string[] } {
	const appDir = copyFixtureApp(import.meta.dirname);
	const logFile = path.join(appDir, 'core.log');
	const evaluation = (name: string) =>
		`((globalThis as { __ecoEvaluations?: string[] }).__ecoEvaluations ??= []).push(${JSON.stringify(name)});\n`;
	writeFileSync(
		path.join(appDir, 'src/lib/shared.ts'),
		`${evaluation('shared')}export const registry: string[] = [];\n`,
	);
	writeFileSync(path.join(appDir, 'src/lib/app-only.ts'), `${evaluation('app-only')}export const appOnly = {};\n`);
	writeFileSync(path.join(appDir, 'src/lib/app-reexport.ts'), "export { appOnly } from './app-only';\n");
	const config = readFileSync(path.join(appDir, 'eco.config.ts'), 'utf8')
		.replace(
			"import { defineConfig } from '@ecopages/core/config';",
			[
				"import { appendFileSync } from 'node:fs';",
				"import { eco } from '@ecopages/core';",
				"import { defineConfig } from '@ecopages/core/config';",
				"import { Processor } from '@ecopages/core/processor';",
				"import { registry } from './src/lib/shared';",
				'',
				"registry.push('from the config');",
				'class SetupLogProcessor extends Processor {',
				"\tconstructor() { super({ name: 'setup-log' }); }",
				`\tasync setup(): Promise<void> { appendFileSync(${JSON.stringify(logFile)}, 'setup\\n'); }`,
				'}',
				'',
				'const cores = ((globalThis as { __ecoCores?: Set<unknown> }).__ecoCores ??= new Set());',
				'cores.add(eco);',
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
			"import { appendFileSync } from 'node:fs';\nimport { eco } from '@ecopages/core';\nimport { createApp } from '@ecopages/core/create-app';\nimport { registry } from './src/lib/shared';\nimport { appOnly } from './src/lib/app-only';\nimport { appOnly as reexported } from './src/lib/app-reexport';",
		)
		.replace(
			'export const app = await createApp();',
			[
				'export const app = await createApp();',
				'const cores = ((globalThis as { __ecoCores?: Set<unknown> }).__ecoCores ??= new Set());',
				'cores.add(eco);',
				`appendFileSync(${JSON.stringify(logFile)}, \`cores \${cores.size}\\n\`);`,
				'const evaluations = (globalThis as { __ecoEvaluations?: string[] }).__ecoEvaluations ?? [];',
				'const count = (name: string) => evaluations.filter((entry) => entry === name).length;',
				`appendFileSync(${JSON.stringify(logFile)}, \`copies shared=\${count('shared')} app-only=\${count('app-only')} registry=\${registry.length} same=\${appOnly === reexported}\\n\`);`,
			].join('\n'),
		);
	writeFileSync(path.join(appDir, 'app.ts'), app);
	return {
		appDir,
		log: () => (existsSync(logFile) ? readFileSync(logFile, 'utf8').trim().split('\n') : []),
	};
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

	async function serve(appDir: string, command: string[], port: number): Promise<void> {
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
			expect(log()).toEqual(['setup', 'cores 1', 'copies shared=2 app-only=1 registry=0 same=true']);
			const graphFiles = readdirSync(path.join(appDir, 'dist/server'));
			expect(graphFiles.filter((file) => /ecopages-core|packages-core-/u.test(file))).toEqual([]);

			const startPort = await reservePort();
			await serve(appDir, ['start', '--runtime', runtime], startPort);
			expect(log().slice(3)).toEqual(['cores 1', 'copies shared=1 app-only=1 registry=1 same=true']);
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

			expect(log()).toEqual(['setup', 'cores 1', 'copies shared=2 app-only=1 registry=0 same=true']);
		},
	);
});
