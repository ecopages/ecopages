import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { appLogger } from '../../global/app-logger.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import { toRootRelativePath } from '../../utils/root-relative-path.ts';
import { HttpError } from '../../errors/http-error.ts';
import type { BuildSuccess } from '../contracts/build-contracts.ts';
import {
	buildServerGraph,
	buildServerGraphEntries,
	importEmittedServerModule,
} from '../cache/pages-unified-graph-build.ts';
import { FIXED_SERVER_GRAPH_ENTRY_FILES } from '../rolldown/server-graph-plugins.ts';

/**
 * The file a dev server keeps the modules of the server entry's graph a route reaches, which import real views (X1),
 * so the next dev start builds them shared from the start.
 */
export const DEV_SHARED_MODULES_FILE = 'server-graph-shared-modules.json';

type SharedModulesFile = { version: 1; modules: Record<string, string> };

export type DevServerGraphOptions = {
	/** The folder the graph is written to, one per dev process. */
	outdir: string;
	/** The server entry, `app.ts`. */
	serverEntryPath: string;
	/** The source config the CLI resolved, which the graph records. */
	sourceConfig: string;
	/** Whether every change that marks the graph dirty restarts the dev child, as `ecopages dev:watch` does. */
	restartOnChange?: boolean;
};

/**
 * The server graph `ecopages dev` runs from: `app.ts`'s graph, built at start, and each route added on its first
 * request, every module its own content-hashed file in one folder.
 *
 * @remarks
 * A route's entry is built with every module the graph already holds imported from its file
 * (`buildServerGraphEntries`), so the process keeps one instance of each module and writes only new ones.
 *
 * An edit marks its file dirty ({@link markDirty}). The next import of a module whose closure holds a dirty file
 * rebuilds the whole graph in memory, writes the files whose names are new, and swaps the map; an import of any other
 * module is served at once, so an edit only the browser reads rebuilds nothing. An unchanged module keeps its file, and
 * so its instance; an edited module and every module that imports it get new files. A rebuild that fails keeps the
 * last good map and reports the error to the browser, and the next edit rebuilds again. A request imports from the
 * map current at the time of the import.
 *
 * `app.mjs` is never swapped: the runtime ran it as the main module. The Project Watcher restarts the child for an
 * edit to a file of `app.ts`'s graph ({@link restartsOn}), and so does a route that reaches a module of that graph
 * that imports a view as a View Reference (X1): one module cannot import both the reference and the view, so it must
 * import the real view, which `app.ts` would only see after a restart. Such modules are recorded in
 * `<workDir>/server-graph-shared-modules.json` ({@link DEV_SHARED_MODULES_FILE}), which the next start reads.
 */
export class DevServerGraph {
	private readonly appConfig: EcoPagesAppConfig;
	private readonly options: DevServerGraphOptions;
	/** Each built entry's source, relative to the app root, with its file, relative to the output directory. */
	private modules: Record<string, string> = {};
	/** Each emitted module, by real source path, with its file relative to the output directory. */
	private chunks = new Map<string, string>();
	/** The Rolldown entries the graph holds besides `app.ts`, by absolute source path. */
	private readonly entries = new Set<string>();
	private sharedModules: ReadonlyMap<string, string> = new Map();
	private viewImporters: ReadonlySet<string> = new Set();
	private entryClosure: ReadonlySet<string> = new Set();
	/** Each `\0` virtual module the graph holds, with the name of the plugin that declared it. */
	private readonly virtualModules = new Map<string, string>();
	/** The source closure of each module a build emitted, by real source path, with the virtual modules it holds. */
	private readonly closures = new Map<string, readonly string[]>();
	/** The edited files and the virtual modules whose data changed since the last rebuild. */
	private dirty = new Set<string>();
	/** The content hash of each served module's own source when the graph last built it, by source key. */
	private readonly builtHashes = new Map<string, string>();
	/** Builds run one at a time, in the order they were asked for. */
	private queue: Promise<unknown> = Promise.resolve();
	private rebuild: Promise<void> | undefined;
	private pendingEntries = new Set<string>();
	private pendingAdd: Promise<void> | undefined;
	/** Called to restart the dev child; set by the app once its dev session runs. */
	onRestart: ((reason: string) => void) | undefined;

	constructor(appConfig: EcoPagesAppConfig, options: DevServerGraphOptions) {
		this.appConfig = appConfig;
		this.options = options;
	}

	get outdir(): string {
		return this.options.outdir;
	}

	private get sharedModulesFile(): string {
		return path.join(this.appConfig.absolutePaths.workDir, DEV_SHARED_MODULES_FILE);
	}

