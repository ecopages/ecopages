import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';

import { isServerOnlyModuleSpecifier, matchRoleSuffix } from '../../utils/file-roles.ts';
import { readBrowserImports } from './dev-transform-import-rewriter.ts';
import type { CompiledDevModule } from './dev-transform-bundler.ts';
import { resolveImporterDir } from './dev-transform-vendor-registry.ts';

/** A bare specifier and the directory an importer resolved it from, as the vendor registry stores them. */
export type BrowserGraphEntrySource = {
	specifier: string;
	resolveDir: string;
};

/** One module the scan compiled, with the hash of every input its output depends on at that time. */
export type ScannedBrowserModule = {
	compiled: CompiledDevModule;
	/** The hash of the module and of every file its plugins inlined, when the scan compiled it. */
	inputHashes: ReadonlyMap<string, string>;
};

/** The result of one scan of the app's browser module graph. */
export type BrowserGraphScan = {
	/** The bare-import sources the scan enumerated. */
	entrySources: BrowserGraphEntrySource[];
	/** Every module the scan compiled, keyed by {@link browserModuleKey}. */
	modules: ReadonlyMap<string, ScannedBrowserModule>;
	/** Modules that did not compile or whose imports could not be read, with the error; their imports are not enumerated. */
	unreadable: readonly { key: string; error: string }[];
};

/** The source extensions the dev transform serves as browser modules. */
const BROWSER_MODULE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.mdx']);

/** What a Page may be besides a browser module: a Markdown Page the MDX plugin opts in, which the transform serves too. */
const PAGE_ENTRY_EXTENSIONS = new Set([...BROWSER_MODULE_EXTENSIONS, '.md']);

/** How many modules the scan compiles at once. */
const SCAN_CONCURRENCY = 16;

/** The key of one served module: its path, and its `eco-variant` when it is served in another compiled form. */
export function browserModuleKey(modulePath: string, variant?: string): string {
	const resolved = path.resolve(modulePath);
	return variant ? `${resolved}?${variant}` : resolved;
}

/**
 * Enumerates the bare package imports of the app's browser modules before the dev server answers.
 *
 * @remarks
 * Each module is compiled by `compileModule`, the compile the dev transform serves, with the plugins of the app
 * and of the contributor that owns the module, and its imports are read by `readBrowserImports`, which the
 * rewriter uses too. The scan therefore sees what the served module imports, whatever adds it: a JSX runtime of
 * the tsconfig, a pragma or an Integration's ownership transform, an MDX document's compiled expressions, or an
 * Integration plugin. Static imports, literal dynamic `import()` calls and module Worker URLs are followed through
 * project modules, with the variant a specifier names. The walk stops where the browser never reaches: a bare
 * specifier, whose imports the vendor build follows, linked workspace package included; a `.server.` Role Suffix;
 * and a project file that is not browser module source, such as a stylesheet or data file. Every bare import is
 * recorded as a vendor entry from the directory of the module that imports it.
 *
 * A module that does not compile, or whose imports cannot be read, is reported in `unreadable` and left out: its
 * imports are discovered when it is first served, and serving it reports the same error.
 */
export async function scanBrowserGraphEntries(options: {
	projectRoot: string;
	entryFiles: readonly string[];
	compileModule: (modulePath: string, variant?: string) => Promise<CompiledDevModule>;
}): Promise<BrowserGraphScan> {
	const entrySources = new Map<string, BrowserGraphEntrySource>();
	const modules = new Map<string, ScannedBrowserModule>();
	const unreadable: { key: string; error: string }[] = [];
	const seen = new Set<string>();
	let pending: { modulePath: string; variant?: string }[] = [];
	const enqueue = (modulePath: string, variant?: string) => {
		const key = browserModuleKey(modulePath, variant);
		if (seen.has(key)) return;
		seen.add(key);
		pending.push({ modulePath: path.resolve(modulePath), variant });
	};
	for (const file of options.entryFiles) enqueue(file);

	const scanModule = async ({ modulePath, variant }: { modulePath: string; variant?: string }) => {
		if (!fileSystem.exists(modulePath)) return;
		const sourceHash = fileSystem.hash(modulePath);
		let compiled: CompiledDevModule;
		let imports: ReturnType<typeof readBrowserImports>;
		try {
			compiled = await options.compileModule(modulePath, variant);
			imports = readBrowserImports(compiled.code, modulePath, options.projectRoot);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			unreadable.push({
				key: browserModuleKey(modulePath, variant),
				error: message.split('\n').slice(0, 3).join(' '),
			});
			return;
		}
		const inputHashes = new Map<string, string>([[modulePath, sourceHash]]);
		for (const input of compiled.inputs.slice(1)) {
			if (fileSystem.exists(input)) inputHashes.set(input, fileSystem.hash(input));
		}
		modules.set(browserModuleKey(modulePath, variant), { compiled, inputHashes });

		const resolveDir = resolveImporterDir(modulePath);
		for (const { target } of imports.imports) {
			if (!target) continue;
			if (target.kind === 'vendor') {
				entrySources.set(`${target.specifier}\0${resolveDir}`, { specifier: target.specifier, resolveDir });
			} else if (isBrowserModuleSource(target.path)) {
				enqueue(target.path, target.variant);
			}
		}
		for (const worker of imports.workers) {
			if (isBrowserModuleSource(worker.path)) enqueue(worker.path);
		}
	};

	while (pending.length > 0) {
		const wave = pending;
		pending = [];
		for (let start = 0; start < wave.length; start += SCAN_CONCURRENCY) {
			await Promise.all(wave.slice(start, start + SCAN_CONCURRENCY).map(scanModule));
		}
	}

	return { entrySources: [...entrySources.values()], modules, unreadable };
}

/**
 * Whether a module is browser module source the dev transform may serve.
 *
 * @remarks
 * A `.server.` Role Suffix module never is. Stylesheets, data files and other non-JS imports stop the
 * walk: the stylesheet service and the vendor build own them.
 */
function isBrowserModuleSource(resolvedPath: string): boolean {
	return BROWSER_MODULE_EXTENSIONS.has(path.extname(resolvedPath)) && !isServerOnlyModuleSpecifier(resolvedPath);
}

/**
 * Collects the browser entry files the graph scan starts from.
 *
 * @remarks
 * They are the browser module source files of the Page Filesystem Routes that `isBrowserPage` claims, which
 * leaves out an HTML Page and every Page that renders on the server only, and every Browser Script under the app
 * source, which the `.script.` Role Suffix names. A page or script created after the last scan joins through the
 * same rule.
 */
export function collectBrowserGraphEntryFiles(options: {
	srcDir: string;
	pageFiles: readonly string[];
	/** Whether the browser loads the Page as a module; see `DevTransformBundleContributor.isBrowserPage`. */
	isBrowserPage: (pagePath: string) => boolean;
}): string[] {
	const entryFiles = new Set(
		options.pageFiles
			.filter(
				(file) => PAGE_ENTRY_EXTENSIONS.has(path.extname(file)) && options.isBrowserPage(path.resolve(file)),
			)
			.map((file) => path.resolve(file)),
	);
	if (fileSystem.exists(options.srcDir)) {
		for (const { name, isDirectory } of fileSystem.readdir(options.srcDir, { recursive: true })) {
			if (!isDirectory && matchRoleSuffix(name)?.role === 'script')
				entryFiles.add(path.join(options.srcDir, name));
		}
	}
	return [...entryFiles];
}
