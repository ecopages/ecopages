import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { createServer } from 'node:net';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const repoRoot = path.fromFileUrl(new URL('../../../../', import.meta.url));
const cliPath = path.join(repoRoot, 'packages/ecopages/bin/cli.js');
const installedModules = path.join(repoRoot, 'node_modules/.pnpm/node_modules');

const BUILD_ORIGIN = 'https://build.example.test';
const RUNTIME_ORIGIN = 'https://run.example.test';

/**
 * An app built for {@link BUILD_ORIGIN} under the Base Path `/site`, with a sitemap, a Page and two Generated Files:
 * `llms.txt` links the origin through `toAbsoluteUrl()` and `appConfig.baseUrl`, and `stamp.txt` holds no origin and
 * writes a new value each time it runs. `localhost` is allowed so the test can request the start on its port.
 */
const sources: Record<string, string> = {
	'package.json': JSON.stringify({
		name: 'runtime-base-url-app',
		private: true,
		type: 'module',
		dependencies: { '@ecopages/core': '*', '@ecopages/ecopages-jsx': '*', '@ecopages/jsx': '*' },
	}),
	'tsconfig.json': JSON.stringify({
		compilerOptions: {
			jsx: 'react-jsx',
			jsxImportSource: '@ecopages/jsx',
			module: 'ESNext',
			moduleResolution: 'bundler',
			target: 'ES2024',
			allowImportingTsExtensions: true,
			noEmit: true,
		},
	}),
	'eco.config.ts': [
		"import { defineConfig } from '@ecopages/core/config';",
		"import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';",
		'export default defineConfig({',
		'\trootDir: import.meta.dirname,',
		`\tbaseUrl: '${BUILD_ORIGIN}',`,
		"\tbasePath: '/site',",
		"\tallowedHosts: ['localhost'],",
		'\tbuild: { standalone: false },',
		"\tsitemap: { enabled: true, extraUrls: ['/extra', 'https://elsewhere.test/page'] },",
		'\tintegrations: [ecopagesJsxPlugin()],',
		'});',
	].join('\n'),
	'app.ts': [
		"import { createApp } from '@ecopages/core/create-app';",
		'const app = await createApp();',
		"app.get('/health', () => new Response('ok'));",
		'await app.start();',
	].join('\n'),
	'src/includes/html.tsx': [
		"import { eco } from '@ecopages/core';",
		"import type { JsxRenderable } from '@ecopages/jsx';",
		'export default eco.html<JsxRenderable>({',
		"\trender: ({ children }) => (<html><head><title>Site</title></head><body>{children as 'safe'}</body></html>),",
		'});',
	].join('\n'),
	'src/pages/index.tsx': [
		"import { eco, toAbsoluteUrl, toPagePath } from '@ecopages/core';",
		"export default eco.page({ render: () => <main data-link={toAbsoluteUrl(toPagePath('/guide'))}>home</main> });",
	].join('\n'),
	'src/pages/guide.tsx': [
		"import { eco, toAbsoluteUrl, toPagePath } from '@ecopages/core';",
		"export default eco.page({ render: () => <main data-link={toAbsoluteUrl(toPagePath('/guide'))}>guide</main> });",
	].join('\n'),
	'src/pages/llms.txt.file.ts': [
		"import { eco, toAbsoluteUrl, toPagePath } from '@ecopages/core';",
		'export default eco.file({',
		"\tcontent: ({ appConfig }) => `# Site\\n- [Guide](${toAbsoluteUrl(toPagePath('/guide'))})\\n- origin ${appConfig.baseUrl}\\n`,",
		'});',
	].join('\n'),
	'src/pages/stamp.txt.file.ts': [
		"import { eco } from '@ecopages/core';",
		'export default eco.file({ content: () => `stamp ${Math.random()}` });',
	].join('\n'),
};

/** Writes the fixture into `appDir` and builds it without `ECOPAGES_BASE_URL`. */
function buildFixture(appDir: string): void {
	if (!fileSystem.exists(installedModules)) {
		throw new Error(`The fixture links ${installedModules}, which is missing. Run \`pnpm install\`.`);
	}
	mkdirSync(appDir);
	symlinkSync(installedModules, path.join(appDir, 'node_modules'), 'dir');
	for (const [file, content] of Object.entries(sources)) {
		const target = path.join(appDir, file);
		mkdirSync(path.dirname(target), { recursive: true });
		writeFileSync(target, content);
	}
	const env = { ...process.env, VITEST: '', NODE_ENV: 'production' };
	delete env.ECOPAGES_BASE_URL;
	const built = spawnSync(process.execPath, [cliPath, 'build', '--runtime', 'node'], {
		cwd: appDir,
		env,
		encoding: 'utf8',
		timeout: 180_000,
	});
	expect(built.status, `${built.stdout}\n${built.stderr}`).toBe(0);
}

async function freePort(): Promise<number> {
	const server = createServer();
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const address = server.address();
	await new Promise<void>((resolve) => server.close(() => resolve()));
	if (typeof address !== 'object' || address === null) throw new Error('No port to listen on.');
	return address.port;
}

async function stopServer(server: ChildProcess): Promise<void> {
	if (server.exitCode !== null || server.signalCode !== null) return;
	const exited = new Promise((resolve) => server.once('exit', resolve));
	if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F']);
	else server.kill();
	await exited;
}

/** Runs `ecopages start` in `appDir` with `env` added, and answers each of `requests` with its body. */
async function fetchStarted(
	appDir: string,
	env: Record<string, string>,
	requests: readonly string[],
): Promise<Record<string, string>> {
	return await withStarted(appDir, env, async (port, output) => {
		const answered: Record<string, string> = {};
		for (const request of requests) {
			const response = await fetch(`http://localhost:${port}${request}`);
			expect(response.status, `${request}\n${output()}`).toBe(200);
			answered[request] = await response.text();
		}
		return answered;
	});
}