	/** Builds `app.ts`'s graph into the output folder. */
	async start(): Promise<void> {
		const graph = await buildServerGraph(this.appConfig, {
			entryPaths: [],
			outdir: this.outdir,
			serverEntry: { entryPath: this.options.serverEntryPath, sourceConfig: this.options.sourceConfig },
			sharedModules: this.readSharedModules(),
		});
		this.publishGraph(graph);
		this.writeSharedModules();
	}

	/**
	 * Whether an edit to `filePath` restarts the dev child: it is a module of `app.ts`'s static graph, so the edit
	 * changes `app.mjs`, which the runtime ran as the main module.
	 */
	restartsOn(filePath: string): boolean {
		return this.entryClosure.has(path.resolve(filePath));
	}

	/**
	 * Marks edited files stale; the next import of a module that reads one rebuilds the graph, or, under `dev:watch`,
	 * the child restarts.
	 */
	markDirty(files: readonly string[]): void {
		if (files.length === 0) return;
		if (this.options.restartOnChange) {
			this.onRestart?.(`${files.map((file) => this.relative(file)).join(', ')} changed`);
			return;
		}
		for (const file of files) this.dirty.add(this.sourceKey(file));
	}

	/**
	 * Marks the graph stale when it holds a virtual module one of `plugins` declared, after the Processor that
	 * contributed them updated the data the module exports.
	 *
	 * @remarks
	 * Such a module, as `ecopages:images` is, exports a snapshot of the Processor's data and declares no file it reads,
	 * so no edit reaches it through a route's closure.
	 */
	markVirtualModulesDirty(plugins: readonly string[]): void {
		for (const [id, plugin] of this.virtualModules) {
			if (plugins.includes(plugin)) this.markDirty([id]);
		}
	}

	/** Imports the module the graph emitted for `filePath`, adding it to the graph on its first import. */
	async importModule<T>(filePath: string): Promise<T> {
		await this.ensureFresh(filePath);
		let file = this.fileOf(filePath);
		if (!file) {
			await this.add(filePath);
			file = this.fileOf(filePath);
		}
		if (!file) throw new Error(`The dev server graph has no module for ${filePath}.`);
		return await importEmittedServerModule<T>(this.appConfig, filePath, path.join(this.outdir, file));
	}

	private fileOf(filePath: string): string | undefined {
		return this.modules[toRootRelativePath(this.appConfig.rootDir, path.resolve(filePath))];
	}

	/**
	 * Rebuilds the graph first when the module of `filePath` reads a dirty file, or, for a module the graph does not
	 * hold yet, when any module it holds does, since the new route's build reuses those modules.
	 */
	private async ensureFresh(filePath: string): Promise<void> {
		while (this.rebuild) await this.rebuild;
		if (!this.readsDirtyFile(filePath)) return;
		const dirty = this.dirty;
		this.dirty = new Set();
		this.rebuild = this.enqueue(() => this.rebuildGraph(dirty)).finally(() => {
			this.rebuild = undefined;
		});
		await this.rebuild;
	}

	/**
	 * @remarks
	 * The source of the module itself is compared with the content it was built from, so a save of a Page is served
	 * on the next request even before the Project Watcher reports it, as it was before the dev graph. The files it
	 * imports are covered by the watcher alone.
	 */
	private readsDirtyFile(filePath: string): boolean {
		const key = this.sourceKey(filePath);
		const built = this.builtHashes.get(key);
		if (built !== undefined && fileSystem.exists(key) && fileSystem.hash(key) !== built) this.dirty.add(key);
		if (this.dirty.size === 0) return false;
		const closure = this.fileOf(filePath) ? this.closures.get(this.sourceKey(filePath)) : undefined;
		const closures = closure ? [closure] : this.closures.values();
		for (const files of closures) {
			if (files.some((file) => this.dirty.has(file))) return true;
		}
		return false;
	}

	/** The content hash of each source in `files` that exists, by source key, taken before a build reads them. */
	private hashSources(files: Iterable<string>): Map<string, string> {
		const hashes = new Map<string, string>();
		for (const file of files) {
			const key = this.sourceKey(file);
			if (fileSystem.exists(key)) hashes.set(key, fileSystem.hash(key));
		}
		return hashes;
	}

	/** The key of a source file in {@link closures} and {@link dirty}: its real path, or a virtual module's id. */
	private sourceKey(file: string): string {
		if (file.startsWith('\0')) return file;
		const resolved = path.resolve(file);
		return fileSystem.exists(resolved) ? fileSystem.realpath(resolved) : resolved;
	}

	private enqueue<T>(task: () => Promise<T>): Promise<T> {
		const run = this.queue.then(task, task);
		this.queue = run.catch(() => undefined);
		return run;
	}

