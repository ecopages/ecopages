import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';

import { matchRoleSuffix } from '../../utils/file-roles.ts';
import { readBrowserImports, type BrowserImports } from './dev-transform-import-rewriter.ts';
import { ModuleCompileError, type CompiledDevModule } from './dev-transform-bundler.ts';
import type { AuthorizedFile, DevModuleAccess } from './dev-module-access.ts';
import { ModuleVersionIndex } from './dev-module-versions.ts';
import { resolveImporterDir } from './dev-transform-vendor-registry.ts';
import { canonicalPath, FRESHNESS_ROUNDS, pluginInput, yieldToEventLoop, type DevState } from './dev-state.ts';

/** A bare specifier and the directory an importer resolved it from, as the vendor registry stores them. */
export type BrowserGraphEntrySource = {
	specifier: string;
	resolveDir: string;
};

/** A module the dev transform serves: its path, and its `eco-variant` when it is served in another compiled form. */
export type BrowserModuleRef = {
	path: string;
	variant?: string;
};

/**
 * One module as the dev server serves it: its code, the imports the crawl follows, and the error of its source now.
 *
 * @remarks
 * A module whose source does not compile, or imports a file that does not exist or a package that does not build, holds its last good code with the
 * imports of that code, and `error` beside them. It has no `compiled` when it never had good code.
 */
export type BrowserModule = {
	/** The dev state generation the latest read of the module started in. */
	startedAt: number;
	/**
	 * When the read that compiled the code of the module began, in milliseconds since the epoch, before it read
	 * anything, so a save made since then can be told from the files' times.
	 */
	readSince: number;
	/** The source's hash when that read started, or `undefined` when the file did not exist or was not allowed. */
	sourceHash: string | undefined;
	/**
	 * The real path the compile read ({@link AuthorizedFile.realPath}), absent for a missing or denied module: a link
	 * retargeted to a file of the same content is a different module.
	 */
	realPath?: string;
	/**
	 * The canonical paths of the module, of every file its compile read, and of every file whose creation would change what an import resolves to,
	 * and a {@link pluginInput} key for each plugin that provided a module the compile inlined. A module that serves its
	 * last good code holds the inputs of that code as well, since a fix may be in any of them.
	 */
	inputs: readonly string[];
	/** The code the module serves, absent for a missing module and for one that never had good code. */
	compiled?: CompiledDevModule;
	/** The imports of `compiled` as they resolve now, which the crawl follows and the rewrite writes. */
	imports?: BrowserImports;
	/** Why the source as it is now cannot be served: a compile error, an import that leads nowhere, or a package. */
	error?: string;
	/** The error of a package among `entrySources` when the module was read, which a later vendor build can change. */
	packageError?: string;
	/** The generation the code the module serves was compiled in, which a failed edit does not move. */
	servedSince: number;
	entrySources: BrowserGraphEntrySource[];
	children: BrowserModuleRef[];
	/** The canonical paths of the stylesheets it imports, which no compile of the graph follows. */
	stylesheets: string[];
};

/** What one compile of a module gave, before the graph decides what the module serves. */
type ModuleRead = Omit<BrowserModule, 'servedSince' | 'packageError'>;

/** What the graph holds of a module it has read; at most the code of two compiles. */
type SettledModule = {
	read: ModuleRead;
	module: BrowserModule;
	/** The module as it was before `read`, when it was good, whose code is served while `read` has an error. */
	lastGood?: BrowserModule;
};

/** What one crawl found: the modules of the closure it walked, their bare imports, and those that failed. */
export type BrowserGraphCrawl = {
	entrySources: BrowserGraphEntrySource[];
	/** Every module of the closure, keyed by {@link browserModuleKey}. */
	modules: ReadonlyMap<string, BrowserModule>;
	unreadable: readonly { key: string; error: string }[];
};

/** The key of one served module: its path, and its `eco-variant` when it is served in another compiled form. */
export function browserModuleKey(modulePath: string, variant?: string): string {
	const resolved = path.resolve(modulePath);
	return variant ? `${resolved}?${variant}` : resolved;
}

