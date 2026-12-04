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

/** The error each entry of a build that failed got, by absolute path; the entry keeps its last good file or none. */
type BuildOutcome = { errors: ReadonlyMap<string, unknown> };

type BuiltEntries = Awaited<ReturnType<typeof buildServerGraphEntries>>;

/**
 * The key a closure holds for the modules a plugin provides, a `\0` virtual module or an id its `onResolve`
 * resolved, so {@link DevServerGraph.markPluginModulesStale} reaches their importers through the same index as a file.
 */
const pluginKey = (plugin: string): string => `\0plugin:${plugin}`;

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
 * (`buildServerGraphEntries`), so the process keeps one instance of each module and writes only new ones. A module
 * the graph holds is served from its file when it is imported directly, not built again as an entry.
 *
 * An edit marks stale every module whose closure holds the file ({@link markDirty}). An import of a stale module
 * rebuilds on request what it reaches: the build takes the module as its entry and imports every module that is not
 * stale from its file, so it builds the module and the stale modules it imports, once, and a later request reuses
 * them. Other stale modules wait for their own first request, and an import of a module that is not stale is served
 * at once. Concurrent requests share one build in flight. A module that is not stale is never built again and keeps
 * its file, and so its instance; an edited module and every module that imports it get new files. A module a build
 * emitted from sources older than an edit to a file of its closure is stale as soon as it is recorded, so a save
 * during a build is never lost. A rebuild that fails keeps the last good file of each module it was asked for and
 * reports the error to the browser, and the next import of the module builds again. A request imports from the map
 * current at the time of the import.
 *
 * `app.mjs` is never swapped: the runtime ran it as the main module. The Project Watcher restarts the child for an
 * edit to a file of `app.ts`'s graph ({@link restartsOn}), and so does a route that reaches a module of that graph
 * that imports a view as a View Reference (X1): one module cannot import both the reference and the view, so it must
 * import the real view, which `app.ts` would only see after a restart. Such modules are recorded in
 * `<workDir>/server-graph-shared-modules.json` ({@link DEV_SHARED_MODULES_FILE}), which the next start reads. Once a
 * restart is asked for, every import answers 503 until the child exits.
 */
export class DevServerGraph {
	private readonly appConfig: EcoPagesAppConfig;
	private readonly options: DevServerGraphOptions;
	/** Each served module's source, relative to the app root, with its file, relative to the output directory. */
	private readonly modules: Record<string, string> = {};
	/** Each emitted module, by source key, with its current file relative to the output directory. */
	private readonly chunks = new Map<string, string>();
	/** The source of each current file in {@link chunks}, by absolute path, which a reused module's closure leaf names. */
	private readonly sourceByFile = new Map<string, string>();
	/** Each module the graph serves, the ones `importModule` is asked for, by source key, with its absolute path. */
	private readonly served = new Map<string, string>();
	private sharedModules: ReadonlyMap<string, string> = new Map();
	private viewImporters: ReadonlySet<string> = new Set();
	/** The source keys of `app.ts` and its closure. */
	private entryClosure: ReadonlySet<string> = new Set();
	/**
	 * The source closure of each emitted module, by source key: the files it reads, and a {@link pluginKey} for each
	 * plugin that provides a module it imports.
	 */
	private readonly closures = new Map<string, readonly string[]>();
	/** The modules whose closure holds each file or plugin key, so an edit reaches its importer cone directly. */
	private readonly readers = new Map<string, Set<string>>();
	/** Each file or plugin key an edit marked, with the number of its last mark. */
	private readonly editedAt = new Map<string, number>();
	/** The modules an edit made stale since their last build, by source key. */
	private readonly stale = new Set<string>();
	/** The number of the last mark {@link markStale} made. */
	private marks = 0;
	/** The content hash of each served module's own source when the graph last built it, by source key. */
	private readonly builtHashes = new Map<string, string>();
	/** Builds run one at a time, in the order they were asked for. */
	private queue: Promise<unknown> = Promise.resolve();
	/** The modules requested since the build in flight started, which the next build takes as its entries. */
	private requested = new Set<string>();
	private nextBuild: Promise<BuildOutcome> | undefined;
	/** Why the child restarts, once a restart was asked for. */
	private restarting: string | undefined;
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

	private get appKey(): string {
		return this.sourceKey(this.options.serverEntryPath);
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
		this.record(graph, new Map(), 0);
		this.entryClosure = new Set([this.appKey, ...(this.closures.get(this.appKey) ?? [])]);
		this.writeSharedModules();
	}

