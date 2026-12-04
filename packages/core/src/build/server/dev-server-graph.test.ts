import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { finalizeEcoPagesConfig } from '../../config/assembly/finalize-config.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import {
	buildServerGraph,
	buildServerGraphEntries,
	importEmittedServerModule,
} from '../cache/pages-unified-graph-build.ts';
import { DevServerGraph } from './dev-server-graph.ts';

vi.mock('../cache/pages-unified-graph-build.ts', () => ({
	buildServerGraph: vi.fn(),
	buildServerGraphEntries: vi.fn(),
	importEmittedServerModule: vi.fn(async () => ({})),
}));

type Module = 'app' | 'appLib' | 'a' | 'b' | 'notes' | 'layout' | 'onlyA' | 'client';

/**
 * The project: `app.ts` imports `src/lib/app-lib.ts`; the Pages `a`, `b` and `notes` import `src/lib/layout.ts`; `a`
 * also imports `src/lib/only-a.ts`, and `notes` the virtual module `\0app:notes`; `src/client.ts` is read by no server
 * module.
 *
 * A mocked build emits every module of its entries' closures that `reuseModules` does not hold, each as an entry
 * chunk named after the build, as `preserveModules` with module signatures does.
 */
describe('DevServerGraph', () => {
	let root: string;
	let appConfig: EcoPagesAppConfig;
	let files: Record<Module, string>;
	let imports: Record<string, string[]>;
	let builds = 0;

	const closureOf = (module: string): string[] => {
		const closure = new Set([module]);
		for (const file of closure) for (const imported of imports[file] ?? []) closure.add(imported);
		return [...closure];
	};
	const graphOf = (entryPaths: readonly string[], reuse: ReadonlyMap<string, string> = new Map(), app = false) => {
		const generation = builds++;
		const entries = [...(app ? [files.app] : []), ...entryPaths];
		const emitted = [...new Set(entries.flatMap(closureOf))].filter(
			(module) => !module.startsWith('\0') && !reuse.has(module),
		);
		const fileOf = (module: string) => reuse.get(module) ?? `${path.basename(module)}-${generation}.mjs`;
		return {
			buildResult: {
				success: true,
				outputs: [],
				dependencyGraph: {
					entrypoints: Object.fromEntries(emitted.map((module) => [module, closureOf(module)])),
					virtualModules: emitted.includes(files.notes) ? { '\0app:notes': 'app-notes' } : {},
				},
			},
			modules: Object.fromEntries(entryPaths.map((entry) => [path.relative(root, entry), fileOf(entry)])),
			chunks: new Map(emitted.map((module) => [module, fileOf(module)])),
			sharedModules: new Map(),
			viewImporters: new Set(),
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
			onlyA: path.join(root, 'src/lib/only-a.ts'),
			client: path.join(root, 'src/client.ts'),
		};
		imports = {
			[files.app]: [files.appLib],
			[files.a]: [files.layout, files.onlyA],
			[files.b]: [files.layout],
			[files.notes]: [files.layout, '\0app:notes'],
		};
		for (const file of Object.values(files)) writeFileSync(file, '');
		appConfig = await finalizeEcoPagesConfig({ rootDir: root });
		builds = 0;
		vi.mocked(buildServerGraph).mockReset();
		vi.mocked(buildServerGraph).mockImplementation(async (_config, { entryPaths }) =>
			graphOf(entryPaths, new Map(), true),
		);
		vi.mocked(buildServerGraphEntries).mockReset();
		vi.mocked(buildServerGraphEntries).mockImplementation(async (_config, { entryPaths, reuseModules }) =>
			graphOf(entryPaths, reuseModules),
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
		return graph;
	}

	const rebuilds = () => vi.mocked(buildServerGraphEntries).mock.calls.map(([, input]) => input);
	const importedFile = () => vi.mocked(importEmittedServerModule).mock.lastCall?.[2];
	const fileOf = async (graph: DevServerGraph, module: string) => {
		await graph.importModule(module);
		return importedFile();
	};

	const emitted = (input: { entryPaths: readonly string[]; reuseModules: ReadonlyMap<string, string> }) =>
		[...new Set(input.entryPaths.flatMap(closureOf))].filter(
			(module) => !module.startsWith('\0') && !input.reuseModules.has(module),
		);

	it('rebuilds a Layout once, with the Page asked for, and each other Page on its own first request', async () => {
		const graph = await startGraph(files.a, files.b);

		graph.markDirty([files.layout]);
		const aFile = await fileOf(graph, files.a);
		expect(rebuilds().map((input) => input.entryPaths)).toEqual([[files.a]]);
		const [first] = rebuilds();
		expect(emitted(first!)).toEqual([files.a, files.layout]);

		const bFile = await fileOf(graph, files.b);
		expect(rebuilds().map((input) => input.entryPaths)).toEqual([[files.a], [files.b]]);
		const second = rebuilds()[1]!;
		expect(emitted(second)).toEqual([files.b]);
		expect(second.reuseModules.get(files.layout)).toMatch(/^layout\.ts-\d+\.mjs$/u);
		expect(aFile).toMatch(/a\.tsx-\d+\.mjs$/u);
		expect(bFile).toMatch(/b\.tsx-\d+\.mjs$/u);

		await graph.importModule(files.a);
		await graph.importModule(files.b);
		expect(rebuilds()).toHaveLength(2);
	});

	it('builds concurrent requests for Pages that read an edited Layout together, with the Layout once', async () => {
		const graph = await startGraph(files.a, files.b);

		graph.markDirty([files.layout]);
		await Promise.all([graph.importModule(files.a), graph.importModule(files.b)]);

		expect(rebuilds()).toHaveLength(1);
		expect([...rebuilds()[0]!.entryPaths].sort()).toEqual([files.a, files.b].sort());
	});

	it('does not rebuild a module outside the edit, and keeps its file', async () => {
		const graph = await startGraph(files.a, files.b);
		const bBefore = await fileOf(graph, files.b);

		graph.markDirty([files.onlyA]);
		await graph.importModule(files.a);

		const [cone] = rebuilds();
		expect(cone?.entryPaths).toEqual([files.a]);
		expect([...(cone?.reuseModules.keys() ?? [])].sort()).toEqual(
			[files.app, files.appLib, files.b, files.layout].sort(),
		);
		expect(await fileOf(graph, files.b)).toBe(bBefore);
		expect(rebuilds()).toHaveLength(1);
		expect(buildServerGraph).not.toHaveBeenCalled();
	});

	it('serves a module at once after an edit to a file no server module reads', async () => {
		const graph = await startGraph(files.a);

		graph.markDirty([files.client]);
		await graph.importModule(files.a);

		expect(rebuilds()).toEqual([]);
	});

	it('rebuilds a route whose own source changed before the watcher reported it', async () => {
		const graph = await startGraph(files.a);

		writeFileSync(files.a, 'export default 1;');
		await graph.importModule(files.a);
		await graph.importModule(files.a);

		expect(rebuilds()).toHaveLength(1);
	});

	it('builds a new route with the stale modules it reaches built again, not reused', async () => {
		const graph = await startGraph(files.a);

		graph.markDirty([files.layout]);
		await graph.importModule(files.b);
		await graph.importModule(files.a);

		expect(rebuilds().map((input) => input.entryPaths)).toEqual([[files.b], [files.a]]);
		expect(emitted(rebuilds()[0]!)).toEqual([files.b, files.layout]);
		expect(emitted(rebuilds()[1]!)).toEqual([files.a]);
	});

	it('keeps a module stale when its file changes again while a build reads it', async () => {
		const graph = await startGraph(files.a);
		vi.mocked(buildServerGraphEntries).mockImplementationOnce(async (_config, { entryPaths, reuseModules }) => {
			graph.markDirty([files.layout]);
			return graphOf(entryPaths, reuseModules);
		});

		graph.markDirty([files.layout]);
		await graph.importModule(files.a);
		await graph.importModule(files.a);

		expect(rebuilds()).toHaveLength(2);
	});

	it('answers a deleted route with no module, and builds the others', async () => {
		const graph = await startGraph(files.a, files.b);

		rmSync(files.a);
		graph.markDirty([files.layout, files.a]);
		await graph.importModule(files.b);

		expect(rebuilds().map((input) => input.entryPaths)).toEqual([[files.b]]);
		await expect(graph.importModule(files.a)).rejects.toThrow('src/pages/a.tsx');
	});

	it('rebuilds a route that reads a virtual module once the plugin that declared it reports new data', async () => {
		const graph = await startGraph(files.notes, files.a);

		graph.markVirtualModulesDirty(['another-plugin']);
		await graph.importModule(files.notes);
		expect(rebuilds()).toEqual([]);

		graph.markVirtualModulesDirty(['app-notes']);
		await graph.importModule(files.a);
		expect(rebuilds()).toEqual([]);
		await graph.importModule(files.notes);
		expect(rebuilds().map((input) => input.entryPaths)).toEqual([[files.notes]]);
	});

	it('restarts, answering 503, instead of building once a module of app.ts is stale', async () => {
		imports[files.a] = [files.layout, files.appLib];
		const graph = await startGraph(files.a);
		const onRestart = vi.fn();
		graph.onRestart = onRestart;

		graph.markDirty([files.appLib]);

		await expect(graph.importModule(files.a)).rejects.toMatchObject({ status: 503 });
		await expect(graph.importModule(files.b)).rejects.toMatchObject({ status: 503 });
		expect(onRestart).toHaveBeenCalled();
		expect(rebuilds()).toEqual([]);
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

	it('fails the first import of a route that does not build', async () => {
		const graph = await startGraph();
		vi.mocked(buildServerGraphEntries).mockRejectedValueOnce(new Error('Unexpected token'));

		await expect(graph.importModule(files.a)).rejects.toThrow('Unexpected token');
	});

	it('restarts instead of rebuilding under dev:watch', () => {
		const graph = createGraph({ restartOnChange: true });
		const onRestart = vi.fn();
		graph.onRestart = onRestart;

		graph.markDirty([files.layout]);

		expect(onRestart).toHaveBeenCalledWith('src/lib/layout.ts changed');
	});
});
