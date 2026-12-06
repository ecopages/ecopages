import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import fs from 'node:fs';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { afterEach, expect, it, vi } from 'vitest';
import { finalizeEcoPagesConfig } from '../../config/assembly/finalize-config.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import { NodeHttpRequestBridge } from './http-request-bridge.ts';
import { NodeRuntimeHost } from './runtime-host.ts';
import { NodeServerAdapter } from './server-adapter.ts';
import { IntegrationRenderer } from '../../route-renderer/orchestration/integration-renderer.ts';
import { createDevHost } from '../../dev.ts';

const tempRoots: string[] = [];

/**
 * Replaces `fs.watch` with a watcher that never reports, so the recursive watch of the fixture app starts
 * without native events. The test's assertions run before and after a page request with no file changes, so
 * nothing needs to be watched.
 */
vi.mock('node:fs', async (importOriginal) => {
	const actual = await importOriginal<typeof import('node:fs')>();
	return {
		...actual,
		watch: () =>
			Object.assign(Object.create(null), {
				on: () => {},
				close: () => {},
			}) as unknown as import('node:fs').FSWatcher,
	};
});

function createTempRoot(prefix: string): string {
	const root = path.fromNative(fs.mkdtempSync(path.join(fileSystem.tempDir(), `${prefix}-`)));
	tempRoots.push(root);
	return root;
}

afterEach(() => {
	vi.restoreAllMocks();
	for (const root of tempRoots.splice(0)) {
		fileSystem.remove(root);
	}
});

/** Writes an ES module package the fixture app imports from a browser script. */
function writeFixturePackage(rootDir: string, name: string, source: string): void {
	const packageDir = path.join(rootDir, 'node_modules', name);
	fs.mkdirSync(packageDir, { recursive: true });
	fs.writeFileSync(
		path.join(packageDir, 'package.json'),
		JSON.stringify({ name, version: '1.0.0', type: 'module', module: 'index.js' }),
	);
	fs.writeFileSync(path.join(packageDir, 'index.js'), source);
}

/** A minimal app: one HTML Page and a Browser Script that imports a package. */
async function createFixtureApp(prefix: string) {
	const rootDir = createTempRoot(prefix);
	fs.writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ name: 'warmup-gate-app', type: 'module' }));
	writeFixturePackage(rootDir, 'fixture-lib', "export const marker = 'fixture-lib-code';\n");
	fs.mkdirSync(path.join(rootDir, 'src', 'pages'), { recursive: true });
	fs.writeFileSync(path.join(rootDir, 'src', 'pages', 'index.html'), '<h1>Home</h1>');
	fs.mkdirSync(path.join(rootDir, 'src', 'scripts'), { recursive: true });
	fs.writeFileSync(
		path.join(rootDir, 'src', 'scripts', 'counter.script.ts'),
		"import { marker } from 'fixture-lib';\nexport const count = marker;\n",
	);
	return await finalizeEcoPagesConfig({ rootDir, integrations: [] });
}

it('builds the vendor graph from the browser graph scan before the first response, loading no Page module', async () => {
	vi.stubEnv('NODE_ENV', 'development');
	const appConfig = await createFixtureApp('dev-browser-graph-warmup-');
	const entriesFile = path.join(appConfig.absolutePaths.workDir, 'dev-vendor-entries.json');
	const adapter = new NodeServerAdapter({
		appConfig,
		runtime: requireAppRuntime(appConfig),
		runtimeHost: new NodeRuntimeHost(new NodeHttpRequestBridge()),
		serveOptions: {},
		options: { watch: true },
		host: createDevHost(),
	});
	const loadPageModule = vi.spyOn(IntegrationRenderer.prototype, 'loadPageModule');
	try {
		await adapter.initialize();
		await adapter.completeInitialization(createServer());

		expect(loadPageModule, 'no Page module loads before the first response').not.toHaveBeenCalled();
		const persisted = fs.readFileSync(entriesFile, 'utf8');
		expect(persisted).toContain('fixture-lib');

		const home = await adapter.handleRequest(new Request('http://localhost:3000/'));
		expect(home.status).toBe(200);

		const scriptUrl = '/assets/__eco_dev__/scripts/counter.script.ts';
		const script = await adapter.handleRequest(new Request(`http://localhost:3000${scriptUrl}`));
		expect(script.status).toBe(200);
		const code = await script.text();
		const vendorUrl = /['"](\/assets\/vendors\/[^'"]+)['"]/.exec(code)?.[1];
		assert.ok(vendorUrl, 'the compiled script should import its vendor');
		expect((await adapter.handleRequest(new Request(`http://localhost:3000${vendorUrl}`)))?.status).toBe(200);

		expect(fs.readFileSync(entriesFile, 'utf8')).toBe(persisted);
	} finally {
		await adapter.dispose();
	}
});
