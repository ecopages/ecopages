import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { TsconfigCache, transformSync } from 'rolldown/utils';

import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import {
	isBarePackageImportSpecifier,
	resolveBarePackageBrowserEntry,
	resolveProjectModulePath,
} from '../../plugins/tsconfig-import-resolver.ts';
import { isServerOnlyModuleSpecifier, matchRoleSuffix } from '../../utils/file-roles.ts';
import { collectImportSites, type ImportSite } from './dev-transform-import-rewriter.ts';
import { resolveImporterDir } from './dev-transform-vendor-registry.ts';

/** A bare specifier and the directory an importer resolved it from, as the vendor registry stores them. */
export type BrowserGraphEntrySource = {
	specifier: string;
	resolveDir: string;
};

/** The result of one scan of the app's browser module graph. */
export type BrowserGraphScan = {
	/** The bare-import sources the scan enumerated, including a re-scan's unchanged module imports. */
	entrySources: BrowserGraphEntrySource[];
	/** Every module the scan read, keyed by path, with the source hash it was read at. */
	visited: ReadonlyMap<string, string>;
	/** Files the scan could not read as a browser module, so their imports are not enumerated. */
	unreadable: readonly string[];
};

/** The source extensions the dev transform serves as browser modules. */
const BROWSER_MODULE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.mdx']);

/** What a Page may be besides a browser module: a Markdown Page the MDX plugin opts in, which the transform serves too. */
const PAGE_ENTRY_EXTENSIONS = new Set([...BROWSER_MODULE_EXTENSIONS, '.md']);

/**
 * Enumerates the bare package imports of the app's browser modules before the dev server answers.
 *
 * @remarks
 * The scan compiles each entry file's TypeScript and JSX as the dev transform does, so imports the compile adds,
 * such as a JSX runtime, are enumerated and imports used only as types are not, and follows the static imports
 * of the output through project modules, stopping at
 * what the browser never reaches: a bare specifier itself (the vendor build follows its own imports), a
 * Node builtin, a `.server.` Role Suffix, and project files that are not browser module source. Every bare
 * import is recorded as a vendor entry, whatever file it resolves to, since the dev transform sends each one to
 * the vendor graph: a package stylesheet or data file is an entry like a package module. A bare import whose
 * specifier resolves to a project source file, such as a linked workspace package the dev transform serves at an
 * `@fs` URL, is also followed, so its own imports are enumerated from its directory.
 *
 * A file the scan cannot parse, such as a JavaScript module with a syntax error, is reported in
 * `unreadable` and left out: its imports are discovered the way they were before the scan, when the
 * module is first served. An MDX document is read for its ESM blocks only, as MDX defines them.
 */
export async function scanBrowserGraphEntries(options: {
	projectRoot: string;
	entryFiles: readonly string[];
}): Promise<BrowserGraphScan> {
	const scan = {
		entrySources: new Map<string, BrowserGraphEntrySource>(),
		visited: new Map<string, string>(),
		unreadable: [] as string[],
	};
	const pending = [...new Set(options.entryFiles.map((file) => path.resolve(file)))];
	const tsconfigs = new TsconfigCache();

	while (pending.length > 0) {
		const modulePath = pending.pop();
		if (!modulePath || scan.visited.has(modulePath) || scan.unreadable.includes(modulePath)) continue;
		if (!fileSystem.exists(modulePath)) continue;

		const sourceHash = fileSystem.hash(modulePath);
		const sites = readModuleImportSites(modulePath, tsconfigs);
		if (!sites) {
			scan.unreadable.push(modulePath);
			continue;
		}

		scan.visited.set(modulePath, sourceHash);
		const resolveDir = resolveImporterDir(modulePath);
		for (const site of sites) {
			const followed = followImportSite(site, options.projectRoot, modulePath, resolveDir, scan.entrySources);
			if (followed) pending.push(followed);
		}
	}

	return { entrySources: [...scan.entrySources.values()], visited: scan.visited, unreadable: scan.unreadable };
}

/** The import sites of one module, or `undefined` when the scan cannot read its imports. */
function readModuleImportSites(modulePath: string, tsconfigs: TsconfigCache): readonly ImportSite[] | undefined {
	const source = readModuleSource(modulePath);
	if (source === undefined) return undefined;
	try {
		if (isMdxDocument(modulePath)) {
			const esm = extractMdxEsm(source);
			if (esm === undefined) return undefined;
			const parsed = parseModuleSource(modulePath, esm, {
				lang: path.extname(modulePath) === '.mdx' ? 'tsx' : 'ts',
			});
			if (parsed.errors.length > 0) return undefined;
			return collectImportSites(parsed.program);
		}
		const code = compileModuleSource(modulePath, source, tsconfigs);
		if (code === undefined) return undefined;
		const parsed = parseModuleSource(modulePath, code, { lang: 'js' });
		if (parsed.errors.length > 0) return undefined;
		return collectImportSites(parsed.program);
	} catch {
		return undefined;
	}
}

/**
 * Compiles a module's TypeScript and JSX as the dev transform's build does, or returns `undefined` when it does
 * not compile.
 *
 * @remarks
 * The served module is the compile's output, not the source, so its imports are what the scan enumerates. The
 * compile adds the JSX runtime import of the `jsxImportSource` the nearest tsconfig or a file pragma names,
 * whichever Integration renders the module, and drops imports used only as types. Both read the tsconfig the
 * same way, since Rolldown resolves it for each file by default. Helpers are external because the build inlines
 * the ones it needs instead of importing them. Imports an Integration's own plugins add are not seen here: the
 * Integration declares them through `getVendorEntries`.
 */