/** The {@link browserModuleKey} keys among `keys` that name `modulePath`, in any variant and through any symlink. */
export function keysOfModule(keys: Iterable<string>, modulePath: string): string[] {
	const target = canonicalPath(modulePath);
	return [...keys].filter((key) => canonicalPath(key.replace(/\?[^/]*$/u, '')) === target);
}

export type BrowserModuleGraphOptions = {
	projectRoot: string;
	state: DevState;
	/** The policy every read of a module's content goes through. */
	access: DevModuleAccess;
	/** The compile the dev transform serves; `identity` enters its build request identity. */
	compileModule: (file: AuthorizedFile, variant: string | undefined, identity: string) => Promise<CompiledDevModule>;
	/** The compile of a stylesheet module, which imports nothing the crawl follows. */
	compileStylesheet: (file: AuthorizedFile) => Promise<{ code: string }>;
	isStylesheet: (modulePath: string) => boolean;
	/** Why a package cannot be served now, or `undefined` when it can or no build has decided; without it, all can. */
	packageError?: (source: BrowserGraphEntrySource) => string | undefined;
	/**
	 * Called with the files a compile inlined or watched, one that failed included, and with those whose creation would
	 * resolve an import that leads nowhere, so a change of one is noticed before the module is served. `readSince` is
	 * that of {@link BrowserModule.readSince}.
	 */
	onInlinedInputs?: (files: readonly string[], readSince: number) => void;
};

/**
 * The dev server's one cache of browser modules: each module's compile, which the server serves, and the imports
 * the crawl reads from it.
 *
 * @remarks
 * A module is compiled by `compileModule`, with the plugins of the app and of the contributor that owns it, and its
 * imports are read by `readBrowserImports`, which the rewriter uses too, so the crawl sees what the served module
 * imports, whatever adds it: a JSX runtime, an Integration's ownership transform, an MDX expression's dynamic import,
 * a module Worker. The walk follows every project module the rewriter points the browser at, with the variant a
 * specifier names, and stops where the transform server does not compile a module the same way: a bare specifier,
 * whose imports the vendor build follows, and a stylesheet. Every bare import is recorded from the directory of the
 * module that imports it.
 *
 * A module is current while the {@link DevState} says none of its inputs changed since its compile started, and
 * is compiled again otherwise; one whose compile finishes after an input changed is discarded the same way, so a
 * module is never served or crawled from a compile that read a state that is gone. Concurrent readers share one
 * compile. A compile that fails is not kept, since its cause may lie outside the inputs it recorded, such as the
 * tsconfig, so each reader tries again.
 *
 * The graph also keeps what each module last was ({@link SettledModule}). A module whose source has an error is its last
 * good code with that error beside it, and the crawl, the versions and the rewrite use it like any other module: its
 * code is not rewritten when it is kept, so it is served with the URLs its imports and packages have now.
 */
export class BrowserModuleGraph {
	private readonly options: BrowserModuleGraphOptions;
	/** The compile of each module, in flight or good; {@link settle} makes the module readers get from it. */
	private readonly reads = new Map<string, Promise<ModuleRead>>();
	private readonly settled = new Map<string, SettledModule>();
	private readonly versions: ModuleVersionIndex;

	constructor(options: BrowserModuleGraphOptions) {
		this.options = options;
		this.versions = new ModuleVersionIndex(options.state);
	}

	/**
	 * The version a URL of a module names, which changes exactly when something in the module's import closure does;
	 * see {@link ModuleVersionIndex}. `undefined` for a module the graph has not read.
	 */
	moduleVersion(ref: BrowserModuleRef): number | undefined {
		return this.versions.version(browserModuleKey(ref.path, ref.variant));
	}

	/** The version a URL of a stylesheet names. */
	stylesheetVersion(stylesheetPath: string): number {
		return this.versions.leafVersion(canonicalPath(stylesheetPath));
	}

