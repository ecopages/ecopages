import { path } from '@ecopages/file-system/path';

import { fileSystem } from '@ecopages/file-system';
import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import {
	isBarePackageImportSpecifier,
	projectModuleCandidates,
	resolveProjectModule,
} from '../../plugins/tsconfig-import-resolver.ts';
import { DEV_RECOVER_EVENT } from '../../hmr/dev-recovery-events.ts';
import {
	DEV_TRANSFORM_URL_PREFIX,
	GRAPH_VERSION_PARAM,
	VENDOR_URL_PREFIX,
	withGraphVersion,
} from '../../hmr/hmr-asset-paths.ts';
import type { ModuleVersionUse } from '../../types/dev-transform-types.ts';
import { resolveDevTransformModuleUrl } from './dev-transform-url.ts';
import type { DevModuleAccess } from './dev-module-access.ts';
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

/** A dynamic `import()` whose URL is computed at run time: the call and its URL argument. */
type ComputedImport = { start: number; end: number; source: { start: number; end: number } };

function hasBounds(node: Record<string, unknown>): node is Record<string, unknown> & { start: number; end: number } {
	return typeof node.start === 'number' && typeof node.end === 'number';
}

/** The dynamic `import()` calls of a parsed module whose URL is not a string literal, nested ones included. */
function collectComputedImports(program: unknown): ComputedImport[] {
	const imports: ComputedImport[] = [];
	const walk = (node: unknown): void => {
		if (!isRecord(node)) return;
		const source = node.source;
		if (node.type === 'ImportExpression' && isRecord(source) && hasBounds(node) && hasBounds(source)) {
			if (!readStringLiteral(source)) {
				imports.push({ start: node.start, end: node.end, source: { start: source.start, end: source.end } });
			}
		}
		for (const value of Object.values(node)) {
			if (Array.isArray(value)) value.forEach(walk);
			else walk(value);
		}
	};
	walk(program);
	return imports;
}

const VERSIONED_IMPORT = '__eco_versioned_import';

/**
 * The function a served module loads each `import()` whose URL it computes through, appended to the module.
 *
 * @remarks
 * It works as Vite's `__vite__injectQuery`: the rewriter cannot stamp a URL the code builds at run time, so the
 * module stamps it when it imports. A relative, root-relative or absolute same-origin URL of a dev module or vendor
 * file gets the `g` of the importing module's own URL, `import.meta.url`, in place of any it names, so it loads the
 * graph of the document that loaded the importer. Any other URL, such as a bare specifier, is loaded as written. A
 * module version (`v`) is not added: the module behind a computed URL is not known before it is imported.
 *
 * A stamped import that fails is asked for again, as `recoverRefusedImport()` does for an import of the HMR client:
 * a `409` means the server holds another graph, so the page is asked to reload through the recovery script's budget.
 * The failure still reaches the caller. The loader `load` is a function the importing module passes, so the
 * `import()` stays in that module and keeps its options.
 */
export const VERSIONED_IMPORT_HELPER = `function ${VERSIONED_IMPORT}(base, url, load) {
	const text = String(url);
	const target = /^[./]/.test(text) || URL.canParse(text) ? URL.parse(text, base) : null;
	const graph = new URL(base).searchParams.get(${JSON.stringify(GRAPH_VERSION_PARAM)});
	const versioned = [${JSON.stringify(`${DEV_TRANSFORM_URL_PREFIX}/`)}, ${JSON.stringify(`${VENDOR_URL_PREFIX}/`)}];
	if (target === null || graph === null || target.origin !== new URL(base).origin || !versioned.some((prefix) => target.pathname.startsWith(prefix))) return load(text);
	target.searchParams.delete(${JSON.stringify(GRAPH_VERSION_PARAM)});
	target.searchParams.append(${JSON.stringify(GRAPH_VERSION_PARAM)}, graph);
	return load(target.href).catch((error) => {
		fetch(target, { cache: 'no-store' }).then((response) => {
			if (response.status === 409) dispatchEvent(new Event(${JSON.stringify(DEV_RECOVER_EVENT)}));
		}, () => {});
		throw error;
	});
}`;