	/**
	 * Adds `filePath` to the graph; concurrent first imports of other modules join the next build, so one build adds
	 * them all.
	 */
	private add(filePath: string): Promise<void> {
		this.pendingEntries.add(path.resolve(filePath));
		this.pendingAdd ??= this.enqueue(async () => {
			this.pendingAdd = undefined;
			const entryPaths = [...this.pendingEntries].filter((entry) => !this.fileOf(entry));
			this.pendingEntries = new Set();
			if (entryPaths.length > 0) await this.addEntries(entryPaths);
		});
		return this.pendingAdd;
	}

	private async addEntries(entryPaths: string[]): Promise<void> {
		const hashes = this.hashSources(entryPaths);
		const reached = new Set<string>();
		const added = await buildServerGraphEntries(this.appConfig, {
			entryPaths,
			outdir: this.outdir,
			serverEntryPath: this.options.serverEntryPath,
			reuseModules: this.chunks,
			sourceConfig: this.options.sourceConfig,
			ssrScriptEntries: true,
			onReusedModule: (file) => {
				if (this.viewImporters.has(file) && !this.sharedModules.has(file)) reached.add(file);
			},
		});
		if (reached.size > 0) {
			this.requestSharedModulesRestart(reached, entryPaths[0]!);
			return;
		}
		for (const entryPath of entryPaths) this.entries.add(entryPath);
		for (const [key, hash] of hashes) this.builtHashes.set(key, hash);
		Object.assign(this.modules, added.modules);
		for (const [source, file] of added.chunks) this.chunks.set(source, file);
		this.registerClosures(added.buildResult, Object.keys(added.modules));
	}

	/**
	 * Rebuilds the whole graph in memory, then writes the files whose names are new and swaps the map.
	 *
	 * @remarks
	 * Every file but `app.mjs` is content-hashed, so a reader of the current map never sees a file change under it.
	 * A rebuild that would change `app.mjs`, as an edit the Project Watcher did not see restarting would, restarts
	 * the child instead.
	 */
	private async rebuildGraph(dirty: ReadonlySet<string>): Promise<void> {
		for (const entry of this.entries) {
			if (!fileSystem.exists(entry)) this.entries.delete(entry);
		}
		const hashes = this.hashSources(this.entries);
		let graph: Awaited<ReturnType<typeof buildServerGraph>>;
		try {
			graph = await buildServerGraph(this.appConfig, {
				entryPaths: [...this.entries],
				outdir: this.outdir,
				serverEntry: { entryPath: this.options.serverEntryPath, sourceConfig: this.options.sourceConfig },
				sharedModules: this.sharedModules,
				writeToDisk: false,
			});
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			appLogger.error(message);
			requireAppRuntime(this.appConfig).hmr?.reportBuildError(this.options.serverEntryPath, message);
			for (const file of dirty) this.dirty.add(file);
			return;
		}
		const newlyShared = [...graph.sharedModules.keys()].filter((module) => !this.sharedModules.has(module));
		if (newlyShared.length > 0) {
			this.sharedModules = graph.sharedModules;
			this.writeSharedModules();
			this.onRestart?.(
				`${newlyShared.map((module) => this.relative(module)).join(', ')} is now shared with a route`,
			);
			return;
		}
		if (this.changesApp(graph)) {
			this.onRestart?.(this.relative(this.options.serverEntryPath));
			return;
		}
		this.writeNewFiles(graph);
		this.builtHashes.clear();
		for (const [key, hash] of hashes) this.builtHashes.set(key, hash);
		this.publishGraph(graph);
	}

	/** Writes the files of an in-memory build whose names are new; an existing name holds the same content. */
	private writeNewFiles(graph: Awaited<ReturnType<typeof buildServerGraph>>): void {
		for (const output of graph.buildResult.outputs) {
			if (output.content === undefined || fileSystem.exists(output.path)) continue;
			fileSystem.write(
				output.path,
				typeof output.content === 'string' ? output.content : Buffer.from(output.content),
			);
		}
	}

	/** Whether a rebuild emitted an `app.mjs` other than the one the runtime runs. */
	private changesApp(graph: Awaited<ReturnType<typeof buildServerGraph>>): boolean {
		const appFile = path.join(this.outdir, FIXED_SERVER_GRAPH_ENTRY_FILES.app!);
		const app = graph.buildResult.outputs.find((output) => output.path === appFile);
		return app?.content !== undefined && fileSystem.readFileSync(appFile).toString() !== app.content;
	}

