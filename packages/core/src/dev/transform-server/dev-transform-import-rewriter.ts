import { path } from '@ecopages/file-system/path';

import { fileSystem } from '@ecopages/file-system';
import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import {
	isBarePackageImportSpecifier,
	projectModuleCandidates,
	resolveProjectModulePath,
} from '../../plugins/tsconfig-import-resolver.ts';
import { withGraphVersion } from '../../hmr/hmr-asset-paths.ts';
import type { ModuleVersionUse } from '../../types/dev-transform-types.ts';
import { resolveDevTransformModuleUrl } from './dev-transform-url.ts';
import { appLogger } from '../../global/app-logger.ts';
import { canonicalPath } from './dev-state.ts';
import {
	type WorkerUrl,
	WORKER_CONSTRUCTOR_PATTERN,
	findWorkerUrls,
	formatClassicWorkerError,
	formatUnbundledWorkerWarning,
	formatWorkerUrlQueryError,
	isUnbundledWorkerUrl,
} from '../../build/worker-urls.ts';

/**
 * The browser-importable dev-transform URL of a module, without the vendor graph version.
 *
 * @remarks
 * A transitive import keeps its pathname, so a version query makes the browser's module map treat the updated
 * dependency as a new module without a full page reload; see {@link ModuleVersionIndex}. The browser names a module
 * instance by its whole URL, so the parameters are always in this order: `v`, `eco-variant`, then `g`, which
 * {@link withGraphVersion} appends. An HMR update imports the URL the server issues with the document's `g`, and the
 * importers of the module import the same one.
 */
export function versionedDevTransformModuleUrl(baseUrl: string, version?: string, variant?: string): string {
	const query = [version === undefined ? '' : `v=${version}`, variant ? `eco-variant=${variant}` : '']
		.filter(Boolean)
		.join('&');
	return query === '' ? baseUrl : `${baseUrl}?${query}`;
}

/** The version of the module at an absolute path that its URL names, or `undefined` for one the server has not read. */
export type ModuleVersion = (resolvedPath: string, variant?: string) => string | undefined;

type ImportEdit = {
	start: number;
	end: number;
	replacement: string;
};

type StringLiteralNode = {
	start: number;
	end: number;
	value: string;
};

/** The served URL of a bare import, and whether the vendor build found its module to be CommonJS. */
export type VendorImport = {
	url: string;
	commonJs: boolean;
};

/** A module specifier and, for a static import or re-export with a source, the declaration that holds it. */
export type ImportSite = {
	specifier: string;
	/** The bounds of the specifier literal, for rewriters that replace it. */
	literal: { start: number; end: number };
	/** `true` for a type-only import or re-export, which carries no runtime import. */
	isTypeOnly: boolean;
	/** The `import(...)` call of a dynamic import. */
	expression?: { start: number; end: number };
	/** The declaration node, for rewriters that edit it. */
	declaration?: Record<string, unknown>;
};

/** The import, re-export and literal dynamic import sites of a parsed module. */
export function collectImportSites(program: unknown): readonly ImportSite[] {
	const sites: ImportSite[] = [];
	const walk = (node: unknown): void => {
		if (!isRecord(node)) {
			return;
		}

		if (
			node.type === 'ImportDeclaration' ||
			node.type === 'ExportNamedDeclaration' ||
			node.type === 'ExportAllDeclaration'
		) {
			const literal = readStringLiteral(node.source);
			if (literal) {
				sites.push({
					specifier: literal.value,
					literal: { start: literal.start, end: literal.end },
					isTypeOnly: node.importKind === 'type' || node.exportKind === 'type',
					declaration: node,
				});
			}
		}

		if (node.type === 'ImportExpression') {
			const literal = readStringLiteral(node.source);
			if (literal && typeof node.start === 'number' && typeof node.end === 'number') {
				sites.push({
					specifier: literal.value,
					literal: { start: literal.start, end: literal.end },
					isTypeOnly: false,
					expression: { start: node.start, end: node.end },
				});
			}
		}

		for (const value of Object.values(node)) {
			if (Array.isArray(value)) {
				for (const child of value) {
					walk(child);
				}
			} else {
				walk(value);
			}
		}
	};

	walk(program);
	return sites;
}

