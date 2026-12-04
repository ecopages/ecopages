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

/** A build that failed reports its error to each module it was asked for, which keeps its last good file or none. */
type BuildOutcome = { error?: unknown };

export type DevServerGraphOptions = {
	/** The folder the graph is written to, one per dev process. */
	outdir: string;
	/** The server entry, `app.ts`. */
	serverEntryPath: string;
	/** The source config the CLI resolved, which the graph records. */
	sourceConfig: string;
	/** Whether every change that marks a module stale restarts the dev child, as `ecopages dev:watch` does. */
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
 * An edit marks stale every module whose closure holds the file ({@link markDirty}). An import of a stale module
 * rebuilds on request what it reaches: the build takes the module as its entry and imports every module that is not
 * stale from its file, so it builds the module and the stale modules it imports, once, and a later request reuses
 * them. Other stale modules wait for their own first request, and an import of a module that is not stale is served
 * at once. Concurrent requests share one build in flight. A module that is not stale is never built again and keeps
 * its file, and so its instance; an edited module and every module that imports it get new files. A rebuild that
 * fails keeps the last good map and reports the error to the browser, and the next import of the module builds again.
 * A request imports from the map current at the time of the import.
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
	private readonly chunks = new Map<string, string>();
	/** The source of each file in {@link chunks}, by absolute path, which a reused module's closure leaf names. */
	private readonly sourceByFile = new Map<string, string>();
	/** Each module the graph serves, the ones `importModule` is asked for, by source key, with its absolute path. */
	private readonly served = new Map<string, string>();
	private sharedModules: ReadonlyMap<string, string> = new Map();
	private viewImporters: ReadonlySet<string> = new Set();
	private entryClosure: ReadonlySet<string> = new Set();
	/** Each module the graph holds that a plugin provides, a `\0` virtual module or one it resolved, with the plugin. */
	private readonly pluginModules = new Map<string, string>();
	/** The source closure of each module a build emitted, by real source path, with the virtual modules it holds. */
	private readonly closures = new Map<string, readonly string[]>();
	/**
	 * Each module an edit made stale, by source key, with the count of {@link markStale} calls at the time, so a build
	 * clears only the marks made before it read the sources.
	 */
	private readonly stale = new Map<string, number>();
	private marks = 0;
	/** The content hash of each served module's own source when the graph last built it, by source key. */
	private readonly builtHashes = new Map<string, string>();
	/** Builds run one at a time, in the order they were asked for. */
	private queue: Promise<unknown> = Promise.resolve();
	/** The modules requested since the build in flight started, which the next build takes as its entries. */
	private requested = new Set<string>();
	private nextBuild: Promise<BuildOutcome> | undefined;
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
		for (const [source, file] of graph.chunks) this.addChunk(source, file);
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
	 * Marks stale every module that reads one of the edited `files`; the next import of each rebuilds it, or, under
	 * `dev:watch`, the child restarts.
	 */
	markDirty(files: readonly string[]): void {
		if (files.length === 0) return;
		if (this.options.restartOnChange) {
			this.onRestart?.(`${files.map((file) => this.relative(file)).join(', ')} changed`);
			return;
		}
		this.markStale(new Set(files.map((file) => this.sourceKey(file))));
	}

	/** Marks stale every module whose closure holds a source key of `keys`. */
	private markStale(keys: ReadonlySet<string>): void {
		const mark = ++this.marks;
		for (const [module, closure] of this.closures) {
			if (closure.some((file) => keys.has(file))) this.stale.set(module, mark);
		}
	}

	/**
	 * Marks stale the modules that import a module one of `plugins` provides, after the Processor that contributed
	 * them handled a change.
	 *
	 * @remarks
	 * Such a module reads the Processor's data, not a file a route's closure holds: `ecopages:images` is a virtual
	 * module that exports a snapshot of it, and a content collection's `/server` module resolves to the artifact the
	 * Processor compiled, whose name changes with the entries. A rebuild resolves and loads them again.
	 */
	markPluginModulesStale(plugins: readonly string[]): void {
		const ids = [...this.pluginModules].filter(([, plugin]) => plugins.includes(plugin)).map(([id]) => id);
		this.markDirty(ids);
	}

	/**
	 * Imports the module the graph emitted for `filePath`, building it first on its first import or when it is stale.
	 */
	async importModule<T>(filePath: string): Promise<T> {
		const entry = path.resolve(filePath);
		this.markOwnSourceEdit(entry);
		if (!this.fileOf(entry) || this.stale.has(this.sourceKey(entry))) {
			this.restartIfAppIsStale();
			const { error } = await this.requestBuild(entry);
			if (!this.fileOf(entry) && error !== undefined) throw error;
		}
		const file = this.fileOf(entry);
		if (!file) throw new Error(`The dev server graph has no module for ${this.relative(entry)}.`);
		return await importEmittedServerModule<T>(this.appConfig, filePath, path.join(this.outdir, file));
	}

	private fileOf(filePath: string): string | undefined {
		return this.modules[toRootRelativePath(this.appConfig.rootDir, path.resolve(filePath))];
	}

	/**
	 * Marks the module of `entry` stale when its own source no longer matches the content it was built from.
	 *
	 * @remarks
	 * So a save of a Page is served on the next request even before the Project Watcher reports it, as it was before
	 * the dev graph. The files it imports are covered by the watcher alone.
	 */
	private markOwnSourceEdit(entry: string): void {
		const key = this.sourceKey(entry);
		const built = this.builtHashes.get(key);
		if (built !== undefined && fileSystem.exists(key) && fileSystem.hash(key) !== built)
			this.markStale(new Set([key]));
	}

	/**
	 * Restarts the child, answering 503, once a module of `app.ts`'s graph is stale.
	 *
	 * @remarks
	 * `app.mjs` ran as the main module, so its graph cannot be swapped, and a build that rebuilt one of its modules
	 * would give routes a second instance of it. The Project Watcher restarts the child for such an edit
	 * ({@link restartsOn}); this covers the edits it does not see, a module a Processor provides and a save it has not
	 * reported yet.
	 */
	private restartIfAppIsStale(): void {
		if (!this.stale.has(this.sourceKey(this.options.serverEntryPath))) return;
		const app = this.relative(this.options.serverEntryPath);
		this.onRestart?.(`a module ${app} imports changed`);
		throw new HttpError(503, `A module ${app} imports changed. The dev server is restarting; reload the page.`);
	}

	/**
	 * Adds `entry` to the next build; the requests made while a build runs join the one after it, so concurrent
	 * requests share one build in flight, and a module one request rebuilt is reused by the next.
	 */
	private requestBuild(entry: string): Promise<BuildOutcome> {
		this.requested.add(entry);
		this.nextBuild ??= this.enqueue(() => {
			this.nextBuild = undefined;
			const entries = [...this.requested].filter(
				(requested) => !this.fileOf(requested) || this.stale.has(this.sourceKey(requested)),
			);
			this.requested = new Set();
			return this.build(entries);
		});
		return this.nextBuild;
	}

	/**
	 * Builds `entries` with every module that is not stale imported from its file, then swaps what it built into the
	 * map.
	 *
	 * @remarks
	 * The build emits each entry and every stale module it reaches, so each of those is built once and a later build
	 * reuses it. A stale entry whose source is gone leaves the map. A build that fails changes nothing: a module it was
	 * asked to rebuild keeps its last good file and stays stale, and the error goes to the browser overlay.
	 */
	private async build(entries: string[]): Promise<BuildOutcome> {
		for (const entry of entries.filter((entry) => !fileSystem.exists(entry))) this.forget(this.sourceKey(entry));
		const entryPaths = entries.filter((entry) => fileSystem.exists(entry));
		if (entryPaths.length === 0) return {};
		const marks = this.marks;
		const reuse =
			this.stale.size === 0
				? this.chunks
				: new Map([...this.chunks].filter(([source]) => !this.stale.has(source)));
		const hashes = this.hashSources(entryPaths);
		let built: Awaited<ReturnType<typeof buildServerGraphEntries>>;
		try {
			built = await this.buildEntries(entryPaths, reuse);
		} catch (error) {
			if (error instanceof HttpError) throw error;
			if (entryPaths.some((entry) => this.fileOf(entry))) {
				const message = error instanceof Error ? error.message : String(error);
				appLogger.error(message);
				requireAppRuntime(this.appConfig).hmr?.reportBuildError(this.options.serverEntryPath, message);
			}
			return { error };
		}
		for (const [source, file] of built.chunks) {
			this.addChunk(source, file);
			if ((this.stale.get(source) ?? 0) <= marks) this.stale.delete(source);
			const served = this.served.get(source);
			if (served) this.modules[this.relative(served)] = file;
		}
		this.record(built, hashes);
		return {};
	}

	private addChunk(source: string, file: string): void {
		this.chunks.set(source, file);
		this.sourceByFile.set(path.join(this.outdir, file), source);
	}

	/** Drops a module whose source is gone from the map. */
	private forget(key: string): void {
		const served = this.served.get(key);
		if (served) delete this.modules[this.relative(served)];
		this.served.delete(key);
		this.stale.delete(key);
		this.builtHashes.delete(key);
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

	/** The key of a source file in {@link closures} and {@link stale}: its real path, or a virtual module's id. */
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
	 * Builds `entryPaths` with every module of `reuse` imported from its file.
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
		for (const [id, plugin] of Object.entries(buildResult.dependencyGraph.pluginModules ?? {})) {
			this.pluginModules.set(id, plugin);
		}
		for (const [entry, closure] of Object.entries(buildResult.dependencyGraph.entrypoints)) {
			if (entry.startsWith('\0')) continue;
			const files = new Set<string>();
			for (const file of closure) {
				if (this.pluginModules.has(file)) {
					files.add(file);
					continue;
				}
				if (file.startsWith('\0') || file.includes('/node_modules/')) continue;
				if (path.isAbsolute(file)) {
					files.add(file);
					continue;
				}
				const reused = this.sourceByFile.get(path.resolve(this.outdir, file));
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