	/**
	 * Whether an edit to `filePath` restarts the dev child: it is a module of `app.ts`'s static graph, so the edit
	 * changes `app.mjs`, which the runtime ran as the main module.
	 */
	restartsOn(filePath: string): boolean {
		return this.entryClosure.has(this.sourceKey(filePath));
	}

	/**
	 * Marks stale every module that reads one of the edited `files`; the next import of each rebuilds it, or, under
	 * `dev:watch`, the child restarts.
	 *
	 * @remarks
	 * A file whose content is the one the graph last built a served module from is skipped: a Page saved and
	 * requested before the Project Watcher reported it was already rebuilt ({@link markOwnSourceEdit}).
	 */
	markDirty(files: readonly string[]): void {
		const keys = files.map((file) => this.sourceKey(file)).filter((key) => !this.builtFromCurrentSource(key));
		if (keys.length === 0) return;
		if (this.options.restartOnChange) {
			this.requestRestart(`${keys.map((key) => this.relative(key)).join(', ')} changed`);
			return;
		}
		this.markStale(keys);
	}

	/**
	 * Marks stale the modules that import a module one of `plugins` provides, after the Processor that contributed
	 * them changed its data.
	 *
	 * @remarks
	 * Such a module reads the Processor's data, not a file a route's closure holds: `ecopages:images` is a virtual
	 * module that exports a snapshot of it, and a content collection's `/server` module resolves to the artifact the
	 * Processor compiled, whose name changes with the entries. A rebuild resolves and loads them again.
	 */
	markPluginModulesStale(plugins: readonly string[]): void {
		const keys = plugins.map(pluginKey).filter((key) => (this.readers.get(key)?.size ?? 0) > 0);
		if (keys.length === 0) return;
		if (this.options.restartOnChange) {
			this.requestRestart(`the data of ${plugins.join(', ')} changed`);
			return;
		}
		this.markStale(keys);
	}