/**
 * The edits that load each computed `import()` of `code` through {@link VERSIONED_IMPORT_HELPER}.
 *
 * @remarks
 * `import(url, options)` becomes `helper(import.meta.url, url, (u) => import(u, options))`. The URL expression keeps
 * its place, so an import site inside it is rewritten as usual and no two edits overlap.
 */
function versionComputedImports(code: string, program: unknown): ImportEdit[] {
	return collectComputedImports(program).flatMap(({ start, end, source }) => [
		{ start, end: source.start, replacement: `${VERSIONED_IMPORT}(import.meta.url, ` },
		{
			start: source.end,
			end,
			replacement: `, (__eco_url) => import(__eco_url${code.slice(source.end, end - 1)}))`,
		},
	]);
}

type ResolvedSpecifier = {
	specifier: string;
	commonJs: boolean;
};

type RewriteModuleImportsOptions = {
	code: string;
	sourcePath: string;
	projectRoot: string;
	/**
	 * Which files the server may serve. When the module being rewritten is one the server may read, the modules it
	 * imports are allowed too ({@link DevModuleAccess.allowServedModule}), so a served module authorizes what its
	 * browser graph reaches.
	 */
	access: DevModuleAccess;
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
	 * The files whose creation or change changes what a project import or Worker URL resolves to, each of which makes
	 * the importer compile again: the candidates that do not exist ahead of the file it resolved to, such as a `local`
	 * file a `paths` alias tries before its `default`, or all of them for a specifier that resolves to no file; see
	 * `projectModuleCandidates`. Resolution is by path alone, so an aliased barrel is imported as itself and an edit to
	 * it reaches the importer through the barrel's own version.
	 */
	resolutionInputs: readonly string[];
	/** The edits that load each `import()` whose URL the module computes through {@link VERSIONED_IMPORT_HELPER}. */
	computedImports: readonly ImportEdit[];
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
	const resolutionInputs: string[] = [];
	if (WORKER_CONSTRUCTOR_PATTERN.test(code)) {
		for (const url of findWorkerUrls(parseResult.program, code)) {
			if (url.kind === 'classic') throw new Error(formatClassicWorkerError(url, normalizedSource));
			if (url.kind === 'query') throw new Error(formatWorkerUrlQueryError(url, normalizedSource));
			if (isUnbundledWorkerUrl(url)) {
				unbundledWorkers.push(url);
				continue;
			}
			const resolution = resolveProjectModule(projectRoot, normalizedSource, url.specifier, {
				followBarrel: false,
			});
			const workerPath = resolution.path;
			resolutionInputs.push(
				...resolutionInputsOf(projectRoot, normalizedSource, url.specifier, workerPath, resolution.read),
			);
			if (!workerPath) {
				throw new Error(
					`[dev-transform] Could not resolve the ${url.constructorName} URL ${JSON.stringify(url.specifier)} in ${normalizedSource}.`,
				);
			}
			workers.push({ url, path: workerPath });
		}
	}
	const imports: BrowserImport[] = [];
	const computedImports = versionComputedImports(code, parseResult.program);
	for (const site of collectImportSites(parseResult.program)) {
		if (site.isTypeOnly) continue;
		const { target, read } = resolveImportTarget(site.specifier, normalizedSource, projectRoot);
		imports.push({ site, target });
		if (target?.kind !== 'vendor') {
			resolutionInputs.push(
				...resolutionInputsOf(projectRoot, normalizedSource, site.specifier, target?.path, read),
			);
		}
	}
	return { imports, workers, unbundledWorkers, resolutionInputs, computedImports };
}

/**
 * What `specifier` resolving to `resolvedPath` depends on besides that file: the files the resolver `read`, and the
 * candidates that do not exist ahead of it, or all of them when it resolves to no file.
 *
 * @remarks
 * The resolver reports what it read, such as a barrel it collapsed to its target, and the candidates are the ones it
 * probed, in its order. When the resolved file is not one of the candidates, as for a collapsed barrel, which
 * candidate wins is not known, so every absent candidate is an input.
 */