	/**
	 * Drops every compile of `modulePath`, in every variant, once its file was deleted or renamed.
	 *
	 * @remarks
	 * Keys are compared by canonical path, so a module keyed through a symlinked directory is dropped when the
	 * watcher reports its real path. The modules that import it, a stylesheet included, which is an edge of its
	 * importers and no module of the crawl, read their imports again, since the import may now
	 * resolve to another file, and keep its deletion as part of their version until they have; see
	 * {@link ModuleVersionIndex.delete}.
	 */
	evict(modulePath: string): void {
		for (const importer of this.versions.importersOfLeaf(canonicalPath(modulePath))) this.reads.delete(importer);
		for (const key of keysOfModule(new Set([...this.settled.keys(), ...this.reads.keys()]), modulePath)) {
			for (const importer of this.versions.importersOf(key)) this.reads.delete(importer);
			this.reads.delete(key);
			this.settled.delete(key);
			this.versions.delete(key, [canonicalPath(modulePath)]);
		}
	}

	/** Forgets every compile, the last good ones included. */
	clear(): void {
		this.reads.clear();
		this.settled.clear();
	}

	/** Whether nothing the module was made from changed since: its inputs, and whether its packages build. */
	isCurrent(module: BrowserModule): boolean {
		return (
			this.options.state.isCurrent(module.startedAt, module.inputs) &&
			this.findPackageError(module.entrySources) === module.packageError
		);
	}

	/** Whether every module a crawl walked is still current, so the packages it found are those of the closure. */
	isCurrentCrawl(crawl: BrowserGraphCrawl): boolean {
		return [...crawl.modules.values()].every((module) => this.isCurrent(module));
	}

	/**
	 * The module as it is served now, compiling it when there is no current compile.
	 *
	 * @remarks
	 * A compile that an input change made stale while it ran is redone, a bounded number of times with the event loop
	 * running in between; a module that keeps changing for that long fails.
	 */
	async get(ref: BrowserModuleRef): Promise<BrowserModule> {
		const key = browserModuleKey(ref.path, ref.variant);
		for (let round = 0; round < FRESHNESS_ROUNDS; round += 1) {
			const pending = this.reads.get(key) ?? this.startRead(key, ref);
			const read = await pending;
			if (this.options.state.isCurrent(read.startedAt, read.inputs) && this.readsSameFile(ref, read)) {
				const module = this.settle(key, ref, read);
				if (module !== undefined && this.isCurrent(module)) return module;
			}
			if (this.reads.get(key) === pending) this.reads.delete(key);
			await yieldToEventLoop();
		}
		throw new Error(`[dev-transform] ${key} kept changing while it compiled`);
	}

	/** Walks the closure of `entries` and lists its modules and bare imports. */
	async crawl(entries: readonly BrowserModuleRef[]): Promise<BrowserGraphCrawl> {
		const modules = new Map<string, BrowserModule>();
		const entrySources = new Map<string, BrowserGraphEntrySource>();
		const unreadable: { key: string; error: string }[] = [];
		const visited = new Set<string>();
		let wave = [...entries];
		while (wave.length > 0) {
			const next: BrowserModuleRef[] = [];
			await Promise.all(
				wave.map(async (ref) => {
					const key = browserModuleKey(ref.path, ref.variant);
					if (visited.has(key)) return;
					visited.add(key);
					let module: BrowserModule;
					try {
						module = await this.get(ref);
					} catch (error) {
						unreadable.push({ key, error: describeError(error) });
						return;
					}
					modules.set(key, module);
					if (module.error !== undefined) unreadable.push({ key, error: summarize(module.error) });
					for (const source of module.entrySources) {
						entrySources.set(`${source.specifier}\0${source.resolveDir}`, source);
					}
					next.push(...module.children);
				}),
			);
			wave = next;
		}
		return { entrySources: [...entrySources.values()], modules, unreadable };
	}

	/**
	 * Whether the path of `ref` still leads to the file `module` read.
	 *
	 * @remarks
	 * A link retargeted to another file is reported as a change of the link, which is not an input of the module, and
	 * the new file may have the same content, so the real path is compared too. A module that read no file, one that
	 * was missing, waits for the change that creates it.
	 */
	private readsSameFile(ref: BrowserModuleRef, read: ModuleRead): boolean {
		return read.realPath === undefined || this.options.access.authorize(ref.path)?.realPath === read.realPath;
	}

