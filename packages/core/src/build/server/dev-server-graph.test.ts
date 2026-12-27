import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { finalizeEcoPagesConfig } from '../../config/assembly/finalize-config.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { requireAppRuntime, requireBuildRuntime } from '../../utils/app-runtime.ts';
import { buildServerGraph, buildServerGraphEntries } from '../cache/pages-unified-graph-build.ts';
import { importEmittedServerModule } from './emitted-server-module.ts';
import { DEV_SHARED_MODULES_FILE, DevServerGraph } from './dev-server-graph.ts';

vi.mock('../cache/pages-unified-graph-build.ts', () => ({
	buildServerGraph: vi.fn(),
	buildServerGraphEntries: vi.fn(),
}));

vi.mock('./emitted-server-module.ts', () => ({
	importEmittedServerModule: vi.fn(async () => ({})),
}));

type Module = 'app' | 'appLib' | 'a' | 'b' | 'notes' | 'layout' | 'widget' | 'onlyA' | 'client';

/**
 * The project: `app.ts` imports `src/lib/app-lib.ts`; the Pages `a`, `b` and `notes` import `src/lib/layout.ts`, which
 * imports `src/lib/widget.ts`; `a` also imports `src/lib/only-a.ts`, and `notes` the virtual module `\0app:notes` and
 * the external file a content plugin resolved; `src/client.ts` is read by no server module.
 *
 * A mocked build does what Rolldown does with `preserveModules` and module signatures: it emits every module its
 * entries reach that `reuseModules` does not hold, each as an entry chunk named after the build, and records each
 * emitted module's closure, which ends at a reused module's file as `./name-hash.mjs`.
 */
