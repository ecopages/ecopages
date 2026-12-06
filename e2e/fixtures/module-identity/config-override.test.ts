import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createServer, type AddressInfo } from 'node:net';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { copyFixtureApp } from '../../../packages/core/__fixtures__/app/copy-fixture-app.ts';
import { removeAppDir, stopProcessTree } from '../../utils/process-tree.ts';

const cliPath = fileURLToPath(new URL('../../../packages/ecopages/bin/cli.js', import.meta.url));
const tsxLoaderUrl = pathToFileURL(createRequire(cliPath).resolve('tsx/esm')).href;
const hasBun = spawnSync('bun', ['--version']).status === 0;
const runtimes = (hasBun ? ['node', 'bun'] : ['node']) as Array<'node' | 'bun'>;

/**
 * Turns the fixture into an app whose config is `site.config.ts`, with no `eco.config.ts`, and which imports a
 * project file without an extension, as the template configs do.
 */
function createSiteConfigApp(): string {
	const appDir = copyFixtureApp(import.meta.dirname);
	const config = readFileSync(path.join(appDir, 'eco.config.ts'), 'utf8')
		.replace(
			"import { kitajsPlugin } from '@ecopages/kitajs';",
			"import { kitajsPlugin } from '@ecopages/kitajs';\nimport { SITE_ORIGIN } from './src/lib/site-origin';",
		)
		.replace("baseUrl: process.env.ECOPAGES_BASE_URL ?? 'http://localhost:4623'", 'baseUrl: SITE_ORIGIN');
	writeFileSync(path.join(appDir, 'site.config.ts'), config);
	writeFileSync(path.join(appDir, 'src/lib/site-origin.ts'), "export const SITE_ORIGIN = 'http://localhost:4623';\n");
	rmSync(path.join(appDir, 'eco.config.ts'));
	return appDir;
}

function build(appDir: string, runtime: 'node' | 'bun', extraArgs: string[] = []) {
	return spawnSync(process.execPath, [cliPath, 'build', '--runtime', runtime, ...extraArgs], {
		cwd: appDir,
		env: { ...process.env, VITEST: '', NODE_ENV: 'production', ECOPAGES_CONFIG_FILE: '' },
		encoding: 'utf8',
		timeout: 180_000,
	});
}

