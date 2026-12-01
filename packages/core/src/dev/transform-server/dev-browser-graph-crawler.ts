import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';

import { matchRoleSuffix } from '../../utils/file-roles.ts';
import { readBrowserImports } from './dev-transform-import-rewriter.ts';
import type { CompiledDevModule } from './dev-transform-bundler.ts';
import { resolveImporterDir } from './dev-transform-vendor-registry.ts';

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

/** What one crawl found: the bare imports of the closure it walked, and the modules it could not compile. */
export type BrowserGraphCrawl = {
	entrySources: BrowserGraphEntrySource[];
	/** Every module of the closure, compiled now or by an earlier crawl, keyed by {@link browserModuleKey}. */
	modules: readonly string[];
	unreadable: readonly { key: string; error: string }[];
};

/** One module's reading: the bare imports it records, the modules it leads to, or why it could not be read. */
type ModuleReading = {
	entrySources: BrowserGraphEntrySource[];
	children: BrowserModuleRef[];
	/** The compile the reading was made from, which the server may serve while it is still current. */
	compiled?: CompiledDevModule;
	error?: string;
};

/**
 * A file's real path, or its resolved path once it no longer exists, so a compile input and the path a watcher
 * reports for it compare equal through a symlinked directory such as a temporary root.
 */
function canonicalPath(filePath: string): string {
	try {
		return fileSystem.realpath(filePath);
	} catch {
		return path.resolve(filePath);
	}
}

/** The key of one served module: its path, and its `eco-variant` when it is served in another compiled form. */
export function browserModuleKey(modulePath: string, variant?: string): string {
	const resolved = path.resolve(modulePath);
	return variant ? `${resolved}?${variant}` : resolved;
}

export type BrowserGraphCrawlerOptions = {
	projectRoot: string;
	/** The compile the dev transform serves, so the crawl reads the imports of what the browser receives. */
	compileModule: (modulePath: string, variant?: string) => Promise<CompiledDevModule>;
	/** Whether the transform server compiles a module as a stylesheet, which has no module imports to follow. */
	isStylesheet: (modulePath: string) => boolean;
};

/**
 * Walks the browser module closure of the modules the dev server serves and lists the bare imports in it.
 *
 * @remarks
 * Each module is compiled by `compileModule`, the compile the dev transform serves, with the plugins of the app and
 * of the contributor that owns it, and its imports are read by `readBrowserImports`, which the rewriter uses too. So
 * the crawl sees what the served module imports, whatever adds it: a JSX runtime, an Integration's ownership
 * transform, an MDX expression's dynamic import, a module Worker. The walk follows every project module the
 * rewriter points the browser at, with the variant a specifier names, and stops where the transform server does not
 * compile a module: a bare specifier, whose imports the vendor build follows, linked workspace package included, and
 * a stylesheet, which the server compiles as CSS. Every bare import is recorded from the directory of the module that
 * imports it.
 *
 * Each module is compiled once until {@link forget} drops it; concurrent crawls that reach one module share its
 * compile, and each crawl still walks the whole closure it starts from. A module that does not compile is reported
 * in `unreadable` with no imports and is read again by the next crawl; serving it reports the same error.
 */
export class BrowserGraphCrawler {
	private readonly options: BrowserGraphCrawlerOptions;
	private readonly readings = new Map<string, Promise<ModuleReading>>();
	/** The readings whose compile read each file besides the module itself, such as a file a plugin watched or inlined. */
	private readonly readersOfInput = new Map<string, Set<string>>();

	constructor(options: BrowserGraphCrawlerOptions) {
		this.options = options;
	}

	/**
	 * Drops the reading of a file, of its variants, and of every reading whose compile read it, such as a module whose
	 * plugin watched or inlined the file, so the next crawl that reaches them compiles them again.
	 */
	forget(filePath: string): void {
		const key = browserModuleKey(filePath);
		for (const readingKey of this.readings.keys()) {
			if (readingKey === key || readingKey.startsWith(`${key}?`)) this.readings.delete(readingKey);
		}
		const input = canonicalPath(filePath);
		for (const readingKey of this.readersOfInput.get(input) ?? []) this.readings.delete(readingKey);
		this.readersOfInput.delete(input);
	}

	clear(): void {
		this.readings.clear();
		this.readersOfInput.clear();
	}

	/** Walks the closure of `entries` and lists its bare imports. */
	async crawl(entries: readonly BrowserModuleRef[]): Promise<BrowserGraphCrawl> {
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
					const reading = await this.read(ref, key);
					if (reading.error !== undefined) unreadable.push({ key, error: reading.error });
					for (const source of reading.entrySources) {
						entrySources.set(`${source.specifier}\0${source.resolveDir}`, source);
					}
					next.push(...reading.children);
				}),
			);
			wave = next;
		}
		return { entrySources: [...entrySources.values()], modules: [...visited], unreadable };
	}

	/**
	 * @remarks
	 * A reading that failed is not kept: its cause may lie outside the module, such as a plugin input or the
	 * tsconfig, so the next crawl that reaches the module compiles it again.
	 */
	private read(ref: BrowserModuleRef, key: string): Promise<ModuleReading> {
		const cached = this.readings.get(key);
		if (cached) return cached;
		const reading = this.readModule(ref);
		this.readings.set(key, reading);
		void reading.then((result) => {
			if (result.error !== undefined && this.readings.get(key) === reading) this.readings.delete(key);
		});
		return reading;
	}

	private async readModule({ path: modulePath, variant }: BrowserModuleRef): Promise<ModuleReading> {
		const resolved = path.resolve(modulePath);
		if (!fileSystem.exists(resolved)) return { entrySources: [], children: [] };
		let imports: ReturnType<typeof readBrowserImports>;
		let compiled: CompiledDevModule;
		try {
			compiled = await this.options.compileModule(resolved, variant);
			imports = readBrowserImports(compiled.code, resolved, this.options.projectRoot);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			return { entrySources: [], children: [], error: message.split('\n').slice(0, 3).join(' ') };
		}
		const resolveDir = resolveImporterDir(resolved);
		const entrySources: BrowserGraphEntrySource[] = [];
		const children: BrowserModuleRef[] = [];
		for (const { target } of imports.imports) {
			if (!target) continue;
			if (target.kind === 'vendor') entrySources.push({ specifier: target.specifier, resolveDir });
			else if (!this.options.isStylesheet(target.path))
				children.push({ path: target.path, variant: target.variant });
		}
		for (const worker of imports.workers) children.push({ path: worker.path });
		for (const input of compiled.inputs.slice(1).map(canonicalPath)) {
			const readers = this.readersOfInput.get(input) ?? new Set<string>();
			readers.add(browserModuleKey(resolved, variant));
			this.readersOfInput.set(input, readers);
		}
		return { entrySources, children, compiled };
	}

	/** The compile a finished reading of `ref` was made from, or `undefined` when there is none. */
	async compiledOutput(ref: BrowserModuleRef): Promise<CompiledDevModule | undefined> {
		const reading = this.readings.get(browserModuleKey(ref.path, ref.variant));
		return reading ? (await reading).compiled : undefined;
	}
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
