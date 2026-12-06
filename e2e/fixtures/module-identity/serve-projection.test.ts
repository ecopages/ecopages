import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { request } from 'node:http';
import { createServer, type AddressInfo } from 'node:net';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { copyFixtureApp } from '../../../packages/core/__fixtures__/app/copy-fixture-app.ts';
import { removeAppDir, stopProcessTree } from '../../utils/process-tree.ts';

const cliPath = fileURLToPath(new URL('../../../packages/ecopages/bin/cli.js', import.meta.url));

/** The environment of a build or a start, with no base URL or config file inherited from the test process. */
function productionEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
	const { ECOPAGES_BASE_URL: _baseUrl, ECOPAGES_CONFIG_FILE: _configFile, ...inherited } = process.env;
	return { ...inherited, VITEST: '', NODE_ENV: 'production', ...extra };
}

function build(appDir: string) {
	return spawnSync(process.execPath, [cliPath, 'build', '--runtime', 'node'], {
		cwd: appDir,
		env: productionEnv(),
		encoding: 'utf8',
		timeout: 180_000,
	});
}

function edit(appDir: string, file: string, replace: (source: string) => string): void {
	const filePath = path.join(appDir, file);
	writeFileSync(filePath, replace(readFileSync(filePath, 'utf8')));
}

async function reservePort(): Promise<number> {
	const server = createServer();
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address() as AddressInfo;
	await new Promise<void>((resolve) => server.close(() => resolve()));
	return port;
}

/** A GET to the server on `port` that names `host`, as a request for that site through a proxy does. */
function get(port: number, pathname: string, host: string): Promise<{ status: number; body: string }> {
	return new Promise((resolve, reject) => {
		const outgoing = request({ host: '127.0.0.1', port, path: pathname, headers: { host } }, (response) => {
			let body = '';
			response.on('data', (chunk: Buffer) => (body += chunk.toString()));
			response.on('end', () => resolve({ status: response.statusCode ?? 0, body }));
		});
		outgoing.on('error', reject);
		outgoing.end();
	});
}

describe('the serve projection eco.serve.mjs', () => {
	const appDirs: string[] = [];
	const servers: ChildProcess[] = [];

	afterEach(async () => {
		for (const server of servers.splice(0)) await stopProcessTree(server);
		for (const appDir of appDirs.splice(0)) removeAppDir(appDir);
	});

	function createFixtureApp(): string {
		const appDir = copyFixtureApp(import.meta.dirname);
		appDirs.push(appDir);
		return appDir;
	}

	it(
		'fails the build, naming the Integration and the option, when a serve option is not JSON',
		{ timeout: 200_000 },
		() => {
			const appDir = createFixtureApp();
			edit(appDir, 'eco.config.ts', (source) =>
				source.replace(
					'integrations: [kitajsPlugin()],',
					"integrations: [kitajsPlugin({ extensions: ['.kita.tsx'], wrap: (html: string) => html } as never)],",
				),
			);

			const result = build(appDir);
			const output = `${result.stdout}\n${result.stderr}`;

			expect(result.status, output).not.toBe(0);
			expect(output).toContain(
				'Integration "kitajs" declares serve options that are not JSON: options.wrap is a function.',
			);
		},
	);

	it(
		'fails the build, naming the chain, when app code reaches a build-only package through the config',
		{ timeout: 200_000 },
		() => {
			const appDir = createFixtureApp();
			edit(
				appDir,
				'eco.config.ts',
				(source) =>
					`import { Processor } from '@ecopages/core/processor';\n${source}\nexport const SITE_NAME = 'Probe';\nexport const processorBase = Processor;\n`,
			);
			edit(appDir, 'app.ts', (source) =>
				source.replace(
					"import { eco } from '@ecopages/core';",
					"import { eco } from '@ecopages/core';\nimport { SITE_NAME } from './eco.config';\nconsole.log(SITE_NAME);",
				),
			);

			const result = build(appDir);
			const output = `${result.stdout}\n${result.stderr}`;

			expect(result.status, output).not.toBe(0);
			expect(output).toContain(
				'app.ts imports eco.config.ts, which imports @ecopages/core/processor, which imports',
			);
			expect(output).toContain('A production start loads every module app code imports');
		},
	);

	it(
		'starts from eco.serve.mjs, with the serve config and the base URL the start environment sets',
		{ timeout: 200_000 },
		async () => {
			const appDir = createFixtureApp();
			edit(appDir, 'app.ts', (source) =>
				source
					.replace(
						"import { createApp } from '@ecopages/core/create-app';",
						"import { loadEcoPagesConfig } from '@ecopages/core/config';\nimport { createApp } from '@ecopages/core/create-app';",
					)
					.replace(
						'export const app = await createApp();',
						[
							'const appConfig = await loadEcoPagesConfig();',
							'export const app = await createApp({ appConfig });',
							"app.get('/serve-config', ({ response }) => response.json({",
							'\tbaseUrl: appConfig.baseUrl,',
							'\tintegrations: appConfig.integrations.map(({ name, serve }) => [name, serve.module]),',
							'\tprocessors: appConfig.processors.size,',
							'\tloaders: appConfig.loaders.size,',
							'}));',
						].join('\n'),
					),
			);

			const result = build(appDir);
			expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
			expect(existsSync(path.join(appDir, 'dist/server/eco.serve.mjs'))).toBe(true);
			expect(existsSync(path.join(appDir, 'dist/server/eco.config.mjs'))).toBe(false);
			edit(appDir, 'eco.config.ts', () => "throw new Error('a start imported the config');\n");

			const port = await reservePort();
			const server = spawn(process.execPath, ['dist/server/app.mjs'], {
				cwd: appDir,
				env: productionEnv({
					ECOPAGES_HOSTNAME: '127.0.0.1',
					ECOPAGES_PORT: String(port),
					ECOPAGES_BASE_URL: 'https://shop.example',
				}),
				stdio: ['ignore', 'pipe', 'pipe'],
			});
			servers.push(server);
			let output = '';
			server.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()));
			server.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));

			const deadline = Date.now() + 60_000;
			let answer: { status: number; body: string } | undefined;
			while (!answer && Date.now() < deadline) {
				if (server.exitCode !== null) throw new Error(`The start exited before listening.\n${output}`);
				answer = await get(port, '/serve-config', 'shop.example').catch(async () => {
					await new Promise((resolve) => setTimeout(resolve, 200));
					return undefined;
				});
			}

			expect(answer?.status, output).toBe(200);
			expect(JSON.parse(answer!.body)).toEqual({
				baseUrl: 'https://shop.example',
				integrations: [
					['kitajs', '@ecopages/kitajs/serve'],
					['html-pages', '@ecopages/core/html-pages/serve'],
				],
				processors: 0,
				loaders: 0,
			});
			expect((await get(port, '/other', 'shop.example')).status).toBe(200);
			expect((await get(port, '/other', 'localhost')).status).not.toBe(200);
		},
	);
});
