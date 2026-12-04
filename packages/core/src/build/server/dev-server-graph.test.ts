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

/**
 * The project: `app.ts` and two Pages read `src/lib/shared.ts`, the Page `notes` reads the virtual module
 * `\0app:notes`, and `src/client.ts` is read by no server module.
 */
describe('DevServerGraph', () => {
	let root: string;
	let appConfig: EcoPagesAppConfig;
	let files: Record<'app' | 'a' | 'b' | 'notes' | 'shared' | 'client', string>;
	let builds = 0;

	const closureOf = (entry: string): string[] =>
		entry === files.notes ? [entry, files.shared, '\0app:notes'] : [entry, files.shared];
	const graphOf = (entryPaths: readonly string[]) => {
		const generation = builds++;
		const entries = [files.app, ...entryPaths];
		const modules = Object.fromEntries(
			entryPaths.map((entry) => [path.relative(root, entry), `${path.basename(entry)}-${generation}.mjs`]),
		);
		return {
			buildResult: {
				success: true,
				outputs: [],
				dependencyGraph: {
					entrypoints: Object.fromEntries(entries.map((entry) => [entry, closureOf(entry)])),
					virtualModules: entryPaths.includes(files.notes) ? { '\0app:notes': 'app-notes' } : {},
				},
			},
			modules,
			chunks: new Map(entries.map((entry) => [entry, `${path.basename(entry)}-${generation}.mjs`])),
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
			a: path.join(root, 'src/pages/a.tsx'),
			b: path.join(root, 'src/pages/b.tsx'),
			notes: path.join(root, 'src/pages/notes.tsx'),
			shared: path.join(root, 'src/lib/shared.ts'),
			client: path.join(root, 'src/client.ts'),
		};
		for (const file of Object.values(files)) writeFileSync(file, '');
		appConfig = await finalizeEcoPagesConfig({ rootDir: root });
		builds = 0;
		vi.mocked(buildServerGraph).mockReset();
		vi.mocked(buildServerGraph).mockImplementation(async (_config, { entryPaths }) => graphOf(entryPaths));
		vi.mocked(buildServerGraphEntries).mockReset();
		vi.mocked(buildServerGraphEntries).mockImplementation(async (_config, { entryPaths }) => graphOf(entryPaths));
		vi.mocked(importEmittedServerModule).mockClear();
	});

	afterEach(() => {
		rmSync(root, { recursive: true, force: true });
	});

	async function startGraph(...routes: string[]): Promise<DevServerGraph> {
		const graph = new DevServerGraph(appConfig, {
			outdir: path.join(root, '.eco/server-graph/1'),
			serverEntryPath: files.app,
			sourceConfig: path.join(root, 'eco.config.ts'),
		});
		await graph.start();
		for (const route of routes) await graph.importModule(route);
		vi.mocked(buildServerGraph).mockClear();
		return graph;
	}

	const importedFile = () => vi.mocked(importEmittedServerModule).mock.lastCall?.[2];

	it('rebuilds once before concurrent imports of modules that read an edited file', async () => {
		const graph = await startGraph(files.a, files.b);

		graph.markDirty([files.shared]);
		await Promise.all([graph.importModule(files.a), graph.importModule(files.b)]);

		expect(buildServerGraph).toHaveBeenCalledOnce();
		expect(vi.mocked(buildServerGraph).mock.lastCall?.[1].entryPaths).toEqual([files.a, files.b]);
	});

	it('rebuilds a route whose own source changed before the watcher reported it', async () => {
		const graph = await startGraph(files.a);

		writeFileSync(files.a, 'export default 1;');
		await graph.importModule(files.a);
		await graph.importModule(files.a);

		expect(buildServerGraph).toHaveBeenCalledOnce();
	});

	it('serves a module at once after an edit to a file no server module reads', async () => {
		const graph = await startGraph(files.a);

		graph.markDirty([files.client]);
		await graph.importModule(files.a);

		expect(buildServerGraph).not.toHaveBeenCalled();
	});

	it('rebuilds before a new route reuses a module that reads an edited file', async () => {
		const graph = await startGraph(files.a);

		graph.markDirty([files.shared]);
		await graph.importModule(files.b);

		expect(buildServerGraph).toHaveBeenCalledOnce();
		expect(buildServerGraphEntries).toHaveBeenCalledTimes(2);
	});

	it('leaves a deleted route out of the rebuild', async () => {
		const graph = await startGraph(files.a, files.b);

		rmSync(files.a);
		graph.markDirty([files.shared]);
		await graph.importModule(files.b);

		expect(vi.mocked(buildServerGraph).mock.lastCall?.[1].entryPaths).toEqual([files.b]);
	});

	it('rebuilds a route that reads a virtual module once the plugin that declared it reports new data', async () => {
		const graph = await startGraph(files.notes, files.a);

		graph.markVirtualModulesDirty(['another-plugin']);
		await graph.importModule(files.notes);
		expect(buildServerGraph).not.toHaveBeenCalled();

		graph.markVirtualModulesDirty(['app-notes']);
		await graph.importModule(files.a);
		expect(buildServerGraph).not.toHaveBeenCalled();
		await graph.importModule(files.notes);
		expect(buildServerGraph).toHaveBeenCalledOnce();
	});

	it('keeps serving the last good graph after a failed rebuild, and rebuilds again on the next import', async () => {
		const graph = await startGraph(files.a);
		const lastGood = importedFile();
		vi.mocked(buildServerGraph).mockRejectedValueOnce(new Error('Unexpected token'));

		graph.markDirty([files.shared]);
		await graph.importModule(files.a);
		expect(importedFile()).toBe(lastGood);

		await graph.importModule(files.a);
		expect(buildServerGraph).toHaveBeenCalledTimes(2);
		expect(importedFile()).not.toBe(lastGood);
	});

	it('restarts instead of rebuilding under dev:watch', async () => {
		const graph = new DevServerGraph(appConfig, {
			outdir: path.join(root, '.eco/server-graph/1'),
			serverEntryPath: files.app,
			sourceConfig: path.join(root, 'eco.config.ts'),
			restartOnChange: true,
		});
		const onRestart = vi.fn();
		graph.onRestart = onRestart;

		graph.markDirty([files.shared]);

		expect(onRestart).toHaveBeenCalledWith('src/lib/shared.ts changed');
	});
});
