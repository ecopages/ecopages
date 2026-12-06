import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReturnParseCliArgs } from '../utils/parse-cli-args.ts';

afterEach(() => {
	vi.doUnmock('../utils/parse-cli-args.ts');
	vi.doUnmock('./node/create-app.ts');
	vi.doUnmock('../config/assembly/finalize-config.ts');
	vi.resetModules();
});

describe('createApp initialization', () => {
	it('resolves command-line options once and passes them to the concrete app factory', async () => {
		const cliArgs: ReturnParseCliArgs = {
			preview: true,
			build: false,
			start: false,
			dev: false,
			serveOnly: true,
			keepGoing: false,
			port: 4200,
			hostname: '127.0.0.1',
		};
		const laterCliArgs: ReturnParseCliArgs = {
			...cliArgs,
			preview: false,
			serveOnly: false,
			keepGoing: false,
			start: true,
		};
		const parseCliArgs = vi.fn().mockReturnValueOnce(cliArgs).mockReturnValue(laterCliArgs);
		const createdApp = { created: true };
		const createNodeApp = vi.fn().mockReturnValue(createdApp);
		vi.doMock('../utils/parse-cli-args.ts', () => ({ parseCliArgs }));
		vi.doMock('./node/create-app.ts', () => ({
			createNodeApp,
			EcopagesApp: class EcopagesApp {},
		}));
		vi.resetModules();

		const { createApp } = await import('./create-app.ts');
		const appConfig = { marker: 'app-config' };
		const serverOptions = { port: 4300 };
		const app = await createApp({ appConfig: appConfig as never, serverOptions });

		expect(parseCliArgs).toHaveBeenCalledOnce();
		expect(createNodeApp).toHaveBeenCalledOnce();
		expect(createNodeApp).toHaveBeenCalledWith({ appConfig, serverOptions, cliArgs });
		expect(app).toBe(createdApp);
	});

	it('fails clearly for createApp({ userConfig }) in a server graph the CLI built', async () => {
		vi.doMock('./node/create-app.ts', () => ({ createNodeApp: vi.fn(), EcopagesApp: class EcopagesApp {} }));
		vi.resetModules();

		const { createAppFromServerGraph } = await import('./create-app.ts');

		await expect(
			createAppFromServerGraph(
				{
					url: path.toFileUrl(path.resolve('/app/dist/server/')).href,
					cwd: '../..',
					sourceConfig: '../../eco.config.ts',
				},
				{ userConfig: { rootDir: '/app' } },
			),
		).rejects.toThrow(/createApp\(\{ userConfig \}\).*eco\.config\.ts/su);
	});

	it('fails clearly for createApp({ appConfig }) that moves an output folder away from the config ecopages build prepared', async () => {
		vi.doMock('./node/create-app.ts', () => ({ createNodeApp: vi.fn(), EcopagesApp: class EcopagesApp {} }));
		vi.resetModules();
		const { registerPreparedServerGraphApp, takePreparedServerGraphApp } =
			await import('../deployment/server-graph.ts');
		const { createAppFromServerGraph } = await import('./create-app.ts');
		const rootDir = path.resolve('/app');
		const graphDir = path.join(rootDir, 'dist/server');
		const graph = { url: path.toFileUrl(graphDir).href, cwd: '../..', sourceConfig: '../../eco.config.ts' };
		registerPreparedServerGraphApp(graphDir, { rootDir, distDir: 'dist', workDir: '.eco' } as never);

		try {
			const created = createAppFromServerGraph(graph, {
				appConfig: { rootDir, distDir: 'out', workDir: '.eco' } as never,
			});
			await expect(created).rejects.toThrow(
				`createApp({ appConfig }) sets distDir to ${path.join(rootDir, 'out')}, but ${path.join(rootDir, 'eco.config.ts')} sets ${path.join(rootDir, 'dist')},`,
			);
			await expect(created).rejects.toThrow('Set distDir in eco.config.ts');
		} finally {
			takePreparedServerGraphApp(graphDir);
		}
	});

	it('keeps the dev config available for a valid retry after rejecting a different config twice', async () => {
		const createNodeApp = vi.fn();
		vi.doMock('./node/create-app.ts', () => ({ createNodeApp, EcopagesApp: class EcopagesApp {} }));
		vi.resetModules();
		const { peekPreparedServerGraphApp, registerPreparedServerGraphApp, takePreparedServerGraphApp } =
			await import('../deployment/server-graph.ts');
		const { finalizeEcoPagesConfig } = await import('../config/assembly/finalize-config.ts');
		const { DevServerGraph } = await import('../build/server/dev-server-graph.ts');
		const { requireAppRuntime } = await import('../utils/app-runtime.ts');
		const { createAppFromServerGraph } = await import('./create-app.ts');
		const rootDir = path.resolve('/app');
		const graphDir = path.join(rootDir, '.eco/server-graph/1-dev');
		const graph = { url: path.toFileUrl(graphDir).href, cwd: '../../..', sourceConfig: '../../../eco.config.ts' };
		const prepared = await finalizeEcoPagesConfig({ rootDir });
		const candidate = await finalizeEcoPagesConfig({ rootDir });
		requireAppRuntime(prepared).devServerGraph = new DevServerGraph(prepared, {
			outdir: graphDir,
			serverEntryPath: path.join(rootDir, 'app.ts'),
			sourceConfig: path.join(rootDir, 'eco.config.ts'),
		});
		registerPreparedServerGraphApp(graphDir, prepared);
		const previousArgv = process.argv;
		vi.stubEnv('NODE_ENV', 'test');
		process.argv = ['node', 'app.mjs', '--dev'];

		try {
			const rejection = /createApp\(\{ appConfig \}\) under ecopages dev must not pass a config of its own/u;
			await expect(createAppFromServerGraph(graph, { appConfig: candidate })).rejects.toThrow(rejection);
			await expect(createAppFromServerGraph(graph, { appConfig: candidate })).rejects.toThrow(rejection);

			await createAppFromServerGraph(graph);
			expect(createNodeApp).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ appConfig: prepared }));
			expect(peekPreparedServerGraphApp(graphDir)).toBeUndefined();
		} finally {
			process.argv = previousArgv;
			takePreparedServerGraphApp(graphDir);
		}
	});

	it('rejects dev creation from a bound graph entry when its config has no dev server graph', async () => {
		const { finalizeEcoPagesConfig } = await import('../config/assembly/finalize-config.ts');
		const { createAppFromServerGraph } = await import('./create-app.ts');
		const rootDir = path.resolve('/app');
		const appConfig = await finalizeEcoPagesConfig({ rootDir });
		const location = {
			url: path.toFileUrl(path.join(rootDir, '.eco/server-graph/unprepared')).href,
			cwd: '../../..',
		};
		const previousArgv = process.argv;
		vi.stubEnv('NODE_ENV', 'test');
		process.argv = ['node', 'app.mjs', '--dev'];
		try {
			await expect(createAppFromServerGraph(location, { appConfig })).rejects.toThrow('run ecopages dev');
		} finally {
			process.argv = previousArgv;
		}
	});

	it('keeps createApp({ userConfig }) for a programmatic host outside a server graph', async () => {
		const createNodeApp = vi.fn().mockReturnValue({ created: true });
		vi.doMock('../config/assembly/finalize-config.ts', () => ({
			finalizeEcoPagesConfig: vi.fn(async () => ({ finalized: true })),
		}));
		vi.doMock('./node/create-app.ts', () => ({ createNodeApp, EcopagesApp: class EcopagesApp {} }));
		vi.resetModules();

		const { createApp } = await import('./create-app.ts');
		await createApp({ userConfig: { rootDir: '/app' } });

		expect(createNodeApp).toHaveBeenCalledWith(expect.objectContaining({ appConfig: { finalized: true } }));
	});

	describe('in a process the ecopages CLI launched, running from source', () => {
		function mockSourceRun() {
			const loadEcoPagesConfig = vi.fn(async () => ({ loaded: true }));
			vi.doMock('../config/load-eco-config.ts', () => ({
				loadEcoPagesConfig,
				loadEcoPagesConfigFromServerBundle: vi.fn(),
			}));
			vi.doMock('./node/create-app.ts', () => ({ createNodeApp: vi.fn(() => ({})), EcopagesApp: class {} }));
			vi.resetModules();
			return loadEcoPagesConfig;
		}

		afterEach(() => {
			vi.unstubAllEnvs();
			vi.doUnmock('../config/load-eco-config.ts');
		});

		it('fails for createApp({ userConfig }), with the message the build gives', async () => {
			mockSourceRun();
			vi.stubEnv('ECOPAGES_CLI', 'true');
			const { createApp } = await import('./create-app.ts');

			await expect(createApp({ userConfig: { rootDir: '/app' } })).rejects.toThrow(
				/createApp\(\{ userConfig \}\) is not supported under the ecopages CLI.*eco\.config\.ts/su,
			);
		});

		it('fails for a createApp({ configFile }) that names another file than the CLI chose', async () => {
			const dir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-cli-config-')));
			writeFileSync(path.join(dir, 'eco.config.ts'), 'export default {};\n');
			writeFileSync(path.join(dir, 'site.config.ts'), 'export default {};\n');
			const cwd = path.cwd();
			process.chdir(dir);
			try {
				mockSourceRun();
				vi.stubEnv('ECOPAGES_CLI', 'true');
				const { createApp } = await import('./create-app.ts');

				await expect(createApp({ configFile: 'site.config.ts' })).rejects.toThrow(
					/site\.config\.ts.*eco\.config\.ts.*--config/su,
				);
			} finally {
				process.chdir(cwd);
				rmSync(dir, { recursive: true, force: true });
			}
		});

		it('accepts a createApp({ configFile }) that names the file the CLI chose', async () => {
			const dir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-cli-config-')));
			writeFileSync(path.join(dir, 'site.config.ts'), 'export default {};\n');
			const cwd = path.cwd();
			process.chdir(dir);
			try {
				const loadEcoPagesConfig = mockSourceRun();
				vi.stubEnv('ECOPAGES_CLI', 'true');
				vi.stubEnv('ECOPAGES_CONFIG_FILE', path.join(dir, 'site.config.ts'));
				const { createApp } = await import('./create-app.ts');

				await createApp({ configFile: 'site.config.ts' });

				expect(loadEcoPagesConfig).toHaveBeenCalledWith({ configFile: 'site.config.ts' });
			} finally {
				process.chdir(cwd);
				rmSync(dir, { recursive: true, force: true });
			}
		});
	});
});