function resolutionInputsOf(
	projectRoot: string,
	sourcePath: string,
	specifier: string,
	resolvedPath: string | undefined,
	read: readonly string[],
): string[] {
	const candidates = projectModuleCandidates(projectRoot, sourcePath, specifier);
	let index = candidates.length;
	if (resolvedPath !== undefined) {
		const resolved = path.resolve(resolvedPath);
		index = candidates.findIndex((candidate) => path.resolve(candidate) === resolved);
		if (index === -1) {
			const canonical = canonicalPath(resolved);
			index = candidates.findIndex((candidate) => canonicalPath(candidate) === canonical);
		}
		if (index === -1) index = candidates.length;
	}
	return [...read, ...candidates.slice(0, index).filter((candidate) => !fileSystem.exists(candidate))];
}

/**
 * Where one specifier of `sourcePath` leads; see {@link readBrowserImports}.
 *
 * @remarks
 * Resolved by path only (`followBarrel: false`), never by reading the target, so a module the server may not read is not
 * opened to follow a barrel: the server authorizes a module before it reads it.
 */
function resolveImportTarget(
	specifier: string,
	sourcePath: string,
	projectRoot: string,
): { target: BrowserImportTarget | undefined; read: readonly string[] } {
	if (specifier.startsWith('node:')) {
		throw new Error(
			`[dev-transform] Node builtin "${specifier}" imported from client module ${sourcePath}. ` +
				`Check package "browser" exports / client-graph boundary for the importer.`,
		);
	}
	if (!specifier.startsWith('.') && isBarePackageImportSpecifier(specifier, projectRoot)) {
		return { target: { kind: 'vendor', specifier }, read: [] };
	}
	const variant = /[?&]eco-variant=([\w-]+)/u.exec(specifier)?.[1];
	const withoutQuery = variant ? specifier.replace(/\?.*$/u, '') : specifier;
	const absolute = resolveAbsoluteModulePath(withoutQuery);
	const { path: resolvedPath, read } = absolute
		? { path: absolute, read: [] }
		: resolveProjectModule(projectRoot, sourcePath, withoutQuery, { followBarrel: false });
	return { target: resolvedPath ? { kind: 'module', path: resolvedPath, variant } : undefined, read };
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
	const { imports, workers, unbundledWorkers, computedImports } = readBrowserImports(
		options.code,
		normalizedSource,
		options.projectRoot,
	);
	for (const url of unbundledWorkers) appLogger.warn(formatUnbundledWorkerWarning(url, normalizedSource));

	const { access } = options;
	const servesImports = access.authorize(normalizedSource) !== undefined;
	const moduleVersions: ModuleVersionUse[] = [];
	const moduleUrl = (resolvedPath: string, variant?: string) => {
		if (servesImports) access.allowServedModule(resolvedPath);
		const version = options.moduleVersion?.(resolvedPath, variant);
		moduleVersions.push({ path: resolvedPath, variant, version });
		const baseUrl = resolveDevTransformModuleUrl(access, resolvedPath);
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
			return { specifier: moduleUrl(target.path, target.variant), commonJs: target.path.endsWith('.cjs') };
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
	edits.push(...computedImports);

	edits.sort((left, right) => right.start - left.start);
	let code = options.code;
	for (const edit of edits) {
		code = `${code.slice(0, edit.start)}${edit.replacement}${code.slice(edit.end)}`;
	}

	return {
		code: computedImports.length === 0 ? code : `${code}\n${VERSIONED_IMPORT_HELPER}\n`,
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
 * Rewrites an import, re-export or `import()` of a CommonJS module, a vendor or a project `.cjs` file, so it reads the
 * module's default export.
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
			`[dev-transform] ${sourcePath} re-exports ${quotedSpecifier} with \`export *\`, but that module is CommonJS and has no named exports, so nothing is re-exported. Re-export the names you need.`,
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