describe('ecopages build with a config other than eco.config.ts', () => {
	const appDirs: string[] = [];
	const devServers: ChildProcess[] = [];

	afterEach(async () => {
		for (const server of devServers.splice(0)) await stopProcessTree(server);
		for (const appDir of appDirs.splice(0)) removeAppDir(appDir);
	});

	it.each(runtimes)('builds the graph from --config <file> on %s', { timeout: 200_000 }, (runtime) => {
		const appDir = createSiteConfigApp();
		appDirs.push(appDir);

		const result = build(appDir, runtime, ['--config', 'site.config.ts']);

		expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
		expect(existsSync(path.join(appDir, 'dist/server/manifest.json'))).toBe(true);
		expect(readFileSync(path.join(appDir, 'dist/server/eco.config.mjs'), 'utf8')).toMatch(/site-origin-[^"]+\.mjs/);
	});

	function useConfigFileOption(appDir: string, configFile: string): void {
		const appEntry = path.join(appDir, 'app.ts');
		writeFileSync(
			appEntry,
			readFileSync(appEntry, 'utf8').replace(
				'await createApp()',
				`await createApp({ configFile: '${configFile}' })`,
			),
		);
	}

	it.each(runtimes)(
		'builds when createApp({ configFile }) names the file --config chose, on %s',
		{ timeout: 200_000 },
		(runtime) => {
			const appDir = createSiteConfigApp();
			appDirs.push(appDir);
			useConfigFileOption(appDir, 'site.config.ts');

			const result = build(appDir, runtime, ['--config', 'site.config.ts']);

			expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
			expect(existsSync(path.join(appDir, 'dist/server/manifest.json'))).toBe(true);
		},
	);

	it.each(runtimes)(
		'fails, naming both files, when createApp({ configFile }) names another file than the CLI chose, on %s',
		{ timeout: 200_000 },
		(runtime) => {
			const appDir = createSiteConfigApp();
			appDirs.push(appDir);
			writeFileSync(
				path.join(appDir, 'eco.config.ts'),
				readFileSync(path.join(appDir, 'site.config.ts'), 'utf8'),
			);
			useConfigFileOption(appDir, 'site.config.ts');

			const result = build(appDir, runtime);
			const output = `${result.stdout}\n${result.stderr}`;

			expect(result.status, output).not.toBe(0);
			expect(output).toContain('site.config.ts');
			expect(output).toContain('eco.config.ts');
			expect(output).toContain('--config');
		},
	);

	it(
		'fails with a hint at --config when no eco.config.ts exists and only createApp({ configFile }) names one',
		{
			timeout: 200_000,
		},
		() => {
			const appDir = createSiteConfigApp();
			appDirs.push(appDir);
			useConfigFileOption(appDir, 'site.config.ts');

			const result = build(appDir, 'node');
			const output = `${result.stdout}\n${result.stderr}`;

			expect(result.status, output).not.toBe(0);
			expect(output).toContain(`ecopages found no eco.config.ts in ${appDir}`);
			expect(output).toContain('--config');
		},
	);

	function useInlineConfig(appDir: string): void {
		const appEntry = path.join(appDir, 'app.ts');
		writeFileSync(
			appEntry,
			`import { kitajsPlugin } from '@ecopages/kitajs';\n${readFileSync(appEntry, 'utf8').replace(
				'await createApp()',
				'await createApp({ userConfig: { rootDir: import.meta.dirname, integrations: [kitajsPlugin()] } })',
			)}`,
		);
	}

	it.each([true, false])(
		'fails clearly for createApp({ userConfig }) under the CLI (eco.config.ts present: %s)',
		{ timeout: 200_000 },
		(withConfigFile) => {
			const appDir = copyFixtureApp(import.meta.dirname);
			appDirs.push(appDir);
			useInlineConfig(appDir);
			if (!withConfigFile) rmSync(path.join(appDir, 'eco.config.ts'));

			const result = build(appDir, 'node');
			const output = `${result.stdout}\n${result.stderr}`;

			expect(result.status, output).not.toBe(0);
			expect(output).toContain('createApp({ userConfig })');
			expect(output).toContain('eco.config.ts');
		},
	);

	/**
	 * Runs `ecopages dev` until its port answers, which for a dev server that fails to start is the supervisor's error
	 * page, and returns that answer with the CLI's output so far.
	 */
	async function devStartError(appDir: string, runtime: 'node' | 'bun') {
		const port = await reservePort();
		const server = spawn(process.execPath, [cliPath, 'dev', '--runtime', runtime, '--port', String(port)], {
			cwd: appDir,
			env: {
				...process.env,
				VITEST: '',
				NODE_ENV: 'development',
				ECOPAGES_CONFIG_FILE: '',
				ECOPAGES_HOSTNAME: '127.0.0.1',
			},
			stdio: ['ignore', 'pipe', 'pipe'],
		});
		devServers.push(server);
		let output = '';
		server.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()));
		server.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));

		const response = await waitFor(`http://127.0.0.1:${port}/`, server, () => output);
		return {
			status: response.status,
			isErrorPage: response.headers.get('x-ecopages-dev-start-error') === '1',
			page: await response.text(),
			output,
			running: server.exitCode === null,
		};
	}

	it.each(runtimes.flatMap((runtime) => [true, false].map((withConfigFile) => [runtime, withConfigFile] as const)))(
		'serves the createApp({ userConfig }) error on the ecopages dev port, as the build fails, on %s (eco.config.ts present: %s)',
		{ timeout: 90_000 },
		async (runtime, withConfigFile) => {
			const appDir = copyFixtureApp(import.meta.dirname);
			appDirs.push(appDir);
			useInlineConfig(appDir);
			if (!withConfigFile) rmSync(path.join(appDir, 'eco.config.ts'));

			const result = await devStartError(appDir, runtime);

			expect(result.isErrorPage, result.output).toBe(true);
			expect(result.status).toBe(503);
			expect(result.running).toBe(true);
			expect(result.page).toContain('createApp({ userConfig })');
			expect(result.page).toContain('eco.config.ts');
			expect(result.page).toContain('--config');
		},
	);

	it.each(runtimes)(
		'serves the error of a createApp({ configFile }) that names another file than the CLI chose on the ecopages dev port, on %s',
		{ timeout: 90_000 },
		async (runtime) => {
			const appDir = createSiteConfigApp();
			appDirs.push(appDir);
			writeFileSync(
				path.join(appDir, 'eco.config.ts'),
				readFileSync(path.join(appDir, 'site.config.ts'), 'utf8'),
			);
			useConfigFileOption(appDir, 'site.config.ts');

			const result = await devStartError(appDir, runtime);

			expect(result.isErrorPage, result.output).toBe(true);
			expect(result.running).toBe(true);
			expect(result.page).toContain('site.config.ts');
			expect(result.page).toContain('eco.config.ts');
			expect(result.page).toContain('--config');
		},
	);

	it.each(runtimes)('evaluates app.ts once per build, on %s', { timeout: 200_000 }, (runtime) => {
		const appDir = copyFixtureApp(import.meta.dirname);
		appDirs.push(appDir);
		const appEntry = path.join(appDir, 'app.ts');
		writeFileSync(
			appEntry,
			`import { appendFileSync } from 'node:fs';\nappendFileSync(${JSON.stringify(path.join(appDir, 'evaluations.log'))}, 'x');\n${readFileSync(appEntry, 'utf8')}`,
		);

		const result = build(appDir, runtime);

		expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
		expect(readFileSync(path.join(appDir, 'evaluations.log'), 'utf8')).toBe('x');
	});
});