	private publishGraph(graph: Awaited<ReturnType<typeof buildServerGraph>>): void {
		this.modules = { ...graph.modules };
		this.chunks = new Map(graph.chunks);
		this.sharedModules = graph.sharedModules;
		this.viewImporters = graph.viewImporters;
		this.virtualModules.clear();
		this.registerClosures(graph.buildResult, Object.keys(graph.modules));
		const entry = path.resolve(this.options.serverEntryPath);
		this.entryClosure = new Set([entry, ...(this.closures.get(this.sourceKey(entry)) ?? [])]);
	}

	/**
	 * Records the source closure of each module the graph serves under `server-route-module`, which the Project
	 * Watcher reads to tell what an edit invalidates.
	 *
	 * @remarks
	 * The closure of every module a build emitted is kept, since a build that adds entries reuses modules from their
	 * files: its closures end at those files, and the closure of each reused module completes them. Only the modules
	 * the graph serves, the ones `importModule` is asked for (`served`, relative to the app root), are registered, as
	 * the per-route builds registered them.
	 */
	private registerClosures(buildResult: BuildSuccess, served: Iterable<string>): void {
		for (const [id, plugin] of Object.entries(buildResult.dependencyGraph.virtualModules ?? {})) {
			this.virtualModules.set(id, plugin);
		}
		const sourceByFile = new Map([...this.chunks].map(([source, file]) => [path.join(this.outdir, file), source]));
		for (const [entry, closure] of Object.entries(buildResult.dependencyGraph.entrypoints)) {
			if (entry.startsWith('\0')) continue;
			const files = new Set<string>();
			for (const file of closure) {
				if (this.virtualModules.has(file)) {
					files.add(file);
					continue;
				}
				if (file.startsWith('\0') || file.includes('/node_modules/')) continue;
				if (path.isAbsolute(file)) {
					files.add(file);
					continue;
				}
				const reused = sourceByFile.get(path.resolve(this.outdir, file));
				if (!reused) continue;
				files.add(reused);
				for (const inner of this.closures.get(reused) ?? []) files.add(inner);
			}
			this.closures.set(this.sourceKey(entry), [...files]);
		}
		const index = requireAppRuntime(this.appConfig).buildInputIndex;
		for (const source of served) {
			const file = path.resolve(this.appConfig.rootDir, source);
			const closure = this.closures.get(this.sourceKey(file));
			if (closure) {
				index.register(
					{ consumer: 'server-route-module', key: file },
					closure.filter((source) => !source.startsWith('\0')),
				);
			}
		}
	}

	/**
	 * Records the modules a route reaches through a reused module that imports a View Reference, and restarts the
	 * child, whose next start builds them shared.
	 */
	private requestSharedModulesRestart(modules: ReadonlySet<string>, route: string): never {
		this.sharedModules = new Map([
			...this.sharedModules,
			...[...modules].map((module) => [module, route] as const),
		]);
		this.writeSharedModules();
		const names = [...modules].map((module) => this.relative(module)).join(', ');
		this.onRestart?.(`${this.relative(route)} reaches ${names}, which app.ts imports`);
		throw new HttpError(
			503,
			`${this.relative(route)} reaches ${names}, which app.ts imports too, so ${names} now imports the real view. The dev server is restarting; reload the page.`,
		);
	}

	/**
	 * The shared modules a previous dev start recorded.
	 *
	 * @remarks
	 * A cache: an entry for a module that no longer exists is dropped here, and {@link buildServerGraph} ignores one
	 * the server entry's graph no longer holds. After the start, {@link writeSharedModules} keeps only the modules
	 * that still import a view. A missing or unreadable file only costs the restart that finds the modules again.
	 */
	private readSharedModules(): Map<string, string> {
		try {
			const file = JSON.parse(fileSystem.readFileSync(this.sharedModulesFile).toString()) as SharedModulesFile;
			if (file.version !== 1) return new Map();
			return new Map(
				Object.entries(file.modules)
					.map(([module, route]) => [
						path.resolve(this.appConfig.rootDir, module),
						path.resolve(this.appConfig.rootDir, route),
					])
					.filter(([module]) => fileSystem.exists(module!))
					.map(([module, route]) => [fileSystem.realpath(module!), route!] as const),
			);
		} catch {
			return new Map();
		}
	}

	private writeSharedModules(): void {
		const modules = [...this.sharedModules].filter(([module]) => this.viewImporters.has(module));
		if (modules.length === 0) {
			if (fileSystem.exists(this.sharedModulesFile)) fileSystem.remove(this.sharedModulesFile);
			return;
		}
		const file: SharedModulesFile = {
			version: 1,
			modules: Object.fromEntries(
				modules.map(([module, route]) => [this.relative(module), this.relative(route)]),
			),
		};
		fileSystem.write(this.sharedModulesFile, `${JSON.stringify(file, null, '\t')}\n`);
	}

	private relative(file: string): string {
		return toRootRelativePath(this.appConfig.rootDir, file);
	}
}
