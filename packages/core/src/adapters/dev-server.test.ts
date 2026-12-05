import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isDevelopmentRuntime } from '../env.ts';
import { startDevServer, type DevServer } from './dev-server.ts';

/** This package's folder, which the test app installs as `@ecopages/core`. */
const CORE_PACKAGE_DIR = path.resolve(path.dirname(path.fromFileUrl(import.meta.url)), '../..');

const appSource = (answer: number) => `import { createApp } from '@ecopages/core/create-app';

const app = await createApp({ serverOptions: { hostname: '127.0.0.1', port: 0 } });
app.get('/api/answer', (context) => context.response.json({ answer: ${answer} }));
await app.start();
`;

/** Writes an app that installs core as an app does, and makes it the working directory. */
function createAppDir(entrySource: string): string {
	const rootDir = path.fromNative(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-dev-server-'))));
	fs.writeFileSync(
		path.join(rootDir, 'package.json'),
		JSON.stringify({ type: 'module', dependencies: { '@ecopages/core': '*' } }),
	);
	fs.mkdirSync(path.join(rootDir, 'node_modules/@ecopages'), { recursive: true });
	fs.symlinkSync(CORE_PACKAGE_DIR, path.join(rootDir, 'node_modules/@ecopages/core'), 'dir');
	fs.writeFileSync(path.join(rootDir, 'eco.config.ts'), `export default { rootDir: ${JSON.stringify(rootDir)} };\n`);
	fs.writeFileSync(path.join(rootDir, 'app.ts'), entrySource);
	process.chdir(rootDir);
	return rootDir;
}

async function readAnswer(server: DevServer): Promise<unknown> {
	const response = await server.app.fetch(new Request('http://127.0.0.1/api/answer'));
	return ((await response.json()) as { answer: unknown }).answer;
}

function serverGraphs(rootDir: string): string[] {
	const graphRoot = path.join(rootDir, '.eco/server-graph');
	return fs.existsSync(graphRoot) ? fs.readdirSync(graphRoot) : [];
}

describe('startDevServer', () => {
	const originalCwd = path.cwd();
	const rootDirs: string[] = [];
	let server: DevServer | undefined;

	afterEach(async () => {
		await server?.close();
		server = undefined;
		process.chdir(originalCwd);
		vi.unstubAllEnvs();
		for (const rootDir of rootDirs.splice(0)) fs.rmSync(rootDir, { recursive: true, force: true });
	});

	it('serves the app the entry creates, in development', async () => {
		rootDirs.push(createAppDir(appSource(1)));

		server = await startDevServer();

		expect(await readAnswer(server)).toBe(1);
		expect(isDevelopmentRuntime()).toBe(true);
	});

	it('starts again from a new graph after an edit to a module the entry imports', async () => {
		const rootDir = createAppDir(appSource(1));
		rootDirs.push(rootDir);
		server = await startDevServer();
		const first = server.app;

		fs.writeFileSync(path.join(rootDir, 'app.ts'), appSource(2));

		await vi.waitFor(async () => expect(await readAnswer(server!)).toBe(2), { timeout: 20_000, interval: 100 });
		expect(server.app).not.toBe(first);
		expect(serverGraphs(rootDir)).toHaveLength(1);
	}, 30_000);

	it('removes the graphs it wrote when it closes', async () => {
		const rootDir = createAppDir(appSource(1));
		rootDirs.push(rootDir);
		server = await startDevServer();
		expect(serverGraphs(rootDir)).toHaveLength(1);

		await server.close();
		server = undefined;

		expect(serverGraphs(rootDir)).toEqual([]);
	});

	it('fails an entry that creates no app, and removes its graphs', async () => {
		const rootDir = createAppDir('export {};\n');
		rootDirs.push(rootDir);

		await expect(startDevServer()).rejects.toThrow('app.ts created no app: call createApp() when it runs.');
		expect(serverGraphs(rootDir)).toEqual([]);
	});
});
