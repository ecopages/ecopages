import fs from 'node:fs';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTempRoot } from '../../adapters/shared/hmr/hmr-manager.test-helpers.ts';
import { finalizeEcoPagesConfig } from '../../config/assembly/finalize-config.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import { attachDevServerGraph } from './dev-server-graph.test-helpers.ts';
import { fileSystem } from '@ecopages/file-system';

async function createApp() {
	const rootDir = createTempRoot('ecopages-app-module-loader');
	const page = path.join(rootDir, 'src/pages/index.api.ts');
	fs.mkdirSync(path.dirname(page), { recursive: true });
	fs.writeFileSync(page, `export const answer = 42;\n`);
	const appConfig = await finalizeEcoPagesConfig({ rootDir });
	return { appConfig, page, loader: requireAppRuntime(appConfig).moduleLoader };
}

describe('AppModuleLoader', () => {
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.restoreAllMocks();
	});

	it('imports a server module from the dev server graph', async () => {
		const { appConfig, page, loader } = await createApp();
		await attachDevServerGraph(appConfig);

		await expect(loader.importModule<{ answer: number }>(page)).resolves.toMatchObject({ answer: 42 });
	});

	it('runs a module again each time an edit is undone, although its content is that of an earlier version', async () => {
		const { appConfig, page, loader } = await createApp();
		const label = path.join(appConfig.rootDir, 'src/label.ts');
		const write = (value: string) => fs.writeFileSync(label, `export const label = '${value}';\n`);
		write('first');
		fs.writeFileSync(
			page,
			`import { label } from '../label.ts';\nObject.assign(globalThis, { __registered: label });\nexport { label };\n`,
		);
		const graph = await attachDevServerGraph(appConfig);
		const registered = async () => {
			await loader.importModule(page);
			return (globalThis as { __registered?: string }).__registered;
		};
		const history = [await registered()];

		for (const value of ['second', 'first', 'third', 'first']) {
			write(value);
			graph.markDirty([label]);
			history.push(await registered());
		}

		expect(history).toEqual(['first', 'second', 'first', 'third', 'first']);
	});

	it('fails a server module in development outside the dev server graph, naming ecopages dev', async () => {
		const { page, loader } = await createApp();

		await expect(loader.importModule(page)).rejects.toThrow(
			'src/pages/index.api.ts can only load from a server graph: run the app with ecopages dev, or with ecopages build, then ecopages start.',
		);
	});

	it('fails a server module in production that no ecopages build emitted, naming ecopages build', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const { page, loader } = await createApp();

		await expect(loader.importModule(page)).rejects.toThrow(
			'No compiled server module for src/pages/index.api.ts. Run `ecopages build`.',
		);
	});

	it('reads no file to key a Page again on later requests, nor a view it imports by key', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const { appConfig, page, loader } = await createApp();
		const outdir = path.join(appConfig.rootDir, 'dist/server');
		fs.mkdirSync(outdir, { recursive: true });
		fs.writeFileSync(path.join(outdir, 'index.mjs'), 'export const answer = 42;\n');
		requireAppRuntime(appConfig).productionServerModules = {
			outdir,
			buildId: 'test',
			modules: { 'src/pages/index.api.ts': 'index.mjs' },
			views: [],
		};
		await loader.importModule(page);
		const realpath = vi.spyOn(fileSystem, 'realpath');
		const exists = vi.spyOn(fileSystem, 'exists');

		await loader.importModule<{ answer: number }>(page);
		await loader.importSourceModule<{ answer: number }>('src/pages/index.api.ts');

		expect(realpath).not.toHaveBeenCalled();
		expect(exists.mock.calls.filter(([file]) => file !== path.join(outdir, 'index.mjs'))).toEqual([]);
	});

	it('refuses a server module that links outside the build output, as the completeness check does', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const { appConfig, page, loader } = await createApp();
		const outdir = path.join(appConfig.rootDir, 'dist/server');
		fs.mkdirSync(outdir, { recursive: true });
		const outside = path.join(appConfig.rootDir, 'outside.mjs');
		fs.writeFileSync(outside, 'export const answer = 42;\n');
		fs.symlinkSync(outside, path.join(outdir, 'index.mjs'));
		requireAppRuntime(appConfig).productionServerModules = {
			outdir,
			buildId: 'test',
			modules: { 'src/pages/index.api.ts': 'index.mjs' },
			views: [],
		};

		await expect(loader.importModule(page)).rejects.toThrow(
			'The production server module dist/server/index.mjs links outside dist. Run `ecopages build` again.',
		);
	});

	it('names a missing server module of a linked package by its package in production', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const { loader } = await createApp();
		const packageDir = createTempRoot('ecopages-app-module-loader-package');
		fs.writeFileSync(path.join(packageDir, 'package.json'), JSON.stringify({ name: '@acme/ui', version: '1.0.0' }));
		fs.mkdirSync(path.join(packageDir, 'src'));
		fs.writeFileSync(path.join(packageDir, 'src/view.ts'), 'export default 1;\n');

		await expect(loader.importModule(path.join(packageDir, 'src/view.ts'))).rejects.toThrow(
			'No compiled server module for package:@acme/ui@1.0.0/src/view.ts. Run `ecopages build`.',
		);
	});
});
