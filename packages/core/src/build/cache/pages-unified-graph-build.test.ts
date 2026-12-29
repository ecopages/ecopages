import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
	mkdirSync,
	symlinkSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, it, onTestFinished, vi } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import { copyFixtureApp } from '../../../__fixtures__/app/copy-fixture-app.ts';
import { createFixtureAppConfig } from '../../../__fixtures__/app/test-app-config.ts';
import { requireAppRuntime, requireBuildRuntime } from '../../utils/app-runtime.ts';
import { MissingProductionServerModuleError, productionModuleKey } from '../server/server-modules-manifest.ts';
import { SourceKeys } from '../../utils/source-key.ts';
import {
	buildServerGraphEntries,
	emitMissingServerModules,
	emitProductionServerModules,
	scanServerEntryViews,
	shouldBuildPagesUnifiedGraph,
} from './pages-unified-graph-build.ts';

describe('production server-module graph', () => {
	let appDir: string;

	beforeEach(() => {
		appDir = copyFixtureApp();
	});

	afterEach(() => {
		vi.unstubAllEnvs();
		if (appDir) rmSync(appDir, { recursive: true, force: true });
	});

	it('emits server modules in every production build, whatever the removed ECOPAGES_UNIFIED_PAGES_GRAPH says', () => {
		vi.stubEnv('NODE_ENV', 'production');
		for (const value of [undefined, '0', 'false', '1']) {
			vi.stubEnv('ECOPAGES_UNIFIED_PAGES_GRAPH', value);
			assert.equal(shouldBuildPagesUnifiedGraph(), true, `ECOPAGES_UNIFIED_PAGES_GRAPH=${value}`);
		}

		vi.stubEnv('NODE_ENV', 'development');
		assert.equal(shouldBuildPagesUnifiedGraph(), false);
	});

	it('emits a map that a later app runtime can import', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const appConfig = await createFixtureAppConfig({ rootDir: appDir, globalScriptResolution: 'browser-build' });
		const entryPath = path.join(appDir, 'src/pages/index.ts');
		const manifest = await emitProductionServerModules({
			appConfig,
			router: { templateRoutes: [{ filePath: entryPath }] },
		});

		assert.ok(manifest.modules['src/pages/index.ts']);
		assert.ok(await requireAppRuntime(appConfig).moduleLoader.importModule(entryPath));

		const laterRuntime = await createFixtureAppConfig({ rootDir: appDir });
		assert.ok(await requireAppRuntime(laterRuntime).moduleLoader.importModule(entryPath));
	});

	it('keys a server module of a linked package by its package, which a root at another depth matches', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const workspace = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-graph-package-'))));
		onTestFinished(() => rmSync(workspace, { recursive: true, force: true }));
		const packageDir = path.join(workspace, 'packages', 'ui');
		mkdirSync(path.join(packageDir, 'src'), { recursive: true });
		writeFileSync(path.join(packageDir, 'package.json'), JSON.stringify({ name: '@acme/ui', version: '1.0.0' }));
		const entryPath = path.join(packageDir, 'src', 'endpoint.ts');
		writeFileSync(entryPath, 'export const answer = 42;\n');
		const appConfig = await createFixtureAppConfig({ rootDir: appDir, globalScriptResolution: 'browser-build' });

		const manifest = await emitProductionServerModules({
			appConfig,
			router: { templateRoutes: [{ filePath: entryPath }] },
		});

		assert.ok(manifest.modules['package:@acme/ui@1.0.0/src/endpoint.ts']);
		assert.equal(
			(await requireAppRuntime(appConfig).moduleLoader.importModule<{ answer: number }>(entryPath)).answer,
			42,
		);
		assert.equal(
			productionModuleKey(new SourceKeys(path.join(workspace, 'deploy', 'a', 'b', 'site')), entryPath),
			'package:@acme/ui@1.0.0/src/endpoint.ts',
		);
	});

	it('fails a build that compiles plain modules of two copies of one package version', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const workspace = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-graph-copies-'))));
		onTestFinished(() => rmSync(workspace, { recursive: true, force: true }));
		const copy = (folder: string) => {
			const packageDir = path.join(workspace, folder);
			mkdirSync(packageDir, { recursive: true });
			writeFileSync(path.join(packageDir, 'package.json'), JSON.stringify({ name: 'helpers', version: '1.0.0' }));
			writeFileSync(path.join(packageDir, 'format.ts'), `export const format = () => '${folder}';\n`);
			return path.join(packageDir, 'format.ts');
		};
		const first = copy('a');
		const second = copy('b');
		const entryPath = path.join(appDir, 'src/pages/copies.ts');
		writeFileSync(
			entryPath,
			`import { format as a } from ${JSON.stringify(first)};\nimport { format as b } from ${JSON.stringify(second)};\nexport const both = [a(), b()];\n`,
		);
		const appConfig = await createFixtureAppConfig({ rootDir: appDir, globalScriptResolution: 'browser-build' });

		await assert.rejects(
			emitProductionServerModules({ appConfig, router: { templateRoutes: [{ filePath: entryPath }] } }),
			/Two installed copies of "helpers@1\.0\.0"/,
		);
	});

	it('keys a module of a pnpm store copy inside the root by its package, and imports it once the store is gone', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const sharedModules = realpathSync(path.join(appDir, 'node_modules'));
		rmSync(path.join(appDir, 'node_modules'));
		mkdirSync(path.join(appDir, 'node_modules'));
		for (const name of readdirSync(sharedModules).filter((entry) => entry !== '.pnpm')) {
			symlinkSync(path.join(sharedModules, name), path.join(appDir, 'node_modules', name), 'junction');
		}
		const storeDir = path.join(appDir, 'node_modules', '.pnpm', 'kit@1.0.0', 'node_modules', 'kit');
		mkdirSync(storeDir, { recursive: true });
		writeFileSync(path.join(storeDir, 'package.json'), JSON.stringify({ name: 'kit', version: '1.0.0' }));
		writeFileSync(path.join(storeDir, 'view.ts'), 'export const answer = 7;\n');
		symlinkSync(storeDir, path.join(appDir, 'node_modules', 'kit'), 'junction');
		const manifest = await emitProductionServerModules({
			appConfig: await createFixtureAppConfig({ rootDir: appDir, globalScriptResolution: 'browser-build' }),
			router: { templateRoutes: [{ filePath: path.join(appDir, 'node_modules', 'kit', 'view.ts') }] },
		});
		rmSync(path.join(appDir, 'node_modules', '.pnpm'), { recursive: true, force: true });

		const started = await createFixtureAppConfig({ rootDir: appDir, globalScriptResolution: 'browser-build' });

		assert.deepEqual(
			Object.keys(manifest.modules).filter((key) => key.includes('kit')),
			['package:kit@1.0.0/view.ts'],
		);
		assert.equal(
			(
				await requireAppRuntime(started).moduleLoader.importSourceModule<{ answer: number }>(
					'package:kit@1.0.0/view.ts',
				)
			).answer,
			7,
		);
	});

	it('imports a module of a linked package by its key in a start where the package is gone', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const workspace = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-graph-package-'))));
		onTestFinished(() => rmSync(workspace, { recursive: true, force: true }));
		const packageDir = path.join(workspace, 'packages', 'ui');
		mkdirSync(path.join(packageDir, 'src'), { recursive: true });
		writeFileSync(path.join(packageDir, 'package.json'), JSON.stringify({ name: '@acme/ui', version: '1.0.0' }));
		const entryPath = path.join(packageDir, 'src', 'view.ts');
		writeFileSync(entryPath, 'export const answer = 42;\n');
		await emitProductionServerModules({
			appConfig: await createFixtureAppConfig({ rootDir: appDir, globalScriptResolution: 'browser-build' }),
			router: { templateRoutes: [{ filePath: entryPath }] },
		});
		rmSync(packageDir, { recursive: true, force: true });

		const started = await createFixtureAppConfig({ rootDir: appDir, globalScriptResolution: 'browser-build' });
		const sourceKey = 'package:@acme/ui@1.0.0/src/view.ts';

		assert.equal(
			(await requireAppRuntime(started).moduleLoader.importSourceModule<{ answer: number }>(sourceKey)).answer,
			42,
		);
		assert.equal(requireAppRuntime(started).sourceKeys.locate(sourceKey), undefined);
	});

	it('does not import an emitted entry whose output has been removed', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const appConfig = await createFixtureAppConfig({ rootDir: appDir, globalScriptResolution: 'browser-build' });
		const entryPath = path.join(appDir, 'src/pages/index.ts');
		const manifest = await emitProductionServerModules({
			appConfig,
			router: { templateRoutes: [{ filePath: entryPath }] },
		});
		const emitted = manifest.modules['src/pages/index.ts'];
		assert.ok(emitted);

		fileSystem.remove(path.join(manifest.outdir, emitted));
		await assert.rejects(
			requireAppRuntime(appConfig).moduleLoader.importModule(entryPath),
			MissingProductionServerModuleError,
		);
	});

	it('emits each ssr script a declaration lists as an entry of the same build', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const appConfig = await createFixtureAppConfig({ rootDir: appDir, globalScriptResolution: 'browser-build' });
		const pagePath = path.join(appDir, 'src/pages/with-script.ts');
		writeFileSync(path.join(appDir, 'src/pages/counter.script.ts'), `export const counter = 1;\n`);
		writeFileSync(
			pagePath,
			`export default { config: { dependencies: { scripts: [{ src: './counter.script.ts', ssr: true }] } } };\n`,
		);

		const manifest = await emitProductionServerModules({
			appConfig,
			router: { templateRoutes: [{ filePath: pagePath }] },
		});

		assert.ok(manifest.modules['src/pages/counter.script.ts']);
		assert.ok(fileSystem.exists(path.join(manifest.outdir, manifest.modules['src/pages/counter.script.ts'])));
	});

	/**
	 * Builds the server graph of an app whose handler imports `src/views/card.ts`, a view of the fixture's `.ts`
	 * Integration, and counts the graph builds. With `shared`, the handler and a Page reach it through a barrel.
	 */
	async function buildCardGraph(shared: boolean, staleWarning?: string) {
		vi.stubEnv('NODE_ENV', 'production');
		const appConfig = await createFixtureAppConfig({ rootDir: appDir, globalScriptResolution: 'browser-build' });
		if (staleWarning)
			requireAppRuntime(appConfig).serverGraphPackagesOutsideRoot.set('dist/server/app.mjs', staleWarning);
		mkdirSync(path.join(appDir, 'src/views'), { recursive: true });
		mkdirSync(path.join(appDir, 'src/components'), { recursive: true });
		writeFileSync(
			path.join(appDir, 'src/views/card.ts'),
			'const eco = { page: (options) => options };\nexport default eco.page({ render: () => "card" });\n',
		);
		writeFileSync(
			path.join(appDir, 'src/components/barrel.ts'),
			"export { default as Card } from '../views/card.ts';\n",
		);
		writeFileSync(
			path.join(appDir, 'src/handler.ts'),
			shared
				? "import { Card } from './components/barrel.ts';\nexport const card = Card;\n"
				: "import Card from './views/card.ts';\nexport const card = Card;\n",
		);
		writeFileSync(path.join(appDir, 'graph-app.ts'), "export { card } from './src/handler.ts';\n");
		const pagePath = path.join(appDir, 'src/pages/card-page.ts');
		writeFileSync(
			pagePath,
			shared
				? "import { Card } from '../components/barrel.ts';\nexport default Card;\n"
				: 'export default function CardPage() { return "page"; }\n',
		);
		const queue = requireBuildRuntime(appConfig).buildQueue;
		const build = vi.spyOn(queue, 'build');

		const manifest = await emitProductionServerModules({
			appConfig,
			router: { templateRoutes: [{ filePath: pagePath }] },
			serverEntry: { entryPath: path.join(appDir, 'graph-app.ts') },
		});

		const graphBuilds = build.mock.calls.filter(([options]) => options.serverGraph !== undefined).length;
		const barrel = readdirSync(manifest.outdir).find((name) => name.startsWith('src-components-barrel-'));
		return {
			graphBuilds,
			manifest,
			barrel,
			outsideRoot: requireAppRuntime(appConfig).serverGraphPackagesOutsideRoot,
		};
	}

	it('copies the file a view names that the build adds to the graph after app.ts ran', async () => {
		const appConfig = await createFixtureAppConfig({ rootDir: appDir, globalScriptResolution: 'browser-build' });
		vi.stubEnv('NODE_ENV', 'production');
		const serverEntryPath = path.join(appDir, 'graph-app.ts');
		writeFileSync(serverEntryPath, 'export const app = 1;\n');
		const view = path.join(appDir, 'src/added-view.ts');
		writeFileSync(view, "export const note = new URL('./added-note.txt', import.meta.url);\n");
		writeFileSync(path.join(appDir, 'src/added-note.txt'), 'the note');
		const manifest = await emitProductionServerModules({
			appConfig,
			router: { templateRoutes: [] },
			serverEntry: { entryPath: serverEntryPath },
		});

		await emitMissingServerModules(appConfig, [view], serverEntryPath);

		const emitted = path.join(manifest.outdir, manifest.modules['src/added-view.ts']!);
		const { note } = (await import(path.toFileUrl(emitted).href)) as { note: URL };
		assert.equal(readFileSync(note, 'utf8'), 'the note');
	});

	it('reads the names of a CommonJS module that app.ts or an earlier added view brought into the graph', async () => {
		const appConfig = await createFixtureAppConfig({ rootDir: appDir, globalScriptResolution: 'browser-build' });
		vi.stubEnv('NODE_ENV', 'production');
		const write = (name: string, code: string) => {
			writeFileSync(path.join(appDir, 'src', name), code);
			return path.join(appDir, 'src', name);
		};
		write('held.cjs', "exports.held = 'by app.ts';\n");
		write('added.cjs', "exports.added = 'by a view';\n");
		const serverEntryPath = write('graph-app.ts', "export { held } from './held.cjs';\n");
		const first = write(
			'first-view.ts',
			"export { held } from './held.cjs';\nexport { added } from './added.cjs';\n",
		);
		const second = write('second-view.ts', "export { added } from './added.cjs';\n");
		const manifest = await emitProductionServerModules({
			appConfig,
			router: { templateRoutes: [] },
			serverEntry: { entryPath: serverEntryPath },
		});
		const read = async (view: string) => {
			await emitMissingServerModules(appConfig, [view], serverEntryPath);
			const emitted = path.join(manifest.outdir, manifest.modules[path.relative(appDir, view)]!);
			return { ...((await import(path.toFileUrl(emitted).href)) as Record<string, string>) };
		};

		assert.deepEqual(await read(first), { held: 'by app.ts', added: 'by a view' });
		assert.deepEqual(await read(second), { added: 'by a view' });
	});

	/** Runs in Node: Vitest evaluates an import itself and leaves a require to Node, which gives two instances. */
	it('reads the names and the default of a CommonJS module it reuses, on the one instance', async () => {
		const appConfig = await createFixtureAppConfig({ rootDir: appDir });
		const write = (name: string, code: string) => {
			writeFileSync(path.join(appDir, 'src', name), code);
			return path.join(appDir, 'src', name);
		};
		writeFileSync(path.join(appDir, 'src/package.json'), JSON.stringify({ type: 'commonjs' }));
		write('counter.js', 'exports.state = { reads: 0 };\nexports.read = () => ++exports.state.reads;\n');
		write('typed.cts', "exports.typed = 'typed' as string;\n");
		write('setup.mjs', 'await Promise.resolve();\n');
		const outdir = path.join(appDir, 'graph');
		type Emitted = Pick<Awaited<ReturnType<typeof buildServerGraphEntries>>, 'chunks' | 'commonJsFiles'>;
		const build = async (entry: string, { chunks: reuseModules, commonJsFiles }: Emitted) => {
			const output = await buildServerGraphEntries(appConfig, {
				entryPaths: [entry],
				outdir,
				serverEntryPath: path.join(appDir, 'app.ts'),
				reuseModules,
				commonJsFiles,
			});
			const file = output.chunks.get(path.fromNative(realpathSync(entry)))!;
			return { ...output, url: path.toFileUrl(path.join(outdir, file)).href };
		};
		const source =
			"import './setup.mjs';\nimport counter, { read, state } from './counter.js';\nimport { typed } from './typed.cts';\nexport { counter, read, state, typed };\n";
		const first = await build(write('first-reader.ts', source), {
			chunks: new Map(),
			commonJsFiles: new Set(),
		});
		const second = await build(write('second-reader.ts', source), first);

		const check = `const first = await import(${JSON.stringify(first.url)});
			const second = await import(${JSON.stringify(second.url)});
			console.log(JSON.stringify([first.read(), second.read(), second.state === first.state, second.counter.state === first.state, second.typed]));`;
		const output = execFileSync(process.execPath, ['--input-type=module', '--eval', check], { encoding: 'utf8' });
		assert.deepEqual(JSON.parse(output), [1, 2, true, true, 'typed']);
	});

	it('records what a failed build of a new entry read, so a fix in any of the files is noticed', async () => {
		const appConfig = await createFixtureAppConfig({ rootDir: appDir });
		const write = (name: string, code: string) => {
			const file = path.join(appDir, 'src', name);
			writeFileSync(file, code);
			return path.fromNative(realpathSync(file));
		};
		const page = write('broken-page.ts', "export * from './reads.ts';\n");
		const reads = write('reads.ts', "export * from './broken.ts';\n");
		const broken = write('broken.ts', 'export const = 1;\n');
		const { buildInputIndex } = requireBuildRuntime(appConfig);
		assert.equal(buildInputIndex.hasWatchPath(broken), false);
		const readSince = new Map<string, number | undefined>();
		buildInputIndex.subscribeToWatchPaths((file, since) => readSince.set(file, since));

		const failing = buildServerGraphEntries(appConfig, {
			entryPaths: [page],
			outdir: path.join(appDir, 'graph'),
			serverEntryPath: path.join(appDir, 'app.ts'),
			reuseModules: new Map(),
			commonJsFiles: new Set(),
		});
		const begunAt = Date.now();
		await assert.rejects(failing, /broken\.ts/u);

		for (const file of [page, reads, broken]) {
			assert.equal(buildInputIndex.hasWatchPath(file), true, file);
			assert.ok(readSince.get(file)! <= begunAt, file);
		}
	});

	it('drops the outside-root warning an earlier graph build recorded, so a build logs only its own', async () => {
		const { outsideRoot } = await buildCardGraph(false, 'an earlier build imported a package from outside the app');

		assert.deepEqual([...outsideRoot.values()], []);
	});

	it('runs exactly one graph build when no route reaches a module of the server entry graph', async () => {
		const { graphBuilds, manifest } = await buildCardGraph(false);

		assert.equal(graphBuilds, 1);
		assert.deepEqual(manifest.views, ['src/views/card.ts']);
	});

	it('runs exactly two graph builds when a route reaches one, and publishes only the second', async () => {
		const { graphBuilds, manifest, barrel } = await buildCardGraph(true);

		assert.equal(graphBuilds, 2);
		assert.ok(barrel);
		const barrelSource = fileSystem.readFileSync(path.join(manifest.outdir, barrel)).toString();
		assert.match(barrelSource, /from "\.\/src-views-card-[^"]+\.mjs"/u);
		assert.doesNotMatch(
			readdirSync(manifest.outdir)
				.filter((name) => name.endsWith('.mjs'))
				.map((name) => fileSystem.readFileSync(path.join(manifest.outdir, name)).toString())
				.join('\n'),
			/createViewReference\("src\/views\/card\.ts"/u,
		);
		assert.deepEqual(manifest.views, ['src/views/card.ts']);
	});

	it('A view imported only by an Endpoint file is planned and built for production', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const appConfig = await createFixtureAppConfig({ rootDir: appDir, globalScriptResolution: 'browser-build' });
		mkdirSync(path.join(appDir, 'src/views'), { recursive: true });
		mkdirSync(path.join(appDir, 'src/pages/api'), { recursive: true });
		writeFileSync(
			path.join(appDir, 'src/views/preview.ts'),
			'const eco = { page: (options) => options };\nexport default eco.page({ render: () => "preview" });\n',
		);
		const endpointPath = path.join(appDir, 'src/pages/api/preview.api.ts');
		writeFileSync(endpointPath, "import Preview from '../../views/preview.ts';\nexport const GET = Preview;\n");
		writeFileSync(path.join(appDir, 'graph-app.ts'), 'export const app = 1;\n');
		const queue = requireBuildRuntime(appConfig).buildQueue;
		const build = vi.spyOn(queue, 'build');

		const manifest = await emitProductionServerModules({
			appConfig,
			router: { templateRoutes: [{ filePath: endpointPath }] },
			serverEntry: { entryPath: path.join(appDir, 'graph-app.ts') },
		});

		const graphBuilds = build.mock.calls.filter(([options]) => options.serverGraph !== undefined).length;
		assert.equal(graphBuilds, 1);
		assert.deepEqual(manifest.views, ['src/views/preview.ts']);
		const written = JSON.parse(readFileSync(path.join(manifest.outdir, 'server-modules.json'), 'utf8')) as {
			views?: string[];
		};
		assert.deepEqual(written.views, ['src/views/preview.ts']);
		assert.ok(manifest.modules['src/views/preview.ts']);
	});

	it('marks a helper shared when both an Endpoint and a Page reach a view through it', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const appConfig = await createFixtureAppConfig({ rootDir: appDir, globalScriptResolution: 'browser-build' });
		mkdirSync(path.join(appDir, 'src/views'), { recursive: true });
		mkdirSync(path.join(appDir, 'src/components'), { recursive: true });
		mkdirSync(path.join(appDir, 'src/pages/api'), { recursive: true });
		writeFileSync(
			path.join(appDir, 'src/views/preview.ts'),
			'const eco = { page: (options) => options };\nexport default eco.page({ render: () => "preview" });\n',
		);
		writeFileSync(
			path.join(appDir, 'src/components/barrel.ts'),
			"export { default as Preview } from '../views/preview.ts';\n",
		);
		const endpointPath = path.join(appDir, 'src/pages/api/preview.api.ts');
		writeFileSync(
			endpointPath,
			"import { Preview } from '../../components/barrel.ts';\nexport const GET = Preview;\n",
		);
		const pagePath = path.join(appDir, 'src/pages/shared-page.ts');
		writeFileSync(pagePath, "import { Preview } from '../components/barrel.ts';\nexport default Preview;\n");
		writeFileSync(path.join(appDir, 'graph-app.ts'), 'export const app = 1;\n');
		const queue = requireBuildRuntime(appConfig).buildQueue;
		const build = vi.spyOn(queue, 'build');

		const manifest = await emitProductionServerModules({
			appConfig,
			router: { templateRoutes: [{ filePath: endpointPath }, { filePath: pagePath }] },
			serverEntry: { entryPath: path.join(appDir, 'graph-app.ts') },
		});

		const graphBuilds = build.mock.calls.filter(([options]) => options.serverGraph !== undefined).length;
		assert.equal(graphBuilds, 2);
		assert.deepEqual(manifest.views, ['src/views/preview.ts']);
	});

	it('turns an HTML view imported only by an Endpoint file into a View Reference and compiles it', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const appConfig = await createFixtureAppConfig({ rootDir: appDir, globalScriptResolution: 'browser-build' });
		mkdirSync(path.join(appDir, 'src/pages/api'), { recursive: true });
		writeFileSync(path.join(appDir, 'src/pages/_snippet.html'), '<p>snippet</p>\n');
		const endpointPath = path.join(appDir, 'src/pages/api/snippet.api.ts');
		writeFileSync(endpointPath, "import Snippet from '../_snippet.html';\nexport const GET = Snippet;\n");
		writeFileSync(path.join(appDir, 'graph-app.ts'), 'export const app = 1;\n');

		const manifest = await emitProductionServerModules({
			appConfig,
			router: { templateRoutes: [{ filePath: endpointPath }] },
			serverEntry: { entryPath: path.join(appDir, 'graph-app.ts') },
		});

		assert.deepEqual(manifest.views, ['src/pages/_snippet.html']);
		assert.ok(manifest.modules['src/pages/_snippet.html']);
	});

	it('turns an HTML view imported by an Endpoint into a View Reference in dev server graph entry builds too', async () => {
		const appConfig = await createFixtureAppConfig({ rootDir: appDir });
		mkdirSync(path.join(appDir, 'src/pages/api'), { recursive: true });
		writeFileSync(path.join(appDir, 'src/pages/_snippet.html'), '<p>snippet</p>\n');
		const endpointPath = path.join(appDir, 'src/pages/api/snippet.api.ts');
		writeFileSync(endpointPath, "import Snippet from '../_snippet.html';\nexport const GET = Snippet;\n");
		const outdir = path.join(appDir, 'graph');

		const built = await buildServerGraphEntries(appConfig, {
			entryPaths: [endpointPath],
			outdir,
			serverEntryPath: path.join(appDir, 'app.ts'),
			reuseModules: new Map(),
			commonJsFiles: new Set(),
		});

		const emitted = built.modules['src/pages/api/snippet.api.ts'];
		assert.ok(emitted);
		const source = fileSystem.readFileSync(path.join(outdir, emitted)).toString();
		const refFile = source.match(/from "\.\/([^"]+view-ref[^"]+\.mjs)"/u)?.[1];
		assert.ok(refFile);
		const refSource = fileSystem.readFileSync(path.join(outdir, refFile)).toString();
		assert.match(refSource, /createViewReference\("src\/pages\/_snippet\.html", "html-pages"\)/u);
	});

	it('records exported Components reachable from app.ts or Endpoints', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const appConfig = await createFixtureAppConfig({ rootDir: appDir, globalScriptResolution: 'browser-build' });
		mkdirSync(path.join(appDir, 'src/components'), { recursive: true });
		mkdirSync(path.join(appDir, 'src/pages/api'), { recursive: true });
		writeFileSync(
			path.join(appDir, 'src/components/app-island.ts'),
			'const eco = { component: (options) => options };\nexport const AppIsland = eco.component({ island: true, render: () => "app-island" });\n',
		);
		writeFileSync(
			path.join(appDir, 'src/components/endpoint-island.ts'),
			'const eco = { component: (options) => options };\nexport const EndpointIsland = eco.component({ island: { "on:visible": true }, render: () => "endpoint-island" });\n',
		);
		writeFileSync(
			path.join(appDir, 'src/components/plain-card.ts'),
			'const eco = { component: (options) => options };\nimport { EndpointIsland } from "./endpoint-island.ts";\nexport const PlainCard = eco.component({ render: () => EndpointIsland });\n',
		);
		const endpointPath = path.join(appDir, 'src/pages/api/widget.api.ts');
		writeFileSync(
			endpointPath,
			"import { PlainCard } from '../../components/plain-card.ts';\nexport const GET = PlainCard;\n",
		);
		writeFileSync(
			path.join(appDir, 'graph-app.ts'),
			"import { AppIsland } from './src/components/app-island.ts';\nexport const app = AppIsland;\n",
		);

		const manifest = await emitProductionServerModules({
			appConfig,
			router: { templateRoutes: [{ filePath: endpointPath }] },
			serverEntry: { entryPath: path.join(appDir, 'graph-app.ts') },
		});

		assert.deepEqual(manifest.partials, {
			'src/components/app-island.ts': ['AppIsland'],
			'src/components/endpoint-island.ts': ['EndpointIsland'],
			'src/components/plain-card.ts': ['PlainCard'],
		});
		assert.ok(manifest.modules['src/components/app-island.ts']);
		assert.ok(manifest.modules['src/components/endpoint-island.ts']);
		const written = JSON.parse(readFileSync(path.join(manifest.outdir, 'server-modules.json'), 'utf8')) as {
			partials?: Record<string, string[]>;
		};
		assert.deepEqual(written.partials, {
			'src/components/app-island.ts': ['AppIsland'],
			'src/components/endpoint-island.ts': ['EndpointIsland'],
			'src/components/plain-card.ts': ['PlainCard'],
		});
	});

	it('lists the views the server entry graph imports, and none of its plain modules, without emitting', async () => {
		const appConfig = await createFixtureAppConfig({ rootDir: appDir });
		mkdirSync(path.join(appDir, 'src/views'), { recursive: true });
		writeFileSync(
			path.join(appDir, 'src/views/card.ts'),
			'const eco = { page: (options) => options };\nexport default eco.page({ render: () => "card" });\n',
		);
		writeFileSync(path.join(appDir, 'src/plain.ts'), 'export default function plain() { return "plain"; }\n');
		writeFileSync(
			path.join(appDir, 'graph-app.ts'),
			"import card from './src/views/card.ts';\nimport plain from './src/plain.ts';\nexport { card, plain };\n",
		);

		const views = await scanServerEntryViews(appConfig, path.join(appDir, 'graph-app.ts'));

		assert.deepEqual([...views], [path.fromNative(realpathSync(path.join(appDir, 'src/views/card.ts')))]);
		assert.equal(fileSystem.exists(appConfig.absolutePaths.distDir), false);
	});

	it('emits distinct modules for HTML Pages whose sanitized names would collide', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const appConfig = await createFixtureAppConfig({ rootDir: appDir, globalScriptResolution: 'browser-build' });
		const hyphenPage = path.join(appDir, 'src/pages/foo-bar.html');
		const nestedPage = path.join(appDir, 'src/pages/foo/bar.html');
		mkdirSync(path.dirname(nestedPage), { recursive: true });
		writeFileSync(hyphenPage, '<main>hyphen-page</main>');
		writeFileSync(nestedPage, '<main>nested-page</main>');

		const manifest = await emitProductionServerModules({
			appConfig,
			router: { templateRoutes: [{ filePath: hyphenPage }, { filePath: nestedPage }] },
		});

		const hyphenOutput = manifest.modules['src/pages/foo-bar.html'];
		const nestedOutput = manifest.modules['src/pages/foo/bar.html'];
		assert.ok(hyphenOutput);
		assert.ok(nestedOutput);
		assert.notEqual(hyphenOutput, nestedOutput);
		assert.notEqual(
			fileSystem.readFileSync(path.join(manifest.outdir, hyphenOutput)).toString(),
			fileSystem.readFileSync(path.join(manifest.outdir, nestedOutput)).toString(),
		);
	});

	it('names the Integration that compiles a Page but cannot record it', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const appConfig = await createFixtureAppConfig({ rootDir: appDir, globalScriptResolution: 'browser-build' });
		const page = path.join(appDir, 'src/pages/about.html');
		writeFileSync(page, '<main>about</main>');
		const owner = appConfig.integrations.find((integration) => integration.compilePageModule);
		assert.ok(owner);
		Object.defineProperty(owner, 'serializeCompiledPageModule', { value: undefined });

		await assert.rejects(
			emitProductionServerModules({ appConfig, router: { templateRoutes: [{ filePath: page }] } }),
			(error: Error) => error.message.includes(`The Integration "${owner.name}" compiles`),
		);
	});

	describe("a linked package's own stylesheet", () => {
		function linkPackage(): void {
			const workspace = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-graph-css-'))));
			onTestFinished(() => rmSync(workspace, { recursive: true, force: true }));
			writeFileSync(path.join(workspace, 'package.json'), JSON.stringify({ name: '@acme/ui', type: 'module' }));
			writeFileSync(
				path.join(workspace, 'index.ts'),
				"import './tokens.css';\nexport const formatPrice = (value: number) => `${value} EUR`;\n",
			);
			writeFileSync(path.join(workspace, 'tokens.css'), ':root { --price: red; }\n');
			const manifestPath = path.join(appDir, 'package.json');
			const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { dependencies: object };
			writeFileSync(
				manifestPath,
				JSON.stringify({ ...manifest, dependencies: { ...manifest.dependencies, '@acme/ui': 'workspace:*' } }),
			);
			const modules = path.join(appDir, 'node_modules');
			const shared = realpathSync(modules);
			rmSync(modules);
			mkdirSync(path.join(modules, '@acme'), { recursive: true });
			for (const name of readdirSync(shared)) symlinkSync(path.join(shared, name), path.join(modules, name));
			symlinkSync(workspace, path.join(appDir, 'node_modules/@acme/ui'), 'dir');
		}

		const write = (file: string, source: string): string => {
			const target = path.join(appDir, file);
			mkdirSync(path.dirname(target), { recursive: true });
			writeFileSync(target, source);
			return target;
		};

		/** The stylesheet imports the server graph leaves for the build to fail on unless a Page delivers them. */
		async function buildGraph(
			routes: Record<string, string>,
			entry: string,
			modules: Record<string, string> = {},
		): Promise<string[]> {
			vi.stubEnv('NODE_ENV', 'production');
			linkPackage();
			for (const [file, source] of Object.entries(modules)) write(file, source);
			const templateRoutes = Object.entries(routes).map(([file, source]) => ({ filePath: write(file, source) }));
			const entryPath = write('app.ts', entry);
			const appConfig = await createFixtureAppConfig({
				rootDir: appDir,
				globalScriptResolution: 'browser-build',
			});
			await emitProductionServerModules({
				appConfig,
				router: { templateRoutes },
				serverEntry: { entryPath },
			});
			return [...requireAppRuntime(appConfig).undeliverableStylesheets.values()]
				.filter(({ stylesheet }) => !stylesheet.reachesPage())
				.map(({ stylesheet }) => path.basename(stylesheet.importer));
		}

		const USE = "import { formatPrice } from '@acme/ui';\nexport const price = formatPrice(1);\n";

		it('is no error when only endpoint files and the server entry import the package', async () => {
			const undelivered = await buildGraph(
				{
					'src/pages/api/price.api.ts': "export { price } from '../../price.ts';\n",
					'src/pages/api/total.api.ts': USE,
				},
				USE,
				{ 'src/price.ts': USE },
			);

			assert.deepEqual(undelivered, []);
		});

		const LOAD = "export const load = () => import('@acme/ui');\n";

		it.each([
			['a Page', { 'src/pages/api/price.api.ts': USE, 'src/pages/shop.ts': LOAD }],
			[
				'a Page an endpoint imports',
				{ 'src/pages/shop.ts': LOAD, 'src/pages/api/price.api.ts': "export * from '../shop.ts';\n" },
			],
		])('is an error when %s also reaches the import', async (_name, routes) => {
			assert.deepEqual(await buildGraph(routes, USE), ['index.ts']);
		});
	});
});