describe('ecopages start with an explicit config', () => {
	const appDirs: string[] = [];
	const servers: ChildProcess[] = [];

	afterEach(async () => {
		for (const server of servers.splice(0)) await stopProcessTree(server);
		for (const appDir of appDirs.splice(0)) removeAppDir(appDir);
	});

	function start(
		appDir: string,
		runtime: 'node' | 'bun',
		port: number,
		args: string[],
		env: Record<string, string> = {},
	) {
		const server = spawn(process.execPath, [cliPath, 'start', '--runtime', runtime, ...args], {
			cwd: appDir,
			env: {
				...process.env,
				VITEST: '',
				NODE_ENV: 'production',
				ECOPAGES_CONFIG_FILE: '',
				ECOPAGES_HOSTNAME: '127.0.0.1',
				ECOPAGES_BASE_URL: `http://127.0.0.1:${port}`,
				ECOPAGES_PORT: String(port),
				...env,
			},
			stdio: ['ignore', 'pipe', 'pipe'],
		});
		servers.push(server);
		let output = '';
		server.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()));
		server.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));
		return { server, output: () => output };
	}

	it.each(runtimes)(
		'runs the config the build used, whatever --config and ECOPAGES_CONFIG_FILE name, on %s',
		{ timeout: 200_000 },
		async (runtime) => {
			const appDir = createSiteConfigApp();
			appDirs.push(appDir);
			writeFileSync(path.join(appDir, 'other.config.ts'), "throw new Error('other.config.ts was loaded');\n");
			expect(build(appDir, runtime, ['--config', 'site.config.ts']).status).toBe(0);

			const port = await reservePort();
			const { server, output } = start(appDir, runtime, port, ['--config', 'other.config.ts'], {
				ECOPAGES_CONFIG_FILE: 'other.config.ts',
			});
			const response = await waitFor(`http://127.0.0.1:${port}/explicit`, server, output);

			expect(response.status, `${output()}\n${await response.text()}`).toBe(200);
			expect(output()).not.toContain('other.config.ts was loaded');
		},
	);

	it.each(runtimes)(
		'starts a deploy without sources when ECOPAGES_CONFIG_FILE names the config the build used, on %s',
		{ timeout: 200_000 },
		async (runtime) => {
			const appDir = createSiteConfigApp();
			appDirs.push(appDir);
			const configPath = path.join(appDir, 'site.config.ts');
			writeFileSync(
				configPath,
				readFileSync(configPath, 'utf8').replace(
					'baseUrl: SITE_ORIGIN',
					'baseUrl: process.env.ECOPAGES_BASE_URL ?? SITE_ORIGIN',
				),
			);
			expect(build(appDir, runtime, ['--config', 'site.config.ts']).status).toBe(0);
			for (const source of ['src', 'app.ts', 'site.config.ts'])
				rmSync(path.join(appDir, source), { recursive: true });

			const port = await reservePort();
			const { server, output } = start(appDir, runtime, port, [], { ECOPAGES_CONFIG_FILE: 'site.config.ts' });
			const response = await waitFor(`http://127.0.0.1:${port}/explicit`, server, output);

			expect(response.status, `${output()}\n${await response.text()}`).toBe(200);
		},
	);
});