type ResolvedSpecifier = {
	specifier: string;
	commonJs: boolean;
};

type RewriteModuleImportsOptions = {
	code: string;
	sourcePath: string;
	srcDir: string;
	projectRoot: string;
	extraModuleRoots?: readonly string[];
	resolveVendorImport: (specifier: string) => Promise<VendorImport>;
	moduleVersion?: ModuleVersion;
	/** The vendor graph version every URL of the module is written for; see {@link withGraphVersion}. */
	graphVersion: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
	return Boolean(value) && typeof value === 'object';
}

function readStringLiteral(node: unknown): StringLiteralNode | undefined {
	if (!isRecord(node)) {
		return undefined;
	}

	if (node.type !== 'StringLiteral' && node.type !== 'Literal') {
		return undefined;
	}

	if (typeof node.value !== 'string' || typeof node.start !== 'number' || typeof node.end !== 'number') {
		return undefined;
	}

	return { start: node.start, end: node.end, value: node.value };
}

/** Where one import of a served module leads: a bare import goes to the vendor graph, any other to a module file. */
export type BrowserImportTarget =
	{ kind: 'vendor'; specifier: string } | { kind: 'module'; path: string; variant?: string };

/** One import site of a served module and where it leads, or `undefined` when it resolves to nothing. */
export type BrowserImport = { site: ImportSite; target: BrowserImportTarget | undefined };

/** One module Worker URL of a served module and the worker file it names. */
export type BrowserWorker = { url: WorkerUrl; path: string };

/** The browser imports of one compiled module: what the dev transform rewrites and serves. */
export type BrowserImports = {
	imports: readonly BrowserImport[];
	workers: readonly BrowserWorker[];
	/** Worker URLs that are not relative literals, which stay as written. */
	unbundledWorkers: readonly WorkerUrl[];
	/**
	 * The files that do not exist and that, once they do, change what a project import resolves to: every candidate
	 * of an import that resolves to no file, and the candidates ahead of the file an import resolves to, such as a
	 * `local` file a `paths` alias tries before its `default`. Creating one makes the importer compile again; see
	 * `projectModuleCandidates`.
	 */
	shadowing: readonly string[];
};

/**
 * Reads the browser imports of a compiled module the way the dev transform serves them.
 *
 * @remarks
 * This is the one reading of a module's imports: the rewriter turns its result into URLs, and the browser graph
 * crawl follows it, so the two agree on every module by construction. It covers static imports and re-exports,
 * literal dynamic `import()` calls, and relative module Worker URLs (`new Worker(new URL('./w.ts', import.meta.url))`).
 * A type-only site carries no runtime import and is left out. A Node builtin, a classic worker, a Worker URL with a
 * query and a Worker URL that resolves to no file throw, as serving the module would.
 */
export function readBrowserImports(code: string, sourcePath: string, projectRoot: string): BrowserImports {
	const normalizedSource = path.resolve(sourcePath);
	const parseResult = parseModuleSource(normalizedSource, code, {
		sourceType: 'module',
		lang: path.extname(normalizedSource).endsWith('x') ? 'tsx' : 'ts',
	});
	const workers: BrowserWorker[] = [];
	const unbundledWorkers: WorkerUrl[] = [];
	if (WORKER_CONSTRUCTOR_PATTERN.test(code)) {
		for (const url of findWorkerUrls(parseResult.program, code)) {
			if (url.kind === 'classic') throw new Error(formatClassicWorkerError(url, normalizedSource));
			if (url.kind === 'query') throw new Error(formatWorkerUrlQueryError(url, normalizedSource));
			if (isUnbundledWorkerUrl(url)) {
				unbundledWorkers.push(url);
				continue;
			}
			const workerPath = resolveProjectModulePath(projectRoot, normalizedSource, url.specifier);
			if (!workerPath) {
				throw new Error(
					`[dev-transform] Could not resolve the ${url.constructorName} URL ${JSON.stringify(url.specifier)} in ${normalizedSource}.`,
				);
			}
			workers.push({ url, path: workerPath });
		}
	}
	const imports = collectImportSites(parseResult.program)
		.filter((site) => !site.isTypeOnly)
		.map((site) => ({ site, target: resolveImportTarget(site.specifier, normalizedSource, projectRoot) }));
	const shadowing = imports.flatMap(({ site, target }) =>
		shadowingCandidates(projectRoot, normalizedSource, site.specifier, target),
	);
	return { imports, workers, unbundledWorkers, shadowing };
}