	/**
	 * Whether sending the closure of `crawl` to a page that knows the state of generation `since` gives it new code.
	 *
	 * @remarks
	 * It does when every module compiles. When one does not, the closure is worth an update only if the code it serves
	 * changed since, such as another module of a broken importer, and only if every module has code: a module that
	 * never compiled answers its error, and importing the closure would fail.
	 */
	carriesUpdate(crawl: BrowserGraphCrawl, since: number): boolean {
		if (crawl.unreadable.length === 0) return true;
		if (crawl.unreadable.some(({ key }) => crawl.modules.get(key)?.compiled === undefined)) return false;
		return [...crawl.modules.values()].some(
			({ servedSince, stylesheets }) =>
				servedSince > since || (stylesheets.length > 0 && this.options.state.lastChange(stylesheets) > since),
		);
	}

	/**
	 * The errors of the modules in the closures of `entries`, from what the graph already read.
	 *
	 * @remarks
	 * A module nothing imports any more is not reached, so its error is not reported. Neither is one whose source
	 * changed since it was read, until something reads it again.
	 */
	errorsReachedFrom(entries: readonly string[]): string[] {
		return this.brokenModules(entries).flatMap(({ module }) =>
			module.error !== undefined && this.isCurrent(module) ? [module.error] : [],
		);
	}

	/**
	 * Reads again each module in the closures of `entries` whose error was found before its source changed, so
	 * {@link errorsReachedFrom} says whether the error still stands.
	 */
	async refreshErrors(entries: readonly string[]): Promise<void> {
		const changed = this.unreadErrors(entries);
		if (changed.length > 0) await this.crawl(changed);
	}

	/** The broken modules in the closures of `entries` that changed since the graph read them. */
	unreadErrors(entries: readonly string[]): BrowserModuleRef[] {
		return this.brokenModules(entries).flatMap(({ ref, module }) => (this.isCurrent(module) ? [] : [ref]));
	}

	/** The modules in the closures of `entries` that had an error when the graph last read them. */
	private brokenModules(entries: readonly string[]): { ref: BrowserModuleRef; module: BrowserModule }[] {
		if (![...this.settled.values()].some(({ module }) => module.error !== undefined)) return [];
		const broken: { ref: BrowserModuleRef; module: BrowserModule }[] = [];
		const visited = new Set<string>();
		const pending: BrowserModuleRef[] = entries.map((entry) => ({ path: entry }));
		while (pending.length > 0) {
			const ref = pending.pop()!;
			const key = browserModuleKey(ref.path, ref.variant);
			const module = this.settled.get(key)?.module;
			if (module === undefined || visited.has(key)) continue;
			visited.add(key);
			if (module.error !== undefined) broken.push({ ref, module });
			pending.push(...module.children);
		}
		return broken;
	}

	/** The bare imports of the module as it was last served, and of its source when that has an error. */
	knownEntrySources(ref: BrowserModuleRef): readonly BrowserGraphEntrySource[] {
		return this.settled.get(browserModuleKey(ref.path, ref.variant))?.module.entrySources ?? [];
	}

	/** Starts a compile, kept for later readers unless it fails; those that already wait on it get the failure. */
	private startRead(key: string, ref: BrowserModuleRef): Promise<ModuleRead> {
		const pending = this.read(ref);
		this.reads.set(key, pending);
		const drop = () => {
			if (this.reads.get(key) === pending) this.reads.delete(key);
		};
		pending.then((read) => {
			if (read.error !== undefined) drop();
		}, drop);
		return pending;
	}