	/**
	 * Imports the module the graph emitted for `filePath`, building it first on its first import or when it is stale.
	 */
	async importModule<T>(filePath: string): Promise<T> {
		if (this.restarting !== undefined) throw this.restartError(this.restarting);
		const entry = path.resolve(filePath);
		const key = this.sourceKey(entry);
		this.markOwnSourceEdit(key);
		if (!this.fileOf(entry) && !this.stale.has(key) && this.chunks.has(key)) this.serveHeldModule(entry, key);
		if (!this.fileOf(entry) || this.stale.has(key)) {
			this.restartIfAppIsStale();
			const error = (await this.requestBuild(entry)).errors.get(entry);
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
	 * Serves a module a build emitted as another module's import, such as an `ssr: true` script a Page reached, from
	 * its file, so importing it directly does not build a second instance of it.
	 */
	private serveHeldModule(entry: string, key: string): void {
		const file = this.chunks.get(key);
		if (!file) return;
		this.modules[this.relative(entry)] = file;
		this.served.set(key, entry);
		if (fileSystem.exists(key)) this.builtHashes.set(key, fileSystem.hash(key));
		this.registerServed(key, entry);
	}

	/** Whether the source of `key` is the content the graph last built a served module from. */
	private builtFromCurrentSource(key: string): boolean {
		const built = this.builtHashes.get(key);
		return built !== undefined && fileSystem.exists(key) && fileSystem.hash(key) === built;
	}

	/**
	 * Marks the module of `key` stale when its own source no longer matches the content it was built from.
	 *
	 * @remarks
	 * So a save of a Page is served on the next request even before the Project Watcher reports it, as it was before
	 * the dev graph. The files it imports are covered by the watcher alone.
	 */
	private markOwnSourceEdit(key: string): void {
		if (this.builtHashes.has(key) && fileSystem.exists(key) && !this.builtFromCurrentSource(key)) {
			this.markStale([key]);
		}
	}

	/** Marks each of `keys` edited now, and stale every module that reads one. */
	private markStale(keys: readonly string[]): void {
		const mark = ++this.marks;
		for (const key of keys) {
			this.editedAt.set(key, mark);
			for (const module of this.readers.get(key) ?? []) this.stale.add(module);
		}
	}

	/**
	 * Restarts the child, answering 503, once a module of `app.ts`'s graph is stale.
	 *
	 * @remarks
	 * `app.mjs` ran as the main module, so its graph cannot be swapped, and a build that rebuilt one of its modules
	 * would give routes a second instance of it. The Project Watcher restarts the child for such an edit
	 * ({@link restartsOn}); this covers the edits it does not see, a module a Processor provides and a save it has not
	 * reported yet. It runs when a request arrives and again when its build starts, since the module can go stale
	 * while the request waits for the build before it.
	 */
	private restartIfAppIsStale(): void {
		if (!this.stale.has(this.appKey)) return;
		const reason = `A module ${this.relative(this.appKey)} imports changed.`;
		this.requestRestart(reason);
		throw this.restartError(reason);
	}

	/** Asks for one restart; later reasons are dropped, since the child exits once. */
	private requestRestart(reason: string): void {
		if (this.restarting !== undefined) return;
		this.restarting = reason;
		this.onRestart?.(reason);
	}

	private restartError(reason: string): HttpError {
		return new HttpError(503, `${reason} The dev server is restarting; reload the page.`);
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
			if (this.restarting !== undefined) throw this.restartError(this.restarting);
			this.restartIfAppIsStale();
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
	 * reuses it. A stale entry whose source is gone leaves the map. When a build of several entries fails, each is
	 * built again on its own, so one route that does not build fails alone and its error names it.
	 */
	private async build(entries: string[]): Promise<BuildOutcome> {
		for (const entry of entries.filter((entry) => !fileSystem.exists(entry))) this.forget(this.sourceKey(entry));
		const entryPaths = entries.filter((entry) => fileSystem.exists(entry));
		if (entryPaths.length === 0) return { errors: new Map() };
		const together = await this.buildOnce(entryPaths);
		if (together === undefined) return { errors: new Map() };
		if (entryPaths.length === 1) {
			this.reportBuildError(entryPaths[0] as string, together);
			return { errors: new Map([[entryPaths[0] as string, together]]) };
		}
		const errors = new Map<string, unknown>();
		for (const entry of entryPaths) {
			const error = await this.buildOnce([entry]);
			if (error === undefined) continue;
			this.reportBuildError(entry, error);
			errors.set(entry, error);
		}
		return { errors };
	}

	/** Builds `entryPaths` together and records the result, or returns the error the build failed with. */
	private async buildOnce(entryPaths: string[]): Promise<unknown> {
		const snapshot = this.marks;
		const reuse =
			this.stale.size === 0
				? this.chunks
				: new Map([...this.chunks].filter(([source]) => !this.stale.has(source)));
		const hashes = this.hashSources(entryPaths);
		let built: BuiltEntries;
		try {
			built = await this.buildEntries(entryPaths, reuse);
		} catch (error) {
			if (error instanceof HttpError) throw error;
			return error ?? new Error(`The dev server graph could not build ${entryPaths.join(', ')}.`);
		}
		for (const [source, file] of built.chunks) {
			this.addChunk(source, file);
			const served = this.served.get(source);
			if (served) this.modules[this.relative(served)] = file;
		}
		this.record(built, hashes, snapshot);
		return undefined;
	}

	/** Logs the error a held module's rebuild failed with and sends it to the browser overlay under the module. */
	private reportBuildError(entry: string, error: unknown): void {
		if (!this.fileOf(entry)) return;
		const message = error instanceof Error ? error.message : String(error);
		appLogger.error(message);
		requireAppRuntime(this.appConfig).hmr?.reportBuildError(entry, message);
	}

	private addChunk(source: string, file: string): void {
		const previous = this.chunks.get(source);
		if (previous !== undefined && previous !== file) this.sourceByFile.delete(path.join(this.outdir, previous));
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
		const file = this.chunks.get(key);
		if (file !== undefined) this.sourceByFile.delete(path.join(this.outdir, file));
		this.chunks.delete(key);
		this.setClosure(key, []);
		this.closures.delete(key);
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

	/**
	 * The key of a source file in {@link closures} and {@link readers}: its real path, or a virtual module's id.
	 *
	 * @remarks
	 * A deleted file has no real path, so its folder's is used, which keeps the key the build recorded under a
	 * symlinked root.
	 */
	private sourceKey(file: string): string {
		if (file.startsWith('\0')) return file;
		const resolved = path.resolve(file);
		if (fileSystem.exists(resolved)) return fileSystem.realpath(resolved);
		const folder = path.dirname(resolved);
		return fileSystem.exists(folder) ? path.join(fileSystem.realpath(folder), path.basename(resolved)) : resolved;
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
	private async buildEntries(entryPaths: string[], reuse: ReadonlyMap<string, string>): Promise<BuiltEntries> {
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
		if (reached.size > 0) this.requestSharedModulesRestart(reached, entryPaths);
		return built;
	}

	/**
	 * Adds the modules a build served to the map, with the content hash of each one's source when the build read it.
	 *
	 * @remarks
	 * {@link chunks} must already hold the build's emitted modules, which {@link registerClosures} reads. `snapshot` is
	 * the number of the last mark when the build read its sources.
	 */
	private record(
		built: { modules: Record<string, string>; buildResult: BuildSuccess },
		hashes: ReadonlyMap<string, string>,
		snapshot: number,
	): void {
		for (const [key, hash] of hashes) this.builtHashes.set(key, hash);
		Object.assign(this.modules, built.modules);
		for (const source of Object.keys(built.modules)) {
			const file = path.resolve(this.appConfig.rootDir, source);
			this.served.set(this.sourceKey(file), file);
		}
		this.registerClosures(built.buildResult, snapshot);
		for (const source of Object.keys(built.modules)) {
			const file = path.resolve(this.appConfig.rootDir, source);
			this.registerServed(this.sourceKey(file), file);
		}
	}

	/**
	 * Records the source closure of each module a build emitted, and whether it is stale.
	 *
	 * @remarks
	 * A build that reuses modules from their files records closures that end at those files (`./name-hash.mjs`), and
	 * the closure of each reused module completes them. A module whose closure holds a file marked after `snapshot`
	 * read a source older than the edit, so it stays stale.
	 */
	private registerClosures(buildResult: BuildSuccess, snapshot: number): void {
		const pluginModules = buildResult.dependencyGraph.pluginModules ?? {};
		for (const [entry, closure] of Object.entries(buildResult.dependencyGraph.entrypoints)) {
			if (entry.startsWith('\0')) continue;
			const files = new Set<string>();
			for (const file of closure) {
				const plugin = pluginModules[file];
				if (plugin !== undefined) files.add(pluginKey(plugin));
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
			const key = this.sourceKey(entry);
			this.setClosure(key, [...files]);
			if ([...files].some((file) => (this.editedAt.get(file) ?? 0) > snapshot)) this.stale.add(key);
			else this.stale.delete(key);
		}
	}

	private setClosure(key: string, closure: readonly string[]): void {
		for (const file of this.closures.get(key) ?? []) this.readers.get(file)?.delete(key);
		for (const file of closure) {
			const readers = this.readers.get(file) ?? new Set<string>();
			readers.add(key);
			this.readers.set(file, readers);
		}
		this.closures.set(key, closure);
	}

	/**
	 * Registers a served module's closure under `server-route-module`, which the Project Watcher reads to tell what an
	 * edit invalidates, as the per-route builds registered it.
	 */
	private registerServed(key: string, file: string): void {
		const closure = this.closures.get(key);
		if (!closure) return;
		requireAppRuntime(this.appConfig).buildInputIndex.register(
			{ consumer: 'server-route-module', key: file },
			closure.filter((source) => !source.startsWith('\0')),
		);
	}

	/**
	 * Records the modules a route reaches through a reused module that imports a View Reference, and restarts the
	 * child, whose next start builds them shared.
	 */
	private requestSharedModulesRestart(modules: ReadonlySet<string>, routes: readonly string[]): never {
		const route = routes.map((entry) => this.relative(entry)).join(', ');
		this.sharedModules = new Map([
			...this.sharedModules,
			...[...modules].map((module) => [module, routes[0] ?? module] as const),
		]);
		this.writeSharedModules();
		const names = [...modules].map((module) => this.relative(module)).join(', ');
		const reason = `${route} reaches ${names}, which app.ts imports too, so ${names} now imports the real view.`;
		this.requestRestart(reason);
		throw this.restartError(reason);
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
		let file: SharedModulesFile;
		try {
			file = JSON.parse(fileSystem.readFileSync(this.sharedModulesFile).toString()) as SharedModulesFile;
		} catch {
			return new Map();
		}
		if (file?.version !== 1 || typeof file.modules !== 'object' || file.modules === null) return new Map();
		const shared = new Map<string, string>();
		for (const [module, route] of Object.entries(file.modules)) {
			const modulePath = path.resolve(this.appConfig.rootDir, module);
			if (typeof route !== 'string' || !fileSystem.exists(modulePath)) continue;
			shared.set(fileSystem.realpath(modulePath), path.resolve(this.appConfig.rootDir, route));
		}
		return shared;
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