/**
 * The candidates of an import that win over the file it resolves to, or all of them when it resolves to none.
 *
 * @remarks
 * An import that resolved to a file at a later candidate is tracked through the absent ones before it. When the
 * resolved file is not one of the candidates, as for a barrel the resolver collapsed, every absent candidate is
 * tracked, since which one wins is not known.
 */
function shadowingCandidates(
	projectRoot: string,
	sourcePath: string,
	specifier: string,
	target: BrowserImportTarget | undefined,
): string[] {
	if (target?.kind === 'vendor') return [];
	const candidates = projectModuleCandidates(projectRoot, sourcePath, specifier);
	if (target === undefined) return candidates;
	const resolvedPath = path.resolve(target.path);
	let index = candidates.findIndex((candidate) => path.resolve(candidate) === resolvedPath);
	if (index === -1) {
		const canonical = canonicalPath(resolvedPath);
		index = candidates.findIndex((candidate) => canonicalPath(candidate) === canonical);
	}
	return (index === -1 ? candidates : candidates.slice(0, index)).filter(
		(candidate) => !fileSystem.exists(candidate),
	);
}

/** Where one specifier of `sourcePath` leads; see {@link readBrowserImports}. */
function resolveImportTarget(
	specifier: string,
	sourcePath: string,
	projectRoot: string,
): BrowserImportTarget | undefined {
	if (specifier.startsWith('node:')) {
		throw new Error(
			`[dev-transform] Node builtin "${specifier}" imported from client module ${sourcePath}. ` +
				`Check package "browser" exports / client-graph boundary for the importer.`,
		);
	}
	if (!specifier.startsWith('.') && isBarePackageImportSpecifier(specifier, projectRoot)) {
		return { kind: 'vendor', specifier };
	}
	const variant = /[?&]eco-variant=([\w-]+)/u.exec(specifier)?.[1];
	const withoutQuery = variant ? specifier.replace(/\?.*$/u, '') : specifier;
	const resolvedPath =
		resolveAbsoluteModulePath(withoutQuery) ?? resolveProjectModulePath(projectRoot, sourcePath, withoutQuery);
	return resolvedPath ? { kind: 'module', path: resolvedPath, variant } : undefined;
}

/**
 * Rewrites static and dynamic import specifiers and module Worker URLs to dev-transform or vendor URLs.
 *
 * @remarks
 * Every URL names the vendor graph version it is written for, so the server can refuse a request of a document
 * that holds files of an earlier graph instead of serving it a file of the new one.
 *
 * The sites and their targets come from {@link readBrowserImports}. A project specifier with an `eco-variant`
 * query keeps it on its URL, so the server compiles that module variant. A Worker URL stays an argument of
 * `new URL(..., import.meta.url)`; an absolute path resolves against the page origin. A Worker URL that is not a
 * relative literal is left as written and warned on each compile.
 *
 * Every specifier resolves at once, so the new bare imports of one module join the same vendor build instead of
 * waiting for one build each.
 */
