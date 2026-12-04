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
 * rebuilds the dirty files' importer cone, every module whose closure holds one, with every other module imported
 * from its file as when a route is added, then swaps the map; an import of any other module is served at once, so an
 * edit only the browser reads rebuilds nothing. A module outside the cone is not built again and keeps its file, and
 * so its instance; an edited module and every module that imports it get new files. A rebuild that fails keeps the
 * last good map and reports the error to the browser, and the next import of a module that reads the edit rebuilds
 * again. A request imports from the map current at the time of the import.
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
	/** Each module the graph serves, the ones `importModule` is asked for, by source key, with its absolute path. */
	private readonly served = new Map<string, string>();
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
		this.sharedModules = graph.sharedModules;
		this.viewImporters = graph.viewImporters;
		this.chunks = new Map(graph.chunks);
		this.record(graph, new Map());
		const entry = path.resolve(this.options.serverEntryPath);
		this.entryClosure = new Set([entry, ...(this.closures.get(this.sourceKey(entry)) ?? [])]);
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
		const added = await this.buildEntries(entryPaths, this.chunks);
		for (const [source, file] of added.chunks) this.chunks.set(source, file);
		this.record(added, hashes);
	}

	/**
	 * Builds `entryPaths` with every module of `reuse` imported from its file, the build that adds a route and the one
	 * that rebuilds an importer cone.
	 *
	 * @remarks
	 * A route that reaches a module of `app.ts`'s graph that imports a view, and is not built shared, restarts the
	 * child (X1, {@link requestSharedModulesRestart}).
	 */
	private async buildEntries(
		entryPaths: string[],
		reuse: ReadonlyMap<string, string>,
	): Promise<Awaited<ReturnType<typeof buildServerGraphEntries>>> {
		const reached = new Set<string>();
		const built = await buildServerGraphEntries(this.appConfig, {
			entryPaths,
			outdir: this.outdir,
			serverEntryPath: this.options.serverEntryPath,
			reuseModules: reuse,
			sourceConfig: this.options.sourceConfig,
			ssrScriptEntries: true,
			onReusedModule: (file) => {
				if (this.viewImporters.has(file) && !this.sharedModules.has(file)) reached.add(file);
			},
		});
		if (reached.size > 0) this.requestSharedModulesRestart(reached, entryPaths[0]!);
		return built;
	}

	/**
	 * Rebuilds the importer cone of the `dirty` files and swaps it into the map.
	 *
	 * @remarks
	 * The served modules of the cone that still exist are the build's entries, and every module outside it is reused
	 * from its file, so a module the cone build does not reach again leaves the graph. Every file is content-hashed,
	 * so a reader of the current map never sees a file change under it. `app.mjs` cannot be swapped: a cone that
	 * reaches `app.ts`, as an edit the Project Watcher did not see restarting would, restarts the child instead.
	 */
	private async rebuildGraph(dirty: ReadonlySet<string>): Promise<void> {
		const cone = this.importerCone(dirty);
		if (cone.has(this.sourceKey(this.options.serverEntryPath))) {
			this.onRestart?.(this.relative(this.options.serverEntryPath));
			return;
		}
		const entryPaths = [...cone].flatMap((key) => {
			const served = this.served.get(key);
			return served && fileSystem.exists(served) ? [served] : [];
		});
		const reuse = new Map([...this.chunks].filter(([source]) => !cone.has(source)));
		const hashes = this.hashSources(entryPaths);
		let rebuilt: Awaited<ReturnType<typeof buildServerGraphEntries>> | undefined;
		try {
			if (entryPaths.length > 0) rebuilt = await this.buildEntries(entryPaths, reuse);
		} catch (error) {
			if (error instanceof HttpError) throw error;
			const message = error instanceof Error ? error.message : String(error);
			appLogger.error(message);
			requireAppRuntime(this.appConfig).hmr?.reportBuildError(this.options.serverEntryPath, message);
			for (const file of dirty) this.dirty.add(file);
			return;
		}
		for (const key of cone) {
			this.closures.delete(key);
			this.builtHashes.delete(key);
			const served = this.served.get(key);
			if (served) delete this.modules[this.relative(served)];
			this.served.delete(key);
		}
		this.chunks = new Map([...reuse, ...(rebuilt?.chunks ?? [])]);
		if (rebuilt) this.record(rebuilt, hashes);
	}

	/** The modules the graph holds whose source closure holds a file of `dirty`, by source key. */
	private importerCone(dirty: ReadonlySet<string>): Set<string> {
		const cone = new Set<string>();
		for (const [module, closure] of this.closures) {
			if (closure.some((file) => dirty.has(file))) cone.add(module);
		}
		return cone;
	}

	/**
	 * Adds the modules a build served to the map, with the content hash of each one's source when the build read it.
	 *
	 * @remarks
	 * {@link chunks} must already hold the build's emitted modules, which {@link registerClosures} reads.
	 */
	private record(
		built: { modules: Record<string, string>; buildResult: BuildSuccess },
		hashes: ReadonlyMap<string, string>,
	): void {
		for (const [key, hash] of hashes) this.builtHashes.set(key, hash);
		Object.assign(this.modules, built.modules);
		for (const source of Object.keys(built.modules)) {
			const file = path.resolve(this.appConfig.rootDir, source);
			this.served.set(this.sourceKey(file), file);
		}
		this.registerClosures(built.buildResult, Object.keys(built.modules));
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
