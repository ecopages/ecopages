import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { appLogger } from '../../global/app-logger.ts';
import { requireAppRuntime, requireBuildRuntime } from '../../utils/app-runtime.ts';
import { toRootRelativePath } from '../../utils/root-relative-path.ts';
import { DevServerRestartError } from '../../errors/dev-server-restart-error.ts';
import { HttpError } from '../../errors/http-error.ts';
import { SourceKeys } from '../../utils/source-key.ts';
import { isViewModule } from './view-module.ts';
import type { BuildSuccess } from '../contracts/build-contracts.ts';
import { buildServerGraph, buildServerGraphEntries } from '../cache/pages-unified-graph-build.ts';
import { importEmittedServerModule } from './emitted-server-module.ts';

/**
 * The file a dev server keeps the modules of the server entry's graph a route reaches, which import real views (X1),
 * so the next dev start builds them shared from the start.
 */
export const DEV_SHARED_MODULES_FILE = 'server-graph-shared-modules.json';

/**
 * The shared-modules file, machine-local under `workDir`.
 *
 * @remarks
 * `packages` holds the folder of each package its keys name (`SourceKeys.packageFolders`): the next child reads the
 * file before its first build, when it has keyed no package, so without them it could not locate those keys.
 */
type SharedModulesFile = { version: 3; modules: Record<string, string>; packages: Record<string, string> };

type BuiltEntries = Awaited<ReturnType<typeof buildServerGraphEntries>>;

/**
 * The key a closure holds for the modules a plugin provides, a `\0` virtual module or an id its `onResolve`
 * resolved, so {@link DevServerGraph.markPluginModulesStale} finds their importers as it finds a file's.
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
 * request, every module its own file in one folder, named by its content and the build that wrote it.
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
 * at once. Builds run one at a time, one route each; concurrent requests for a route share its queued build. A module
 * that is not stale is never built again and keeps its file, and so its instance; an edited module and every module
 * that imports it get new files. A module a build emitted is stale as soon as it is recorded when a file of its new
 * closure was saved during the build, so a save during a build is never lost. A rebuild that fails keeps the
 * route's last good file and reports the error to the browser under the route, and the next import of the route
 * builds again. A request imports from the map current at the time of the import.
 *
 * `app.mjs` is never swapped: the runtime ran it as the main module. The Project Watcher asks the graph to restart the
 * child ({@link requestRestart}) for an edit to a file of `app.ts`'s graph ({@link restartsOn}), and so does a route that reaches a module of that graph
 * that imports a view as a View Reference (X1): one module cannot import both the reference and the view, so it must
 * import the real view, which `app.ts` would only see after a restart. Such modules are recorded in
 * `<workDir>/server-graph-shared-modules.json` ({@link DEV_SHARED_MODULES_FILE}), which the next start reads. Once a
 * restart is asked for, every import and every request ({@link restartResponse}) answers 503 until the child exits.
 */