function compileModuleSource(modulePath: string, source: string, tsconfigs: TsconfigCache): string | undefined {
	const compiled = transformSync(modulePath, source, { tsconfig: true, helpers: { mode: 'External' } }, tsconfigs);
	return compiled.errors.length > 0 ? undefined : compiled.code;
}

/**
 * Reads one import site of a scanned module.
 *
 * @returns The resolved path to follow into, or `undefined` when the import stops the walk.
 */
function followImportSite(
	site: ImportSite,
	projectRoot: string,
	modulePath: string,
	resolveDir: string,
	entrySources: Map<string, BrowserGraphEntrySource>,
): string | undefined {
	if (site.isTypeOnly || site.specifier.startsWith('node:')) return undefined;

	const isProjectSpecifier =
		site.specifier.startsWith('.') || !isBarePackageImportSpecifier(site.specifier, projectRoot);
	if (isProjectSpecifier) {
		const resolvedPath = resolveProjectModulePath(projectRoot, modulePath, site.specifier);
		return resolvedPath && isBrowserModuleSource(resolvedPath) ? resolvedPath : undefined;
	}

	recordEntrySource(entrySources, site.specifier, resolveDir);
	const resolvedPath = resolveBarePackageBrowserEntry(projectRoot, site.specifier, resolveDir)?.path;
	return resolvedPath && isBrowserModuleSource(resolvedPath) && isWorkspaceSource(resolvedPath)
		? resolvedPath
		: undefined;
}

function recordEntrySource(
	entrySources: Map<string, BrowserGraphEntrySource>,
	specifier: string,
	resolveDir: string,
): void {
	entrySources.set(`${specifier}\0${resolveDir}`, { specifier, resolveDir });
}

function readModuleSource(modulePath: string): string | undefined {
	try {
		return fileSystem.readFileSync(modulePath);
	} catch {
		return undefined;
	}
}

function isMdxDocument(modulePath: string): boolean {
	const extension = path.extname(modulePath);
	return extension === '.mdx' || extension === '.md';
}

/** The document without its leading frontmatter, which is YAML and never part of the module. */
function stripFrontmatter(source: string): string {
	if (!source.startsWith('---')) return source;
	const end = source.indexOf('\n---', 3);
	if (end === -1) return source;
	const after = source.indexOf('\n', end + 1);
	return after === -1 ? '' : source.slice(after + 1);
}

/**
 * The ESM blocks of an MDX document, which are all of it that parses as a module.
 *
 * @remarks
 * MDX starts a block at a line that begins with `import` or `export` and follows a blank line or the start of
 * the document, outside a fenced code block, and ends it at the next blank line. A fence closes on a marker of
 * the same character, at least as long, with no text after it. The rest is prose, which a module parser would
 * reject.
 *
 * A line that begins with `import` or `export` where no block can start, such as after a heading, is prose to
 * this reading but may be an ESM block to the MDX compiler, so the document is not read at all: its imports are
 * discovered when it is first served, which is safer than recording it as enumerated with imports missing.
 */
function extractMdxEsm(source: string): string | undefined {
	const blocks: string[] = [];
	let fence: string | undefined;
	let inBlock = false;
	let afterBlank = true;
	for (const line of stripFrontmatter(source).split(/\r?\n/u)) {
		const blank = line.trim() === '';
		const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
		if (fence !== undefined) {
			if (closesFence(fence, marker)) fence = undefined;
		} else if (marker) {
			fence = marker[1];
			inBlock = false;
		} else {
			const esmLine = /^(?:import|export)\b/u.test(line);
			if (esmLine && !inBlock && !afterBlank) return undefined;
			inBlock = !blank && (inBlock || esmLine);
			if (inBlock) blocks.push(line);
		}
		afterBlank = blank;
	}
	return blocks.join('\n');
}

/** Whether a fence line closes the open fence: the same character, at least as long, with no text after it. */
function closesFence(open: string, line: RegExpExecArray | null): boolean {
	const marker = line?.[1];
	return marker !== undefined && marker[0] === open[0] && marker.length >= open.length && line?.[2]?.trim() === '';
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
 * Whether a module is project source the dev transform may serve at its own URL.
 *
 * @remarks
 * An installed package is not: the vendor build follows its imports, so the walk stops at it. A linked
 * workspace package is, because the dev transform serves its files at `@fs` URLs and resolves their bare
 * imports like any browser module's.
 */
function isWorkspaceSource(resolvedPath: string): boolean {
	return !resolvedPath.replaceAll('\\', '/').includes('/node_modules/');
}

/**
 * Collects the browser entry files the graph scan starts from.
 *
 * @remarks
 * They are the browser module source files of the Page Filesystem Routes, which leaves out an HTML Page, and
 * every Browser Script under the app source, which the `.script.` Role Suffix names. A page or script created after the last scan joins through the
 * same rule.
 */
export function collectBrowserGraphEntryFiles(options: { srcDir: string; pageFiles: readonly string[] }): string[] {
	const entryFiles = new Set(
		options.pageFiles
			.filter((file) => PAGE_ENTRY_EXTENSIONS.has(path.extname(file)))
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