	/**
	 * Makes the module readers get from its latest `read`, and holds its version record; the one place that decides
	 * between the code of `read` and the last good code.
	 *
	 * @returns `undefined` when the module must be read again at a new version.
	 *
	 * @remarks
	 * New code can replace served code, or an error, with no change of an input, such as after a fix in a file the
	 * failed compile did not record, or a vendor build that passes on a retry. A page may hold the old answer under the
	 * version the module has, so the module is recorded as changed first, and is read again at the version that follows.
	 */
	private settle(key: string, ref: BrowserModuleRef, read: ModuleRead): BrowserModule | undefined {
		const held = this.settled.get(key);
		if (held?.read === read && this.isCurrent(held.module)) return held.module;
		const lastGood = held === undefined || held.read === read ? held?.lastGood : this.lastGoodOf(held);
		const error = read.error ?? this.findPackageError(read.entrySources);
		if (error === undefined && held !== undefined && this.replacesServedCode(held.module, read)) {
			this.options.state.fileChanged(ref.path);
			return undefined;
		}
		const module =
			error === undefined
				? { ...read, servedSince: servedSince(held?.module, read) }
				: this.withError(ref.path, read, error, lastGood);
		this.settled.set(key, { read, module, lastGood });
		this.versions.set(key, {
			inputs: module.inputs,
			children: module.children.map((child) => browserModuleKey(child.path, child.variant)),
			leaves: module.stylesheets,
		});
		return module;
	}

	/** The good module `held` leaves behind for the read that follows it. */
	private lastGoodOf(held: SettledModule): BrowserModule | undefined {
		const isGood = held.module.error === undefined && this.findPackageError(held.module.entrySources) === undefined;
		return isGood ? held.module : held.lastGood;
	}

	/**
	 * Whether `read` gives other code than `served`, or code where it had none, though no input of either changed since
	 * `served` was read.
	 */
	private replacesServedCode(served: BrowserModule, read: ModuleRead): boolean {
		return (
			read.compiled !== undefined &&
			served.compiled?.code !== read.compiled.code &&
			this.options.state.isCurrent(served.startedAt, [...served.inputs, ...read.inputs])
		);
	}

	/**
	 * The module of a `read` that cannot be served: the last good code, when it was compiled from the same real file,
	 * so a link moved to another file never serves the code of the file it named before.
	 *
	 * @remarks
	 * The bare imports of the read stay beside those of the last good code, so a crawl builds the package that failed
	 * again once its retry is due.
	 */
	private withError(
		modulePath: string,
		read: ModuleRead,
		error: string,
		lastGood: BrowserModule | undefined,
	): BrowserModule {
		const usable = lastGood?.realPath === read.realPath ? this.resolveAgain(modulePath, lastGood) : undefined;
		const served = usable ?? {
			...read,
			compiled: undefined,
			imports: undefined,
			servedSince: read.startedAt,
		};
		const entrySources = usable ? [...read.entrySources, ...usable.entrySources] : read.entrySources;
		return {
			...served,
			startedAt: read.startedAt,
			sourceHash: read.sourceHash,
			inputs: [...new Set([...read.inputs, ...served.inputs])],
			error,
			entrySources,
			packageError: this.findPackageError(entrySources),
		};
	}

	/**
	 * The last good code of a module with its imports as they resolve now, or `undefined` when one leads nowhere.
	 *
	 * @remarks
	 * A file created or deleted since can move an import of it to another file, or leave it with none.
	 */
	private resolveAgain(modulePath: string, lastGood: BrowserModule | undefined): BrowserModule | undefined {
		if (lastGood?.compiled === undefined || lastGood.imports === undefined) return lastGood;
		const { resolutionInputs, ...edges } = this.readImports(path.resolve(modulePath), lastGood.compiled.code);
		if (edges.imports.unresolved !== undefined) return undefined;
		return {
			...lastGood,
			...edges,
			inputs: [...lastGood.inputs, ...resolutionInputs.map(canonicalPath), ...edges.imports.links],
		};
	}

	private findPackageError(sources: readonly BrowserGraphEntrySource[]): string | undefined {
		if (this.options.packageError === undefined) return undefined;
		for (const source of sources) {
			const error = this.options.packageError(source);
			if (error !== undefined) return error;
		}
		return undefined;
	}