export async function rewriteModuleImports(options: RewriteModuleImportsOptions): Promise<{
	code: string;
	dependencies: string[];
	/** The version each project module the code imports was given, by path. */
	moduleVersions: readonly ModuleVersionUse[];
}> {
	const normalizedSource = path.resolve(options.sourcePath);
	const dependencies = new Set<string>();
	const { imports, workers, unbundledWorkers } = readBrowserImports(
		options.code,
		normalizedSource,
		options.projectRoot,
	);
	for (const url of unbundledWorkers) appLogger.warn(formatUnbundledWorkerWarning(url, normalizedSource));

	const moduleVersions: ModuleVersionUse[] = [];
	const moduleUrl = (resolvedPath: string, variant?: string) => {
		const version = options.moduleVersion?.(resolvedPath, variant);
		moduleVersions.push({ path: resolvedPath, variant, version });
		const baseUrl = resolveDevTransformModuleUrl(options.srcDir, resolvedPath, options.extraModuleRoots);
		return withGraphVersion(versionedDevTransformModuleUrl(baseUrl, version, variant), options.graphVersion);
	};
	const edits: ImportEdit[] = workers.map(({ url, path: workerPath }) => {
		dependencies.add(workerPath);
		return { start: url.start, end: url.end, replacement: JSON.stringify(moduleUrl(workerPath)) };
	});
	const resolvedSpecifiers = await Promise.all(
		imports.map(async ({ target }): Promise<ResolvedSpecifier | undefined> => {
			if (!target) return undefined;
			if (target.kind === 'vendor') {
				const vendor = await options.resolveVendorImport(target.specifier);
				return { specifier: withGraphVersion(vendor.url, options.graphVersion), commonJs: vendor.commonJs };
			}
			dependencies.add(target.path);
			return { specifier: moduleUrl(target.path, target.variant), commonJs: false };
		}),
	);
	for (const [index, { site }] of imports.entries()) {
		const resolved = resolvedSpecifiers[index];
		if (!resolved) {
			continue;
		}

		const quote = options.code[site.literal.start] === "'" ? "'" : '"';
		const quotedSpecifier = `${quote}${resolved.specifier}${quote}`;
		const interop = resolved.commonJs
			? rewriteCommonJsSite(site, quotedSpecifier, index, normalizedSource)
			: undefined;
		if (interop) {
			edits.push(interop);
			continue;
		}
		if (resolved.specifier === site.specifier) {
			continue;
		}

		edits.push({ start: site.literal.start, end: site.literal.end, replacement: quotedSpecifier });
	}

	edits.sort((left, right) => right.start - left.start);
	let code = options.code;
	for (const edit of edits) {
		code = `${code.slice(0, edit.start)}${edit.replacement}${code.slice(edit.end)}`;
	}

	return {
		code,
		dependencies: [...dependencies],
		moduleVersions,
	};
}

/**
 * @remarks
 * Plain-module discovery imports the Eco Components of plain modules by absolute file path, so a module
 * whose plain imports reach a Component carries such a specifier into the browser.
 */
function resolveAbsoluteModulePath(specifier: string): string | undefined {
	return path.isAbsolute(specifier) && fileSystem.exists(specifier) ? path.resolve(specifier) : undefined;
}

const IDENTIFIER_NAME = /^[$A-Z_a-z][$\w]*$/u;

/** A name as written in an export clause or a destructuring key; a name that is not an identifier is quoted. */
function toExportName(name: string): string {
	return IDENTIFIER_NAME.test(name) ? name : JSON.stringify(name);
}

function readName(node: unknown): string | undefined {
	if (!isRecord(node)) return undefined;
	if (node.type === 'Identifier' && typeof node.name === 'string') return node.name;
	return readStringLiteral(node)?.value;
}

/**
 * Rewrites an import, re-export or `import()` of a CommonJS vendor so it reads the vendor's default export.
 *
 * @remarks
 * Rolldown emits a CommonJS entry as `export default module.exports` and no named exports, so a named import of it
 * would fail to link. The declaration becomes a default import plus property reads, with the interop the app-wide
 * production build applies to the same import (Rolldown's `__toESM` outside Node mode): named bindings read
 * `module.exports`, and `default` is `module.exports.default` when the module sets `__esModule`, otherwise
 * `module.exports` itself; a namespace holds the properties plus that `default`. The names are read once, when the
 * module evaluates; CommonJS has no live bindings. `import()` resolves to the same namespace. `export * from` cannot
 * list the names, so it keeps its form, re-exports nothing and logs a warning naming the module. A side-effect import
 * keeps its form.
 */