describe('DevServerGraph', () => {
	let root: string;
	let appConfig: EcoPagesAppConfig;
	let files: Record<Module, string>;
	let collection: string;
	let imports: Record<string, string[]>;
	let viewImporters: Set<string>;
	let referencedViews: Set<string>;
	let commonJsModules: Set<string>;
	let builds = 0;
	let emittedByBuild: string[][];

	const graphOf = (
		entryPaths: readonly string[],
		input: {
			reuse?: ReadonlyMap<string, string>;
			app?: boolean;
			sharedModules?: ReadonlyMap<string, string>;
			onReusedModule?: (file: string) => void;
		} = {},
	) => {
		const generation = builds++;
		const reuse = input.reuse ?? new Map<string, string>();
		const fileOf = (module: string) => `${path.basename(module)}-${generation}.mjs`;
		const closureOf = (module: string): string[] => {
			const closure = new Set([module]);
			for (const file of closure) {
				if (file.startsWith('./')) continue;
				for (const imported of imports[file] ?? []) {
					const reused = reuse.get(imported);
					if (reused === undefined) {
						closure.add(imported);
						continue;
					}
					input.onReusedModule?.(imported);
					closure.add(`./${reused}`);
				}
			}
			return [...closure];
		};
		const entries = [...(input.app ? [files.app] : []), ...entryPaths];
		const emitted = [...new Set(entries.flatMap(closureOf))].filter(
			(module) => !module.startsWith('\0') && !module.startsWith('./') && module !== collection,
		);
		emittedByBuild.push(emitted);
		const held = new Set(emitted.flatMap(closureOf));
		return {
			buildResult: {
				success: true,
				outputs: [],
				dependencyGraph: {
					entrypoints: Object.fromEntries(emitted.map((module) => [module, closureOf(module)])),
					pluginModules: Object.fromEntries(
						[
							['\0app:notes', 'app-notes'],
							[collection, 'app-content'],
						].filter(([id]) => held.has(id as string)),
					),
				},
			},
			modules: Object.fromEntries(
				entryPaths.map((entry) => [requireAppRuntime(appConfig).sourceKeys.key(entry), fileOf(entry)]),
			),
			chunks: new Map(emitted.map((module) => [module, fileOf(module)])),
			commonJsFiles: new Set(emitted.filter((module) => commonJsModules.has(module)).map(fileOf)),
			sharedModules: new Map(input.sharedModules ?? []),
			viewImporters,
			views: referencedViews,
		} as never;
	};

	beforeEach(async () => {
		root = realpathSync(mkdtempSync(path.join(tmpdir(), 'dev-server-graph-')));
		mkdirSync(path.join(root, 'src/pages'), { recursive: true });
		mkdirSync(path.join(root, 'src/lib'), { recursive: true });
		files = {
			app: path.join(root, 'app.ts'),
			appLib: path.join(root, 'src/lib/app-lib.ts'),
			a: path.join(root, 'src/pages/a.tsx'),
			b: path.join(root, 'src/pages/b.tsx'),
			notes: path.join(root, 'src/pages/notes.tsx'),
			layout: path.join(root, 'src/lib/layout.ts'),
			widget: path.join(root, 'src/lib/widget.ts'),
			onlyA: path.join(root, 'src/lib/only-a.ts'),
			client: path.join(root, 'src/client.ts'),
		};
		collection = path.join(root, '.eco/collections/posts-1.mjs');
		imports = {
			[files.app]: [files.appLib],
			[files.a]: [files.layout, files.onlyA],
			[files.b]: [files.layout],
			[files.notes]: [files.layout, '\0app:notes', collection],
			[files.layout]: [files.widget],
		};
		viewImporters = new Set();
		referencedViews = new Set();
		for (const file of Object.values(files)) writeFileSync(file, '');
		appConfig = await finalizeEcoPagesConfig({ rootDir: root });
		commonJsModules = new Set();
		builds = 0;
		emittedByBuild = [];
		vi.mocked(buildServerGraph).mockReset();
		vi.mocked(buildServerGraph).mockImplementation(async (_config, { entryPaths, sharedModules }) =>
			graphOf(entryPaths, { app: true, sharedModules }),
		);
		vi.mocked(buildServerGraphEntries).mockReset();
		vi.mocked(buildServerGraphEntries).mockImplementation(
			async (_config, { entryPaths, reuseModules, onReusedModule }) =>
				graphOf(entryPaths, { reuse: reuseModules, onReusedModule }),
		);
		vi.mocked(importEmittedServerModule).mockClear();
	});

	afterEach(() => {
		rmSync(root, { recursive: true, force: true });
	});

	function createGraph(options: { restartOnChange?: boolean } = {}): DevServerGraph {
		return new DevServerGraph(appConfig, {
			outdir: path.join(root, '.eco/server-graph/1'),
			serverEntryPath: files.app,
			sourceConfig: path.join(root, 'eco.config.ts'),
			...options,
		});
	}

	async function startGraph(...routes: string[]): Promise<DevServerGraph> {
		const graph = createGraph();
		await graph.start();
		for (const route of routes) await graph.importModule(route);
		vi.mocked(buildServerGraph).mockClear();
		vi.mocked(buildServerGraphEntries).mockClear();
		emittedByBuild = [];
		return graph;
	}

	const rebuilds = () => vi.mocked(buildServerGraphEntries).mock.calls.map(([, input]) => input);
	const importedFile = () => vi.mocked(importEmittedServerModule).mock.lastCall?.[2];
	const fileOf = async (graph: DevServerGraph, module: string) => {
		await graph.importModule(module);
		return importedFile();
	};

	it('tells the watcher when the build that first read a source of a route began', async () => {
		const graph = await startGraph();
		const readSince = new Map<string, number | undefined>();
		requireBuildRuntime(appConfig).buildInputIndex.subscribeToWatchPaths((file, since) =>
			readSince.set(file, since),
		);
		let buildBegan = 0;
		vi.mocked(buildServerGraphEntries).mockImplementationOnce(async (_config, { entryPaths, reuseModules }) => {
			buildBegan = Date.now();
			await new Promise((resolve) => setTimeout(resolve, 5));
			return graphOf(entryPaths, { reuse: reuseModules });
		});

		await graph.importModule(files.a);

		expect(readSince.get(files.onlyA)).toBeGreaterThan(0);
		expect(readSince.get(files.onlyA)).toBeLessThanOrEqual(buildBegan);
	});

	it('rebuilds a Layout once, with the Page asked for, and each other Page on its own first request', async () => {
		const graph = await startGraph(files.a, files.b);

		graph.markDirty([files.layout]);
		const aFile = await fileOf(graph, files.a);
		expect(rebuilds().map((input) => input.entryPaths)).toEqual([[files.a]]);
		expect(emittedByBuild[0]).toEqual([files.a, files.layout]);

		const bFile = await fileOf(graph, files.b);
		expect(rebuilds().map((input) => input.entryPaths)).toEqual([[files.a], [files.b]]);
		expect(emittedByBuild[1]).toEqual([files.b]);
		expect(rebuilds()[1]?.reuseModules.get(files.layout)).toMatch(/^layout\.ts-\d+\.mjs$/u);
		expect(aFile).toMatch(/a\.tsx-\d+\.mjs$/u);
		expect(bFile).toMatch(/b\.tsx-\d+\.mjs$/u);

		await graph.importModule(files.a);
		await graph.importModule(files.b);
		expect(rebuilds()).toHaveLength(2);
	});

	it('builds an edited Layout once for concurrent requests of the Pages that read it, and each Page once', async () => {
		const graph = await startGraph(files.a, files.b);

		graph.markDirty([files.layout]);
		await Promise.all([graph.importModule(files.a), graph.importModule(files.b), graph.importModule(files.a)]);

		expect(rebuilds().map((input) => input.entryPaths)).toEqual([[files.a], [files.b]]);
		expect(emittedByBuild).toEqual([[files.a, files.layout], [files.b]]);
	});

	it('does not rebuild a module outside the edit, and keeps its file', async () => {
		const graph = await startGraph(files.a, files.b);
		const bBefore = await fileOf(graph, files.b);

		graph.markDirty([files.onlyA]);
		await graph.importModule(files.a);

		const [cone] = rebuilds();
		expect(cone?.entryPaths).toEqual([files.a]);
		expect([...(cone?.reuseModules.keys() ?? [])].sort()).toEqual(
			[files.app, files.appLib, files.b, files.layout, files.widget].sort(),
		);
		expect(await fileOf(graph, files.b)).toBe(bBefore);
		expect(rebuilds()).toHaveLength(1);
		expect(buildServerGraph).not.toHaveBeenCalled();
	});

	it('rebuilds a Page after an edit two imports down, through a module it reused from its file', async () => {
		const graph = await startGraph(files.b, files.a);

		graph.markDirty([files.widget]);
		await graph.importModule(files.a);

		expect(rebuilds().map((input) => input.entryPaths)).toEqual([[files.a]]);
		expect(emittedByBuild[0]).toEqual([files.a, files.layout, files.widget]);
	});

	it('tells each build which files the ones before it made from CommonJS, those of app.ts included', async () => {
		commonJsModules = new Set([files.appLib, files.widget]);
		const graph = await startGraph(files.a);

		await graph.importModule(files.b);

		expect([...rebuilds()[0]!.commonJsFiles]).toEqual(['app-lib.ts-0.mjs', 'widget.ts-1.mjs']);
	});

	it('serves a module the graph holds from its file when it is imported directly', async () => {
		const graph = await startGraph(files.a);

		const imported = await fileOf(graph, files.layout);

		expect(rebuilds()).toEqual([]);
		expect(imported).toMatch(/layout\.ts-1\.mjs$/u);
	});

	it('serves a route of a linked package outside the root from its file once it is built', async () => {
		const packageDir = realpathSync(mkdtempSync(path.join(tmpdir(), 'dev-server-graph-package-')));
		try {
			writeFileSync(
				path.join(packageDir, 'package.json'),
				JSON.stringify({ name: '@acme/ui', version: '1.0.0' }),
			);
			const route = path.join(packageDir, 'route.ts');
			writeFileSync(route, '');
			const graph = await startGraph(route);

			const imported = await fileOf(graph, route);

			expect(rebuilds()).toEqual([]);
			expect(imported).toMatch(/route\.ts-1\.mjs$/u);
		} finally {
			rmSync(packageDir, { recursive: true, force: true });
		}
	});

	it('marks a held module stale when its save is reported after its first direct import', async () => {
		const graph = await startGraph(files.a);

		writeFileSync(files.layout, 'export default 2;');
		await graph.importModule(files.layout);
		graph.markDirty([files.layout]);
		await graph.importModule(files.a);

		expect(rebuilds().map((input) => input.entryPaths)).toEqual([[files.a]]);
	});

	it('rebuilds a module that got its first content back after a Page built its edit', async () => {
		const graph = await startGraph(files.layout, files.a);

		writeFileSync(files.layout, 'export default 2;');
		graph.markDirty([files.layout]);
		await graph.importModule(files.a);
		writeFileSync(files.layout, '');
		graph.markDirty([files.layout]);
		await graph.importModule(files.a);

		expect(emittedByBuild).toEqual([
			[files.a, files.layout],
			[files.a, files.layout],
		]);
	});

	it('still rebuilds an edited module no build has reached since its edit', async () => {
		const graph = await startGraph(files.onlyA, files.b);

		writeFileSync(files.onlyA, 'export default 2;');
		graph.markDirty([files.onlyA, files.widget]);
		await graph.importModule(files.b);
		await graph.importModule(files.onlyA);

		expect(emittedByBuild).toEqual([[files.b, files.layout, files.widget], [files.onlyA]]);
	});

	it('serves a module at once after an edit to a file no server module reads', async () => {
		const graph = await startGraph(files.a);

		graph.markDirty([files.client]);
		await graph.importModule(files.a);

		expect(rebuilds()).toEqual([]);
	});

	it('rebuilds a route whose own source changed once, before and after the watcher reports it', async () => {
		const graph = await startGraph(files.a);

		writeFileSync(files.a, 'export default 1;');
		await graph.importModule(files.a);
		graph.markDirty([files.a]);
		await graph.importModule(files.a);

		expect(rebuilds()).toHaveLength(1);
	});

	it('builds a new route with the stale modules it reaches built again, not reused', async () => {
		const graph = await startGraph(files.a);

		graph.markDirty([files.layout]);
		await graph.importModule(files.b);
		await graph.importModule(files.a);

		expect(rebuilds().map((input) => input.entryPaths)).toEqual([[files.b], [files.a]]);
		expect(emittedByBuild[0]).toEqual([files.b, files.layout]);
		expect(emittedByBuild[1]).toEqual([files.a]);
	});

	it('keeps a module stale when its file changes again while a build reads it', async () => {
		const graph = await startGraph(files.a);
		vi.mocked(buildServerGraphEntries).mockImplementationOnce(async (_config, { entryPaths, reuseModules }) => {
			graph.markDirty([files.layout]);
			return graphOf(entryPaths, { reuse: reuseModules });
		});

		graph.markDirty([files.layout]);
		await graph.importModule(files.a);
		await graph.importModule(files.a);

		expect(rebuilds()).toHaveLength(2);
	});

	it('rebuilds a route whose first build read a file saved while it ran, which no closure held yet', async () => {
		const graph = await startGraph();
		vi.mocked(buildServerGraphEntries).mockImplementationOnce(async (_config, { entryPaths, reuseModules }) => {
			graph.markDirty([files.layout]);
			return graphOf(entryPaths, { reuse: reuseModules });
		});

		await graph.importModule(files.a);
		await graph.importModule(files.a);

		expect(rebuilds().map((input) => input.entryPaths)).toEqual([[files.a], [files.a]]);
	});

	it('answers a deleted route with no module, and builds the others', async () => {
		const graph = await startGraph(files.a, files.b);

		rmSync(files.a);
		graph.markDirty([files.layout, files.a]);
		await graph.importModule(files.b);

		expect(rebuilds().map((input) => input.entryPaths)).toEqual([[files.b]]);
		await expect(graph.importModule(files.a)).rejects.toThrow('src/pages/a.tsx');
	});

	it('restarts on an edit that turns a view app.ts imports as a View Reference into a plain component', async () => {
		const view = path.join(root, 'src/pages/about.tsx');
		writeFileSync(view, 'export default eco.page({ render: () => "about" });\n');
		referencedViews.add(view);
		const graph = await startGraph();

		writeFileSync(view, 'export default eco.page({ render: () => "about us" });\n');
		expect(graph.restartsOn(view)).toBe(false);

		writeFileSync(view, 'export default eco.component({ render: () => "about" });\n');
		expect(graph.restartsOn(view)).toBe(true);
	});

	it('reaches the readers of a file named through a symlinked root, deleted or not', async () => {
		const graph = await startGraph(files.a);
		const linked = path.join(realpathSync(tmpdir()), `dev-server-graph-link-${path.basename(root)}`);
		symlinkSync(root, linked);
		try {
			expect(graph.restartsOn(path.join(linked, 'src/lib/app-lib.ts'))).toBe(true);

			rmSync(files.onlyA);
			graph.markDirty([path.join(linked, 'src/lib/only-a.ts')]);
			await graph.importModule(files.a).catch(() => undefined);

			expect(rebuilds().map((input) => input.entryPaths)).toEqual([[files.a]]);
		} finally {
			rmSync(linked);
		}
	});

	it("rebuilds a route that reads a Processor's module once the Processor changes its data", async () => {
		const graph = await startGraph(files.notes, files.a);

		graph.markPluginModulesStale(['another-plugin']);
		await graph.importModule(files.notes);
		expect(rebuilds()).toEqual([]);

		graph.markPluginModulesStale(['app-notes']);
		await graph.importModule(files.a);
		expect(rebuilds()).toEqual([]);
		await graph.importModule(files.notes);
		expect(rebuilds().map((input) => input.entryPaths)).toEqual([[files.notes]]);

		graph.markPluginModulesStale(['app-content']);
		await graph.importModule(files.notes);
		expect(rebuilds().map((input) => input.entryPaths)).toEqual([[files.notes], [files.notes]]);
	});

	it('restarts once, answering 503 from then on, instead of building once a module of app.ts is stale', async () => {
		imports[files.a] = [files.layout, files.appLib];
		const graph = await startGraph(files.a);
		const onRestart = vi.fn();
		graph.setRestartHandler(onRestart);

		graph.markDirty([files.appLib]);

		await expect(graph.importModule(files.a)).rejects.toMatchObject({ status: 503 });
		await expect(graph.importModule(files.b)).rejects.toMatchObject({ status: 503 });
		await expect(graph.importModule(files.layout)).rejects.toMatchObject({ status: 503 });
		expect(onRestart).toHaveBeenCalledOnce();
		expect(rebuilds()).toEqual([]);
	});

	it('restarts once the restart handler is set, after a module of app.ts went stale before it', async () => {
		imports[files.a] = [files.layout, files.appLib];
		const graph = await startGraph(files.a);
		const onRestart = vi.fn();

		graph.markDirty([files.appLib]);
		await expect(graph.importModule(files.a)).rejects.toMatchObject({ status: 503 });
		graph.setRestartHandler(onRestart);

		expect(onRestart).toHaveBeenCalledOnce();
	});

	it('restarts instead of building a request queued behind a build during which a module of app.ts went stale', async () => {
		imports[files.a] = [files.layout, files.appLib];
		const graph = await startGraph(files.a);
		const onRestart = vi.fn();
		graph.setRestartHandler(onRestart);
		let release: () => void = () => undefined;
		vi.mocked(buildServerGraphEntries).mockImplementationOnce(async (_config, { entryPaths, reuseModules }) => {
			await new Promise<void>((resolve) => (release = resolve));
			return graphOf(entryPaths, { reuse: reuseModules });
		});

		const first = graph.importModule(files.b);
		await vi.waitFor(() => expect(rebuilds()).toHaveLength(1));
		const queued = graph.importModule(files.notes);
		graph.markDirty([files.appLib]);
		release();

		await first;
		await expect(queued).rejects.toMatchObject({ status: 503 });
		expect(rebuilds()).toHaveLength(1);
		expect(onRestart).toHaveBeenCalledOnce();
	});

	it('keeps serving the last good graph after a failed rebuild, and rebuilds again on the next import', async () => {
		const graph = await startGraph(files.a);
		const lastGood = importedFile();
		vi.mocked(buildServerGraphEntries).mockRejectedValueOnce(new Error('Unexpected token'));

		graph.markDirty([files.layout]);
		await graph.importModule(files.a);
		expect(importedFile()).toBe(lastGood);

		await graph.importModule(files.a);
		expect(rebuilds()).toHaveLength(2);
		expect(importedFile()).not.toBe(lastGood);
	});

	it('reports a failed rebuild under the route that failed, and builds a route requested with it', async () => {
		const graph = await startGraph(files.a, files.b);
		const aLastGood = await fileOf(graph, files.a);
		const bLastGood = await fileOf(graph, files.b);
		const reportBuildError = vi.fn();
		requireBuildRuntime(appConfig).hmr = { reportBuildError } as never;
		vi.mocked(buildServerGraphEntries).mockImplementation(async (_config, { entryPaths, reuseModules }) => {
			if (entryPaths.includes(files.b)) throw new Error('Unexpected token in b');
			return graphOf(entryPaths, { reuse: reuseModules });
		});

		graph.markDirty([files.layout]);
		await Promise.all([graph.importModule(files.b), graph.importModule(files.a)]);

		expect(reportBuildError).toHaveBeenCalledOnce();
		expect(reportBuildError).toHaveBeenCalledWith(files.b, 'Unexpected token in b');
		const aFile = await fileOf(graph, files.a);
		expect(aFile).toMatch(/a\.tsx-\d+\.mjs$/u);
		expect(aFile).not.toBe(aLastGood);
		expect(await fileOf(graph, files.b)).toBe(bLastGood);
	});

	it('fails the first import of a route that does not build', async () => {
		const graph = await startGraph();
		vi.mocked(buildServerGraphEntries).mockRejectedValueOnce(new Error('Unexpected token'));

		await expect(graph.importModule(files.a)).rejects.toThrow('Unexpected token');
	});

	describe('a route that reaches a View Reference importer of app.ts (X1)', () => {
		const sharedModulesFile = () => path.join(appConfig.absolutePaths.workDir, DEV_SHARED_MODULES_FILE);

		beforeEach(() => {
			imports[files.a] = [files.appLib];
			viewImporters = new Set([files.appLib]);
		});

		it('records the module, restarts once and answers 503 until the child exits', async () => {
			const graph = await startGraph();
			const onRestart = vi.fn();
			graph.setRestartHandler(onRestart);

			await expect(graph.importModule(files.a)).rejects.toMatchObject({ status: 503 });
			await expect(graph.importModule(files.b)).rejects.toMatchObject({ status: 503 });

			expect(onRestart).toHaveBeenCalledOnce();
			expect(rebuilds()).toHaveLength(1);
			expect(JSON.parse(readFileSync(sharedModulesFile(), 'utf8'))).toEqual({
				version: 3,
				modules: { 'src/lib/app-lib.ts': 'src/pages/a.tsx' },
				packages: {},
			});
		});

		it('builds the module shared on the next start, which does not restart again', async () => {
			await (await startGraph()).importModule(files.a).catch(() => undefined);
			const next = createGraph();
			const onRestart = vi.fn();
			next.setRestartHandler(onRestart);

			await next.start();
			await next.importModule(files.a);

			expect(vi.mocked(buildServerGraph).mock.lastCall?.[1].sharedModules).toEqual(
				new Map([[files.appLib, files.a]]),
			);
			expect(onRestart).not.toHaveBeenCalled();
		});

		it('keeps a shared module of a linked package for the next child, which does not restart again', async () => {
			const packageDir = realpathSync(mkdtempSync(path.join(tmpdir(), 'dev-server-graph-package-')));
			onTestFinished(() => rmSync(packageDir, { recursive: true, force: true }));
			writeFileSync(path.join(packageDir, 'package.json'), JSON.stringify({ name: 'kit', version: '1.0.0' }));
			const kitLib = path.join(packageDir, 'lib.ts');
			writeFileSync(kitLib, '');
			imports[files.app] = [kitLib];
			imports[files.a] = [kitLib];
			viewImporters = new Set([kitLib]);
			await (await startGraph()).importModule(files.a).catch(() => undefined);
			appConfig = await finalizeEcoPagesConfig({ rootDir: root });
			const next = createGraph();
			const onRestart = vi.fn();
			next.setRestartHandler(onRestart);

			await next.start();
			await next.importModule(files.a);

			expect(vi.mocked(buildServerGraph).mock.lastCall?.[1].sharedModules).toEqual(new Map([[kitLib, files.a]]));
			expect(onRestart).not.toHaveBeenCalled();
			expect(JSON.parse(readFileSync(sharedModulesFile(), 'utf8')).modules).toEqual({
				'package:kit@1.0.0/lib.ts': 'src/pages/a.tsx',
			});
		});

		it('reads a corrupt or other-version file as empty', async () => {
			for (const contents of [
				'{ not json',
				JSON.stringify({ version: 2, modules: { 'src/lib/app-lib.ts': 'src/pages/a.tsx' } }),
				JSON.stringify({
					version: 3,
					modules: { 'package:kit@1.0.0/lib.ts': 'src/pages/a.tsx' },
					packages: { 'kit@1.0.0': 7 },
				}),
				'null',
			]) {
				mkdirSync(path.dirname(sharedModulesFile()), { recursive: true });
				writeFileSync(sharedModulesFile(), contents);

				await createGraph().start();

				expect(vi.mocked(buildServerGraph).mock.lastCall?.[1].sharedModules).toEqual(new Map());
			}
		});
	});

	it('restarts once instead of rebuilding under dev:watch', () => {
		const graph = createGraph({ restartOnChange: true });
		const onRestart = vi.fn();
		graph.setRestartHandler(onRestart);

		graph.markDirty([files.layout]);
		graph.markDirty([files.widget]);

		expect(onRestart).toHaveBeenCalledOnce();
		expect(onRestart).toHaveBeenCalledWith('src/lib/layout.ts changed');
	});
});