export class DevServerGraph {
	private readonly appConfig: EcoPagesAppConfig;
	private readonly options: DevServerGraphOptions;
	/** Each served module's source, relative to the app root, with its file, relative to the output directory. */
	private readonly modules: Record<string, string> = {};
	/** Each emitted module, by source key, with its current file relative to the output directory. */
	private readonly chunks = new Map<string, string>();
	/** The emitted files made from CommonJS. A file name has its content's hash, so an entry stays true. */
	private readonly commonJsFiles = new Set<string>();
	/** The source of each current file in {@link chunks}, by absolute path, which a reused module's closure leaf names. */
	private readonly sourceByFile = new Map<string, string>();
	/** Each module the graph serves, the ones `importModule` is asked for, by source key, with its absolute path. */
	private readonly served = new Map<string, string>();
	private sharedModules: ReadonlyMap<string, string> = new Map();
	private viewImporters: ReadonlySet<string> = new Set();
	/** The source keys of `app.ts` and its closure. */
	private entryClosure: ReadonlySet<string> = new Set();
	/**
	 * The source keys of the views a module of `app.ts`'s graph imports, most as View References, which leave the
	 * view's file out of {@link entryClosure}.
	 */
	private entryViews: ReadonlySet<string> = new Set();
	/**
	 * The source closure of each emitted module, by source key: the files it reads, and a {@link pluginKey} for each
	 * plugin that provides a module it imports.
	 *
	 * @remarks
	 * An edit walks every closure. That costs about 0.07 ms at 1000 Pages of 20 files each, so no index from a file to
	 * its readers is kept.
	 */
	private readonly closures = new Map<string, readonly string[]>();
	/** The modules an edit made stale since their last build, by source key. */
	private readonly stale = new Set<string>();
	/** The files and plugin keys marked while the build in flight runs, which leave what it emits from them stale. */
	private editedDuringBuild: Set<string> | undefined;
	/** The content hash of each served module's own source when the graph last built it, by source key. */
	private readonly builtHashes = new Map<string, string>();
	/** How many builds ran after {@link start}. */
	private revision = 0;
	/** Builds run one at a time, in the order they were asked for. */
	private queue: Promise<unknown> = Promise.resolve();
	/** The build each route waits for, by absolute path, until it starts; a request made after that queues another. */
	private readonly queued = new Map<string, Promise<void>>();
	/** Why the child restarts, once a restart was asked for. */
	private restarting: string | undefined;
	private onRestart: ((reason: string) => void) | undefined;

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
		for (const file of graph.commonJsFiles) this.commonJsFiles.add(file);
		this.record(graph, new Map(), new Set());
		this.entryClosure = new Set([this.appKey, ...(this.closures.get(this.appKey) ?? [])]);
		this.entryViews = new Set([...graph.views].map((view) => this.sourceKey(view)));
		this.writeSharedModules();
	}

	/**
	 * Whether an edit to `filePath` restarts the dev child: it is a module of `app.ts`'s static graph, so the edit
	 * changes `app.mjs`, which the runtime ran as the main module, or it is a view `app.ts`'s graph imports that the
	 * edit made a plain module.
	 *
	 * @remarks
	 * `app.mjs` holds a View Reference in place of the view, which the edit leaves standing: only a new build of
	 * `app.ts` imports the module as itself. An edit that keeps the file a view, or deletes it, changes no import of
	 * `app.mjs`.
	 */
	restartsOn(filePath: string): boolean {
		const key = this.sourceKey(filePath);
		if (this.entryClosure.has(key)) return true;
		return (
			this.entryViews.has(key) &&
			fileSystem.exists(filePath) &&
			!isViewModule(filePath, fileSystem.readFileSync(filePath))
		);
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
	 * Such a module reads the Processor's data, not a file a route's closure holds: a virtual module may
	 * export a snapshot of it, and a content collection's `/server` module is a generated file that lists
	 * the entries. A rebuild resolves and loads them again.
	 */
	markPluginModulesStale(plugins: readonly string[]): void {
		const keys = plugins.map(pluginKey);
		if (this.readersOf(keys).length === 0) return;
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
		if (this.restarting !== undefined) throw new DevServerRestartError(this.restarting);
		const entry = path.resolve(filePath);
		const key = this.sourceKey(entry);
		this.markOwnSourceEdit(key);
		if (!this.fileOf(entry) && !this.stale.has(key) && this.chunks.has(key)) this.serveHeldModule(entry, key);
		if (!this.fileOf(entry) || this.stale.has(key)) {
			this.restartIfAppIsStale();
			await this.requestBuild(entry);
		}
		const file = this.fileOf(entry);
		if (!file) throw new Error(`The dev server graph has no module for ${this.relative(entry)}.`);
		return await importEmittedServerModule<T>(this.appConfig, this.moduleKey(entry), path.join(this.outdir, file));
	}

	private fileOf(filePath: string): string | undefined {
		const key = this.sourceKeys.find(path.resolve(filePath));
		return key === undefined ? undefined : this.modules[key];
	}

	/**
	 * Serves a module a build emitted as another module's import, such as an `ssr: true` script a Page reached, from
	 * its file, so importing it directly does not build a second instance of it.
	 */
	private serveHeldModule(entry: string, key: string): void {
		const file = this.chunks.get(key);
		if (!file) return;
		this.modules[this.moduleKey(entry)] = file;
		this.served.set(key, entry);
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

	/** Marks stale every module that reads one of `keys`, and what the build in flight emits from one. */
	private markStale(keys: readonly string[]): void {
		for (const key of keys) this.editedDuringBuild?.add(key);
		for (const module of this.readersOf(keys)) this.stale.add(module);
	}

	/** The modules whose closure holds one of `keys`. */
	private readersOf(keys: readonly string[]): string[] {
		const edited = new Set(keys);
		return [...this.closures].filter(([, closure]) => closure.some((file) => edited.has(file))).map(([key]) => key);
	}

	/**
	 * Restarts the child, answering 503, once a module of `app.ts`'s graph is stale.
	 *
	 * @remarks
	 * `app.mjs` ran as the main module, so its graph cannot be swapped, and a build that rebuilt one of its modules
	 * would give routes a second instance of it. The Project Watcher asks for the restart for such an edit
	 * ({@link restartsOn}); this covers the edits it does not see, a module a Processor provides and a save it has not
	 * reported yet. It runs when a request arrives and again when its build starts, since the module can go stale
	 * while the request waits for the build before it.
	 */
	private restartIfAppIsStale(): void {
		if (!this.stale.has(this.appKey)) return;
		const reason = `a module ${this.relative(this.appKey)} imports changed`;
		this.requestRestart(reason);
		throw new DevServerRestartError(reason);
	}

	/**
	 * Asks for one restart; later reasons are dropped, since the child exits once. Every import, and every request
	 * ({@link restartResponse}), answers 503 meanwhile.
	 */
	requestRestart(reason: string): void {
		if (this.restarting !== undefined) return;
		this.restarting = reason;
		this.onRestart?.(reason);
	}

	/**
	 * Sets how the dev child restarts, once the app's dev session runs.
	 *
	 * @remarks
	 * A restart asked for before that runs `handler` at once, so a request that was answered 503 is followed by the
	 * restart.
	 */
	setRestartHandler(handler: (reason: string) => void): void {
		this.onRestart = handler;
		if (this.restarting !== undefined) handler(this.restarting);
	}

	/** The answer to a request once a restart was asked for, or `undefined` while the graph serves. */
	restartResponse(): Response | undefined {
		if (this.restarting === undefined) return undefined;
		return new DevServerRestartError(this.restarting).toResponse();
	}

	/**
	 * Queues a build of `entry`, or joins the one queued for it that has not started; one that has started may have read
	 * the source before the edit this request follows, so a later request queues another.
	 */
	private requestBuild(entry: string): Promise<void> {
		let build = this.queued.get(entry);
		if (build) return build;
		build = this.enqueue(async () => {
			this.queued.delete(entry);
			if (this.restarting !== undefined) throw new DevServerRestartError(this.restarting);
			if (this.fileOf(entry) && !this.stale.has(this.sourceKey(entry))) return;
			this.restartIfAppIsStale();
			await this.build(entry);
		});
		this.queued.set(entry, build);
		return build;
	}

	/**
	 * Builds `entry` with every module that is not stale imported from its file, then swaps what it built into the map.
	 *
	 * @remarks
	 * The build emits the entry and every stale module it reaches, so each of those is built once and a later build
	 * reuses it. A stale entry whose source is gone leaves the map. A rebuild that fails keeps the entry's last good
	 * file and reports the error under it; a first build that fails throws.
	 */
	private async build(entry: string): Promise<void> {
		const key = this.sourceKey(entry);
		if (!fileSystem.exists(entry)) {
			this.forget(key);
			return;
		}
		const reuse =
			this.stale.size === 0
				? this.chunks
				: new Map([...this.chunks].filter(([source]) => !this.stale.has(source)));
		const hashes = this.hashSources(key);
		const edited = new Set<string>();
		this.editedDuringBuild = edited;
		const readSince = Date.now();
		let built: BuiltEntries;
		try {
			built = await this.buildEntries([entry], reuse);
		} catch (error) {
			if (error instanceof HttpError || !this.fileOf(entry)) throw error;
			const message = error instanceof Error ? error.message : String(error);
			appLogger.error(message);
			requireBuildRuntime(this.appConfig).hmr?.reportBuildError(entry, message);
			return;
		} finally {
			this.editedDuringBuild = undefined;
		}
		for (const [source, file] of built.chunks) {
			this.addChunk(source, file);
			const served = this.served.get(source);
			if (served) this.modules[this.moduleKey(served)] = file;
		}
		const read = new Map([...hashes].filter(([source]) => source === key || built.chunks.has(source)));
		this.record(built, read, edited, readSince);
	}

	/**
	 * The content hashes of what a build of `key` may read again: its own source, and each stale module that was built
	 * for an import of its own, such as a client component.
	 *
	 * @remarks
	 * Without the second, such a module keeps the hash of its earlier build when a Page's build emits it, so undoing the
	 * edit looks like no change ({@link builtFromCurrentSource}).
	 */
	private hashSources(key: string): Map<string, string> {
		const rebuilt = [...this.stale].filter((source) => this.builtHashes.has(source) && fileSystem.exists(source));
		return new Map([key, ...rebuilt].map((source) => [source, fileSystem.hash(source)]));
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
		if (served) delete this.modules[this.moduleKey(served)];
		this.served.delete(key);
		this.stale.delete(key);
		this.builtHashes.delete(key);
		const file = this.chunks.get(key);
		if (file !== undefined) this.sourceByFile.delete(path.join(this.outdir, file));
		this.chunks.delete(key);
		this.closures.delete(key);
	}

	/**
	 * The key of a source file in {@link closures}: its real path, or a virtual module's id.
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
			commonJsFiles: this.commonJsFiles,
			sourceConfig: this.options.sourceConfig,
			ssrScriptEntries: true,
			revision: ++this.revision,
			onReusedModule: (file) => {
				if (this.viewImporters.has(file) && !this.sharedModules.has(file)) reached.add(file);
			},
		});
		if (reached.size > 0) this.requestSharedModulesRestart(reached, entryPaths);
		for (const file of built.commonJsFiles) this.commonJsFiles.add(file);
		return built;
	}

	/**
	 * Adds the modules a build served to the map, with the content hash of each one's source when the build read it.
	 *
	 * @remarks
	 * {@link chunks} must already hold the build's emitted modules, which {@link registerClosures} reads. `edited` holds
	 * the files saved while the build ran.
	 *
	 * @param readSince - When the build began. A file of a linked package the build is the first to read is watched
	 * only from now on, so a save made since then is reported only with this time.
	 */
	private record(
		built: { modules: Record<string, string>; buildResult: BuildSuccess },
		hashes: ReadonlyMap<string, string>,
		edited: ReadonlySet<string>,
		readSince?: number,
	): void {
		for (const [key, hash] of hashes) this.builtHashes.set(key, hash);
		Object.assign(this.modules, built.modules);
		for (const source of Object.keys(built.modules)) {
			const file = this.sourceKeys.resolve(source);
			this.served.set(this.sourceKey(file), file);
		}
		this.registerClosures(built.buildResult, edited);
		for (const source of Object.keys(built.modules)) {
			const file = this.sourceKeys.resolve(source);
			this.registerServed(this.sourceKey(file), file, readSince);
		}
	}

	/**
	 * Records the source closure of each module a build emitted, and whether it is stale.
	 *
	 * @remarks
	 * A build that reuses modules from their files records closures that end at those files (`./name-hash.mjs`), and
	 * the closure of each reused module completes them. A module whose closure holds a file of `edited` may have read
	 * it before the save, so it stays stale; the closures the build replaced did not hold that file when it was saved.
	 */
	private registerClosures(buildResult: BuildSuccess, edited: ReadonlySet<string>): void {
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
			this.closures.set(key, [...files]);
			if ([...files].some((file) => edited.has(file))) this.stale.add(key);
			else this.stale.delete(key);
		}
	}

	/**
	 * Registers a served module's closure under `server-route-module`, which the Project Watcher reads to tell what an
	 * edit invalidates, as the per-route builds registered it.
	 */
	private registerServed(key: string, file: string, readSince?: number): void {
		const closure = this.closures.get(key);
		if (!closure) return;
		requireBuildRuntime(this.appConfig).buildInputIndex.register(
			{ consumer: 'server-route-module', key: file },
			closure.filter((source) => !source.startsWith('\0')),
			readSince,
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
		const reason = `${route} reaches ${names}, which app.ts imports too, so ${names} now imports the real view`;
		this.requestRestart(reason);
		throw new DevServerRestartError(reason);
	}

	/**
	 * The shared modules a previous dev start recorded.
	 *
	 * @remarks
	 * A cache: an entry for a module that no longer exists is dropped here, and {@link buildServerGraph} ignores one
	 * the server entry's graph no longer holds. After the start, {@link writeSharedModules} keeps only the modules
	 * that still import a view. A missing or unreadable file only costs the restart that finds the modules again.
	 *
	 * The keys are located with the package folders the file records, in a resolver of their own: a folder a later
	 * install moved must not join the app's keys, where the build keying the package from its new folder would find
	 * two copies.
	 */
	private readSharedModules(): Map<string, string> {
		let file: SharedModulesFile;
		try {
			file = JSON.parse(fileSystem.readFileSync(this.sharedModulesFile).toString()) as SharedModulesFile;
		} catch {
			return new Map();
		}
		if (
			file?.version !== 3 ||
			typeof file.modules !== 'object' ||
			file.modules === null ||
			typeof file.packages !== 'object' ||
			file.packages === null ||
			!Object.values(file.packages).every((folder) => typeof folder === 'string')
		) {
			return new Map();
		}
		const recorded = new SourceKeys(this.appConfig.rootDir);
		recorded.adoptPackageFolders(file.packages);
		const shared = new Map<string, string>();
		for (const [module, route] of Object.entries(file.modules)) {
			if (typeof route !== 'string') continue;
			const modulePath = recorded.locate(module);
			const routePath = recorded.locate(route);
			if (modulePath === undefined || routePath === undefined || !fileSystem.exists(modulePath)) continue;
			shared.set(fileSystem.realpath(modulePath), routePath);
		}
		return shared;
	}

	private writeSharedModules(): void {
		const modules = [...this.sharedModules].filter(([module]) => this.viewImporters.has(module));
		if (modules.length === 0) {
			if (fileSystem.exists(this.sharedModulesFile)) fileSystem.remove(this.sharedModulesFile);
			return;
		}
		const keyed = modules.map(([module, route]) => [this.moduleKey(module), this.moduleKey(route)] as const);
		const file: SharedModulesFile = {
			version: 3,
			modules: Object.fromEntries(keyed),
			packages: this.sourceKeys.packageFolders(),
		};
		fileSystem.write(this.sharedModulesFile, `${JSON.stringify(file, null, '\t')}\n`);
	}

	private relative(file: string): string {
		return toRootRelativePath(this.appConfig.rootDir, file);
	}

	/** The key of `file` in {@link modules} and the shared-modules file, as the graph build records it. */
	private moduleKey(file: string): string {
		return this.sourceKeys.key(path.resolve(file));
	}

	private get sourceKeys(): SourceKeys {
		return requireAppRuntime(this.appConfig).sourceKeys;
	}
}