function rewriteCommonJsSite(
	site: ImportSite,
	quotedSpecifier: string,
	index: number,
	sourcePath: string,
): ImportEdit | undefined {
	const local = `__eco_cjs_${index}`;
	if (site.expression) {
		const namespace = `(${local}) => ${commonJsNamespace(`${local}.default`)}`;
		return {
			start: site.expression.start,
			end: site.expression.end,
			replacement: `import(${quotedSpecifier}).then(${namespace})`,
		};
	}
	const declaration = site.declaration;
	if (!declaration || typeof declaration.start !== 'number' || typeof declaration.end !== 'number') return undefined;
	if (declaration.type === 'ExportAllDeclaration' && !declaration.exported) {
		appLogger.warn(
			`[dev-transform] ${sourcePath} re-exports ${quotedSpecifier} with \`export *\`, but that vendor is CommonJS and has no named exports, so nothing is re-exported. Re-export the names you need.`,
		);
		return undefined;
	}
	const statements =
		declaration.type === 'ImportDeclaration'
			? rewriteCommonJsImport(declaration, quotedSpecifier, local)
			: rewriteCommonJsReExport(declaration, quotedSpecifier, local);
	return statements
		? { start: declaration.start, end: declaration.end, replacement: statements.join(' ') }
		: undefined;
}

/** The `default` an ES module importer sees for CommonJS `moduleExports`, as Rolldown's `__toESM` gives it. */
function commonJsDefault(moduleExports: string): string {
	return `(${moduleExports} && ${moduleExports}.__esModule ? ${moduleExports}.default : ${moduleExports})`;
}

/** The namespace an ES module importer sees for CommonJS `moduleExports`: its properties plus that `default`. */
function commonJsNamespace(moduleExports: string): string {
	return `({ ...${moduleExports}, default: ${commonJsDefault(moduleExports)} })`;
}

function readSpecifiers(declaration: Record<string, unknown>): Record<string, unknown>[] {
	return Array.isArray(declaration.specifiers) ? declaration.specifiers.filter(isRecord) : [];
}

/** `import D, { a, b as c, default as d }` or `import * as ns` from a CommonJS vendor, read from its default export. */
function rewriteCommonJsImport(
	declaration: Record<string, unknown>,
	quotedSpecifier: string,
	local: string,
): string[] | undefined {
	const specifiers = readSpecifiers(declaration);
	if (specifiers.length === 0) return undefined;
	const statements = [`import ${local} from ${quotedSpecifier};`];
	const properties: string[] = [];
	for (const specifier of specifiers) {
		const localName = readName(specifier.local);
		if (!localName) return undefined;
		const imported =
			specifier.type === 'ImportDefaultSpecifier'
				? 'default'
				: specifier.type === 'ImportNamespaceSpecifier'
					? undefined
					: (readName(specifier.imported) ?? localName);
		if (imported === undefined) {
			statements.push(`const ${localName} = ${commonJsNamespace(local)};`);
		} else if (imported === 'default') {
			statements.push(`const ${localName} = ${commonJsDefault(local)};`);
		} else {
			properties.push(imported === localName ? localName : `${toExportName(imported)}: ${localName}`);
		}
	}
	if (properties.length > 0) statements.push(`const { ${properties.join(', ')} } = ${local};`);
	return statements;
}

/** `export { a, b as c } from` or `export * as ns from` a CommonJS vendor, read from its default export. */
function rewriteCommonJsReExport(
	declaration: Record<string, unknown>,
	quotedSpecifier: string,
	local: string,
): string[] | undefined {
	const statements = [`import ${local} from ${quotedSpecifier};`];
	if (declaration.type === 'ExportAllDeclaration') {
		const exported = readName(declaration.exported);
		if (!exported) return undefined;
		statements.push(
			`const ${local}_ns = ${commonJsNamespace(local)};`,
			`export { ${local}_ns as ${toExportName(exported)} };`,
		);
		return statements;
	}
	for (const [position, specifier] of readSpecifiers(declaration).entries()) {
		const localName = readName(specifier.local);
		const exportedName = readName(specifier.exported) ?? localName;
		if (!localName || !exportedName) return undefined;
		const binding = `${local}_${position}`;
		const value = localName === 'default' ? commonJsDefault(local) : `${local}[${JSON.stringify(localName)}]`;
		statements.push(`const ${binding} = ${value};`, `export { ${binding} as ${toExportName(exportedName)} };`);
	}
	return statements;
}
