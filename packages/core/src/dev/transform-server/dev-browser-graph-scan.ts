import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';

import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import {
	isBarePackageImportSpecifier,
	resolveBarePackageBrowserEntry,
	resolveProjectModulePath,
} from '../../plugins/tsconfig-import-resolver.ts';
import { collectImportSites, type ImportSite } from './dev-transform-import-rewriter.ts';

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

const SERVER_ONLY_ROLE_SEGMENT = '.server.';

/**
 * Enumerates the bare package imports of the app's browser modules before the dev server answers.
 *
 * @remarks
 * The scan reads each entry file and follows its static imports through project modules, stopping at
 * what the browser never reaches: a bare specifier itself (the vendor build follows its own imports), a
 * Node builtin, a `.server.` Role Suffix, and project files that are not browser module source. Every bare
 * import is recorded as a vendor entry, whatever file it resolves to, since the dev transform sends each one to
 * the vendor graph: a package stylesheet or data file is an entry like a package module. A bare import whose
 * specifier resolves to a project source file, such as a linked workspace package the dev transform serves at an
 * `@fs` URL, is also followed, so its own imports are enumerated from its directory.
 *
 * A file the scan cannot parse, such as a JavaScript module with a syntax error, is reported in
 * `unreadable` and left out: its imports are discovered the way they were before the scan, when the
 * module is first served. A Markdown document's parser reports errors for its prose, so a Markdown file
 * counts as read when its import sites came out.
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

	while (pending.length > 0) {
		const modulePath = pending.pop();
		if (!modulePath || scan.visited.has(modulePath) || scan.unreadable.includes(modulePath)) continue;
		if (!fileSystem.exists(modulePath)) continue;

		const sites = readModuleImportSites(modulePath);
		if (!sites) {
			scan.unreadable.push(modulePath);
			continue;
		}

		scan.visited.set(modulePath, fileSystem.hash(modulePath));
		const resolveDir = resolveImporterDir(modulePath);
		for (const site of sites) {
			const followed = followImportSite(site, options.projectRoot, modulePath, resolveDir, scan.entrySources);
			if (followed) pending.push(followed);
		}
	}

	return { entrySources: [...scan.entrySources.values()], visited: scan.visited, unreadable: scan.unreadable };
}

/** The import sites of one module, or `undefined` when the scan cannot read its imports. */
function readModuleImportSites(modulePath: string): readonly ImportSite[] | undefined {
	const source = readModuleSource(modulePath);
	if (source === undefined) return undefined;
	try {
		const parsed = parseModuleSource(modulePath, stripFrontmatter(modulePath, source), {
			lang: parseLang(modulePath),
		});
		const isMarkdown = ['.mdx', '.md'].includes(path.extname(modulePath));
		if (!isMarkdown && parsed.errors.length > 0) throw new Error(parsed.errors[0]?.message ?? 'unparsable module');
		return collectImportSites(parsed.program);
	} catch {
		return undefined;
	}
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
): undefined {
	entrySources.set(`${specifier}\0${resolveDir}`, { specifier, resolveDir });
	return undefined;
}

function parseLang(modulePath: string): 'ts' | 'tsx' {
	return path.extname(modulePath).endsWith('x') ? 'tsx' : 'ts';
}

/** The source of a browser module, with a Markdown document's leading frontmatter removed for parsing. */
function readModuleSource(modulePath: string): string | undefined {
	try {
		return fileSystem.readFileSync(modulePath);
	} catch {
		return undefined;
	}
}

function stripFrontmatter(modulePath: string, source: string): string {
	const extension = path.extname(modulePath);
	if (extension !== '.mdx' && extension !== '.md') return source;
	if (!source.startsWith('---')) return source;
	const end = source.indexOf('\n---', 3);
	if (end === -1) return source;
	const after = source.indexOf('\n', end + 1);
	return after === -1 ? '' : source.slice(after + 1);
}

/**
 * Whether a module is browser module source the dev transform may serve.
 *
 * @remarks
 * A `.server.` Role Suffix module never is. Stylesheets, data files and other non-JS imports stop the
 * walk: the stylesheet service and the vendor build own them.
 */
function isBrowserModuleSource(resolvedPath: string): boolean {
	const extension = path.extname(resolvedPath);
	if (!BROWSER_MODULE_EXTENSIONS.has(extension)) return false;
	const stem = path.basename(resolvedPath, extension);
	return !stem.includes(SERVER_ONLY_ROLE_SEGMENT);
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

/** A directory with its symlinks resolved, as the vendor registry resolves importers. */
function resolveImporterDir(importer: string): string {
	try {
		return fileSystem.realpath(path.dirname(path.resolve(importer)));
	} catch {
		return path.resolve(path.dirname(importer));
	}
}

const BROWSER_SCRIPT_FILE = /\.script\.(?:ts|tsx|js|jsx)$/u;

/**
 * Collects the browser entry files the graph scan starts from.
 *
 * @remarks
 * They are the source files of the Page Filesystem Routes and every Browser Script under the app source,
 * which the `.script.` Role Suffix names. A page or script created after the last scan joins through the
 * same rule.
 */
export function collectBrowserGraphEntryFiles(options: { srcDir: string; pageFiles: readonly string[] }): string[] {
	const entryFiles = new Set(options.pageFiles.map((file) => path.resolve(file)));
	if (fileSystem.exists(options.srcDir)) {
		for (const { name, isDirectory } of fileSystem.readdir(options.srcDir, { recursive: true })) {
			if (!isDirectory && BROWSER_SCRIPT_FILE.test(name)) entryFiles.add(path.join(options.srcDir, name));
		}
	}
	return [...entryFiles];
}