	private async read({ path: modulePath, variant }: BrowserModuleRef): Promise<ModuleRead> {
		const startedAt = this.options.state.generation;
		const readSince = Date.now();
		const resolved = path.resolve(modulePath);
		const own = canonicalPath(resolved);
		const empty = { startedAt, readSince, inputs: [own], entrySources: [], children: [], stylesheets: [] };
		const file = this.options.access.authorize(resolved);
		if (file === undefined) {
			if (!fileSystem.exists(resolved)) return { ...empty, sourceHash: undefined };
			const shown = path.relative(this.options.projectRoot, resolved);
			return { ...empty, sourceHash: undefined, error: `[dev-transform] Not allowed to read /${shown}` };
		}
		const sourceHash = file.hash();
		if (sourceHash === undefined) return { ...empty, sourceHash };
		const { realPath } = file;
		try {
			if (this.options.isStylesheet(resolved)) {
				const { code } = await this.options.compileStylesheet(file);
				return { ...empty, sourceHash, realPath, compiled: { code, inputs: [resolved], plugins: [] } };
			}
			const compiled = await this.options.compileModule(file, variant, `${startedAt}:${sourceHash}`);
			const { resolutionInputs, ...edges } = this.readImports(resolved, compiled.code);
			const { unresolved } = edges.imports;
			const awaited = unresolved === undefined ? [] : resolutionInputs;
			this.options.onInlinedInputs?.([...compiled.inputs.slice(1), ...awaited], readSince);
			return {
				startedAt,
				readSince,
				sourceHash,
				realPath,
				inputs: [
					own,
					...[...compiled.inputs.slice(1), ...resolutionInputs].map(canonicalPath),
					...edges.imports.links,
					...compiled.plugins.map(pluginInput),
				],
				compiled,
				error: unresolved,
				...edges,
			};
		} catch (error) {
			const inlined = error instanceof ModuleCompileError ? error.inputs : [];
			this.options.onInlinedInputs?.(inlined, readSince);
			const inputs = [own, ...inlined.map(canonicalPath)];
			return { ...empty, sourceHash, realPath, inputs, error: describeError(error) };
		}
	}

	private readImports(
		modulePath: string,
		code: string,
	): {
		imports: BrowserImports;
		entrySources: BrowserGraphEntrySource[];
		children: BrowserModuleRef[];
		stylesheets: string[];
		resolutionInputs: readonly string[];
	} {
		const imports = readBrowserImports(code, modulePath, this.options.projectRoot);
		const resolveDir = resolveImporterDir(modulePath);
		const entrySources: BrowserGraphEntrySource[] = [];
		const children: BrowserModuleRef[] = [];
		const stylesheets: string[] = [];
		for (const { target } of imports.imports) {
			if (!target) continue;
			if (target.kind === 'vendor') {
				entrySources.push({ specifier: target.specifier, resolveDir });
				continue;
			}
			this.options.access.allowServedModule(target.path);
			if (this.options.isStylesheet(target.path)) stylesheets.push(canonicalPath(target.path));
			else children.push({ path: target.path, variant: target.variant });
		}
		for (const worker of imports.workers) {
			this.options.access.allowServedModule(worker.path);
			children.push({ path: worker.path });
		}
		return { imports, entrySources, children, stylesheets, resolutionInputs: imports.resolutionInputs };
	}
}

/** The generation of the code of a good `read`: that of `held` when it served the same code without an error. */
function servedSince(held: BrowserModule | undefined, read: ModuleRead): number {
	const isSameCode = held?.error === undefined && held?.compiled?.code === read.compiled?.code;
	return held !== undefined && isSameCode ? held.servedSince : read.startedAt;
}

function describeError(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** The first lines of an error, which is what a crawl log shows of each module it could not compile. */
function summarize(message: string): string {
	return message.split('\n').slice(0, 3).join(' ');
}

/**
 * Collects the Browser Scripts under the app source, which the `.script.` Role Suffix names: the modules the dev
 * server crawls before its first response.
 *
 * @remarks
 * No Page module is crawled at startup, so startup loads no Page and its cost does not grow with the number of Pages.
 * A Page or island module is crawled when a render registers it, before its HTML is sent.
 */
export function collectBrowserGraphEntryFiles(options: { srcDir: string }): string[] {
	if (!fileSystem.exists(options.srcDir)) return [];
	return fileSystem
		.readdir(options.srcDir, { recursive: true })
		.filter(({ name, isDirectory }) => !isDirectory && matchRoleSuffix(name)?.role === 'script')
		.map(({ name }) => path.join(options.srcDir, name));
}