describe('the config and the files it imports in a server graph', () => {
	const appDirs: string[] = [];
	const servers: ChildProcess[] = [];

	afterEach(async () => {
		for (const server of servers.splice(0)) await stopProcessTree(server);
		for (const appDir of appDirs.splice(0)) removeAppDir(appDir);
	});

	/**
	 * The config reads its root from `import.meta.dirname` and fails unless that is the app root, reads `site.json`
	 * next to itself through `import.meta.url`, and imports a helper that reads a declared `serverFiles` file next to
	 * its own module.
	 */
	function createRootCheckingApp(): string {
		const appDir = copyFixtureApp(import.meta.dirname);
		writeFileSync(path.join(appDir, 'site.json'), '{ "title": "Read next to the config" }\n');
		writeFileSync(path.join(appDir, 'src/lib/origin.txt'), 'http://localhost:4623\n');
		writeFileSync(
			path.join(appDir, 'src/lib/site-origin.ts'),
			"import { readFileSync } from 'node:fs';\n\nexport const SITE_ORIGIN = readFileSync(new URL('./origin.txt', import.meta.url), 'utf8').trim();\n",
		);
		writeFileSync(
			path.join(appDir, 'eco.config.ts'),
			[
				"import { existsSync, readFileSync } from 'node:fs';",
				"import { join } from 'node:path';",
				"import { defineConfig } from '@ecopages/core/config';",
				"import { kitajsPlugin } from '@ecopages/kitajs';",
				"import { SITE_ORIGIN } from './src/lib/site-origin';",
				'',
				'const rootDir = import.meta.dirname;',
				"if (!existsSync(join(rootDir, 'app.ts')) && !existsSync(join(rootDir, 'dist'))) {",
				'\tthrow new Error(`The config import.meta.dirname is not the app root: ${rootDir}`);',
				'}',
				"const site = JSON.parse(readFileSync(new URL('./site.json', import.meta.url), 'utf8')) as { title: string };",
				'',
				'export default defineConfig({',
				'\trootDir,',
				'\tdefaultMetadata: { title: site.title, description: site.title },',
				'\tbaseUrl: process.env.ECOPAGES_BASE_URL ?? SITE_ORIGIN,',
				'\tintegrations: [kitajsPlugin()],',
				"\tserverFiles: ['src/lib/origin.txt'],",
				'});',
				'',
			].join('\n'),
		);
		return appDir;
	}

	it.each(runtimes)(
		'gives the config its source folder, so a file it reads next to itself comes from the deploy root, and the files it imports their emitted one, at build and from dist/ alone, on %s',
		{ timeout: 200_000 },
		async (runtime) => {
			const appDir = createRootCheckingApp();
			appDirs.push(appDir);

			const result = build(appDir, runtime);
			expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);

			for (const source of ['src', 'app.ts', 'eco.config.ts'])
				rmSync(path.join(appDir, source), { recursive: true });
			const port = await reservePort();
			const server = spawn(runtime === 'bun' ? 'bun' : process.execPath, ['dist/server/app.mjs'], {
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
				stdio: ['ignore', 'pipe', 'pipe'],
			});
			servers.push(server);
			let output = '';
			server.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()));
			server.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));

			const response = await waitFor(`http://127.0.0.1:${port}/explicit`, server, () => output);
			expect(response.status, output).toBe(200);
		},
	);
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

describe('a programmatic host outside the ecopages CLI', () => {
	const appDirs: string[] = [];
	const servers: ChildProcess[] = [];

	afterEach(async () => {
		for (const server of servers.splice(0)) await stopProcessTree(server);
		for (const appDir of appDirs.splice(0)) removeAppDir(appDir);
	});

	it.each(runtimes)(
		'answers the inline handler of an app built from createApp({ userConfig }) with no build, on %s',
		{ timeout: 90_000 },
		async (runtime) => {
			const appDir = copyFixtureApp(import.meta.dirname);
			appDirs.push(appDir);
			rmSync(path.join(appDir, 'eco.config.ts'));
			const port = await reservePort();
			writeFileSync(
				path.join(appDir, 'host.ts'),
				[
					"import { createApp } from '@ecopages/core/create-app';",
					"import { kitajsPlugin } from '@ecopages/kitajs';",
					'',
					'const app = await createApp({',
					`\tuserConfig: { rootDir: import.meta.dirname, baseUrl: 'http://127.0.0.1:${port}', integrations: [kitajsPlugin()] },`,
					'});',
					"app.get('/host', ({ response }) => response.json({ host: true }));",
					'await app.start();',
					'',
				].join('\n'),
			);
			const command =
				runtime === 'bun' ? ['bun', ['host.ts']] : [process.execPath, ['--import', tsxLoaderUrl, 'host.ts']];
			const server = spawn(command[0] as string, command[1] as string[], {
				cwd: appDir,
				env: {
					...process.env,
					VITEST: '',
					ECOPAGES_CLI: '',
					NODE_ENV: 'production',
					ECOPAGES_HOSTNAME: '127.0.0.1',
					ECOPAGES_PORT: String(port),
				},
				stdio: ['ignore', 'pipe', 'pipe'],
			});
			servers.push(server);
			let output = '';
			server.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()));
			server.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));

			const response = await waitFor(`http://127.0.0.1:${port}/host`, server, () => output);
			expect(response.status, output).toBe(200);
			expect(await response.json()).toEqual({ host: true });
		},
	);
});
