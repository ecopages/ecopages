import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';

import { matchRoleSuffix } from '../../utils/file-roles.ts';
import { readBrowserImports } from './dev-transform-import-rewriter.ts';
import type { CompiledDevModule } from './dev-transform-bundler.ts';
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

/** One module as the dev server compiled it: the compile it serves and the imports the crawl follows. */
export type BrowserModule = {
	/** The dev state generation the compile started in. */
	startedAt: number;
	/** The source's hash when the compile started, or `undefined` when the file did not exist or was not allowed. */
	sourceHash: string | undefined;
	/**
	 * The real path the compile read ({@link AuthorizedFile.realPath}), absent for a missing or denied module: a link
	 * retargeted to a file of the same content is a different module.
	 */
	realPath?: string;
	/**
	 * The canonical paths of the module, of every file its compile read, and of every file whose creation would change what an import resolves to,
	 * and a {@link pluginInput} key for each plugin that provided a module the compile inlined.
	 */
	inputs: readonly string[];
	/** The compile, absent for a missing module and for one that failed. */
	compiled?: CompiledDevModule;
	error?: string;
	entrySources: BrowserGraphEntrySource[];
	children: BrowserModuleRef[];
	/** The canonical paths of the stylesheets it imports, which no compile of the graph follows. */
	stylesheets: string[];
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
 * compile. A module that does not compile is reported with its error and is not kept, since its cause may lie
 * outside the inputs it recorded, such as the tsconfig.
 */
export class BrowserModuleGraph {
	private readonly options: BrowserModuleGraphOptions;
	private readonly modules = new Map<string, Promise<BrowserModule>>();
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

	/** Holds the module under `key` at `version` while its compile fails; see {@link ModuleVersionIndex.pin}. */
	pinModuleVersion(key: string, version: number): void {
		this.versions.pin(key, canonicalPath(key.replace(/\?[^/]*$/u, '')), version);
	}

	/** Ends the pin of the module under `key`, when it has one. */
	unpinModuleVersion(key: string): void {
		this.versions.unpin(key);
	}

	/** Ends every pin. */
	unpinAllModuleVersions(): void {
		this.versions.unpinAll();
	}

	/** The version a URL of a stylesheet names. */
	stylesheetVersion(stylesheetPath: string): number {
		return this.versions.leafVersion(canonicalPath(stylesheetPath));
	}

	/**
	 * Drops every compile of `modulePath`, in every variant, such as a module whose file was deleted or renamed.
	 *
	 * @remarks
	 * Keys are compared by canonical path, so a module keyed through a symlinked directory is dropped when the
	 * watcher reports its real path. The modules that import it read their imports again, since the import may now
	 * resolve to another file, and keep its deletion as part of their version until they have; see
	 * {@link ModuleVersionIndex.delete}.
	 */
	evict(modulePath: string): void {
		for (const key of keysOfModule(this.modules.keys(), modulePath)) {
			for (const importer of this.versions.importersOf(key)) this.modules.delete(importer);
			this.modules.delete(key);
			this.versions.delete(key, [canonicalPath(modulePath)]);
		}
	}

	isCurrent(module: BrowserModule): boolean {
		return this.options.state.isCurrent(module.startedAt, module.inputs);
	}

	/** Whether every module a crawl walked is still current, so the packages it found are those of the closure. */
	isCurrentCrawl(crawl: BrowserGraphCrawl): boolean {
		return [...crawl.modules.values()].every((module) => this.isCurrent(module));
	}

	/**
	 * The current compile of a module, compiling it when there is none.
	 *
	 * @remarks
	 * A compile that an input change made stale while it ran is redone, a bounded number of times with the event loop
	 * running in between; a module that keeps changing for that long fails.
	 */
	async get(ref: BrowserModuleRef): Promise<BrowserModule> {
		const key = browserModuleKey(ref.path, ref.variant);
		for (let round = 0; round < FRESHNESS_ROUNDS; round += 1) {
			let pending = this.modules.get(key);
			if (!pending) {
				pending = this.read(ref);
				this.track(key, pending);
			}
			const module = await pending;
			if (this.isCurrent(module) && this.readsSameFile(ref, module)) return module;
			if (this.modules.get(key) === pending) this.modules.delete(key);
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
	private readsSameFile(ref: BrowserModuleRef, module: BrowserModule): boolean {
		return module.realPath === undefined || this.options.access.authorize(ref.path)?.realPath === module.realPath;
	}

	/**
	 * @remarks
	 * A compile that failed, or a read that threw, is dropped once it settles, so the next reader reads the module
	 * again; the readers that already wait on it get the failure.
	 *
	 * The version record of a module whose read failed keeps the inputs, imports and stylesheets of the read before
	 * it, since a failure reads none of them and the module's closure has not shrunk: its version, and that of every
	 * importer, never goes back.
	 */
	private track(key: string, pending: Promise<BrowserModule>): void {
		this.modules.set(key, pending);
		const drop = () => {
			if (this.modules.get(key) !== pending) return;
			this.modules.delete(key);
			this.versions.delete(key);
		};
		pending.then((module) => {
			if (this.modules.get(key) !== pending) return;
			if (module.error === undefined) this.versions.unpin(key);
			const failedBefore = module.error === undefined ? undefined : this.versions.held(key);
			this.versions.set(key, {
				inputs: [...module.inputs, ...(failedBefore?.inputs ?? [])],
				children:
					failedBefore?.children ??
					module.children.map((child) => browserModuleKey(child.path, child.variant)),
				leaves: failedBefore?.leaves ?? module.stylesheets,
			});
			if (module.error !== undefined) this.modules.delete(key);
		}, drop);
	}

	private async read({ path: modulePath, variant }: BrowserModuleRef): Promise<BrowserModule> {
		const startedAt = this.options.state.generation;
		const resolved = path.resolve(modulePath);
		const own = canonicalPath(resolved);
		const empty = { startedAt, inputs: [own], entrySources: [], children: [], stylesheets: [] };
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
			const { entrySources, children, stylesheets, resolutionInputs } = this.readImports(resolved, compiled.code);
			return {
				startedAt,
				sourceHash,
				realPath,
				inputs: [
					own,
					...[...compiled.inputs.slice(1), ...resolutionInputs].map(canonicalPath),
					...compiled.plugins.map(pluginInput),
				],
				compiled,
				entrySources,
				children,
				stylesheets,
			};
		} catch (error) {
			return { ...empty, sourceHash, realPath, error: describeError(error) };
		}
	}

	private readImports(
		modulePath: string,
		code: string,
	): {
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
		return { entrySources, children, stylesheets, resolutionInputs: imports.resolutionInputs };
	}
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