/**
 * Requests `pathname` from the start on `port` with `host` as its `Host` header, which `fetch()` cannot set, and
 * answers its status and `Location`.
 */
function requestWithHost(port: number, host: string, pathname: string): Promise<[number, string | undefined]> {
	return new Promise((resolve, reject) => {
		const sent = httpRequest({ hostname: 'localhost', port, path: pathname, headers: { host } }, (response) => {
			response.resume();
			resolve([response.statusCode ?? 0, response.headers.location]);
		});
		sent.on('error', reject);
		sent.end();
	});
}

/** Runs `ecopages start` in `appDir` with `env` added until `use` settles with the port it answers on. */
async function withStarted<T>(
	appDir: string,
	env: Record<string, string>,
	use: (port: number, output: () => string) => Promise<T>,
): Promise<T> {
	const port = await freePort();
	const server = spawn(process.execPath, [cliPath, 'start'], {
		cwd: appDir,
		env: { ...process.env, VITEST: '', NODE_ENV: 'production', ECOPAGES_PORT: String(port), ...env },
	});
	let output = '';
	server.stdout.on('data', (chunk) => (output += chunk));
	server.stderr.on('data', (chunk) => (output += chunk));
	try {
		await vi
			.waitFor(
				async () => {
					if (server.exitCode !== null) throw new Error('ecopages start exited');
					await fetch(`http://localhost:${port}/site/health`);
				},
				{ timeout: 30_000, interval: 200 },
			)
			.catch((error: unknown) => {
				throw new Error(`ecopages start did not answer:\n${output}`, { cause: error });
			});
		return await use(port, () => output);
	} finally {
		await stopServer(server);
	}
}

describe('ecopages start with another ECOPAGES_BASE_URL than the build', () => {
	let appDir: string;
	const written = (file: string) => fileSystem.readFileSync(path.join(appDir, 'dist/client', file));

	beforeAll(() => {
		appDir = path.join(path.fromNative(mkdtempSync(path.join(repoRoot, '.runtime-base-url-'))), 'app');
		buildFixture(appDir);
	}, 200_000);

	afterAll(() => {
		if (appDir) rmSync(path.dirname(appDir), { recursive: true, force: true });
	});

	it('writes the build origin into the static output', () => {
		expect(written('llms.txt')).toBe(`# Site\n- [Guide](${BUILD_ORIGIN}/site/guide/)\n- origin ${BUILD_ORIGIN}\n`);
		expect(written('sitemap.xml')).toContain(`<loc>${BUILD_ORIGIN}/site/guide/</loc>`);
		expect(written('sitemap.xml')).not.toContain(RUNTIME_ORIGIN);
	});

	it('serves the sitemap, Generated Files and Pages on the runtime origin, leaving dist/ as built', async () => {
		const sitemap = written('sitemap.xml');
		const stamp = written('stamp.txt');

		const answered = await fetchStarted(appDir, { ECOPAGES_BASE_URL: RUNTIME_ORIGIN }, [
			'/site/guide/',
			'/site/llms.txt',
			'/site/sitemap.xml',
			'/site/stamp.txt',
		]);

		expect(answered['/site/guide/']).toContain(`data-link="${RUNTIME_ORIGIN}/site/guide/"`);
		expect(answered['/site/llms.txt']).toBe(
			`# Site\n- [Guide](${RUNTIME_ORIGIN}/site/guide/)\n- origin ${RUNTIME_ORIGIN}\n`,
		);
		expect(answered['/site/sitemap.xml']).toBe(
			sitemap.replaceAll(`<loc>${BUILD_ORIGIN}/`, `<loc>${RUNTIME_ORIGIN}/`),
		);
		expect(answered['/site/sitemap.xml']).toContain(`<loc>${RUNTIME_ORIGIN}/site/</loc>`);
		expect(answered['/site/sitemap.xml']).toContain(`<loc>${RUNTIME_ORIGIN}/site/guide/</loc>`);
		expect(answered['/site/sitemap.xml']).toContain(`<loc>${RUNTIME_ORIGIN}/site/extra</loc>`);
		expect(answered['/site/sitemap.xml']).toContain('<loc>https://elsewhere.test/page</loc>');
		expect(answered['/site/stamp.txt'], 'a file that holds no origin is not run again').toBe(stamp);
		expect(written('sitemap.xml')).toBe(sitemap);
		expect(written('llms.txt')).toContain(BUILD_ORIGIN);
	}, 60_000);

	it('redirects to a path-only Location, whatever host the request names and the runtime origin', async () => {
		const redirects = await withStarted(appDir, { ECOPAGES_BASE_URL: RUNTIME_ORIGIN }, async (port) =>
			Promise.all(
				['/site/guide?x=1', '/site?x=1', '/site//guide'].map((pathname) =>
					requestWithHost(port, new URL(RUNTIME_ORIGIN).host, pathname),
				),
			),
		);

		expect(redirects).toEqual([
			[308, '/site/guide/?x=1'],
			[308, '/site/?x=1'],
			[308, '/site/guide/'],
		]);
	}, 60_000);

	it('serves the written files when the start keeps the build origin', async () => {
		const answered = await fetchStarted(appDir, { ECOPAGES_BASE_URL: '' }, ['/site/llms.txt', '/site/sitemap.xml']);

		expect(answered['/site/llms.txt']).toBe(written('llms.txt'));
		expect(answered['/site/sitemap.xml']).toBe(written('sitemap.xml'));
	}, 60_000);
});
