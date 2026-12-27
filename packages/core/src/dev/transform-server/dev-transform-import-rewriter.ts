import { path } from '@ecopages/file-system/path';

import { fileSystem } from '@ecopages/file-system';
import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import {
	isBarePackageImportSpecifier,
	projectModuleCandidates,
	resolveProjectModule,
} from '../../plugins/tsconfig-import-resolver.ts';
import { DEV_BUILD_URL_PARAM, DEV_BUILD_VERSION_URL, DEV_RECOVER_EVENT } from '../../hmr/dev-recovery-events.ts';
import {
	DEV_TRANSFORM_URL_PREFIX,
	GRAPH_VERSION_PARAM,
	VENDOR_URL_PREFIX,
	withGraphVersion,
} from '../../hmr/hmr-asset-paths.ts';
import { toInstalledModuleSpecifier } from '../../plugins/package-specifier.ts';
import { readModuleVariant } from '../../build/module-variant.ts';
import type { ModuleVersionUse } from '../../types/dev-transform-types.ts';
import { resolveDevTransformModuleUrl } from './dev-transform-url.ts';
import type { DevModuleAccess } from './dev-module-access.ts';
import { describeDeniedFile, displayAppFile, formatDeniedBrowserFiles } from '../../utils/denied-browser-files.ts';
import { appLogger } from '../../global/app-logger.ts';
import { canonicalPath, canonicalPathOnceDeleted } from './dev-state.ts';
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

/**
 * The name Rolldown gives the global `require` in a module compiled for the browser, which has none. A `require` the
 * module declares itself keeps its name.
 */
const RUNTIME_REQUIRE = '__require';

/** The literal specifiers a compiled module passes to the global `require`. */
function collectRequiredSpecifiers(program: unknown): string[] {
	const specifiers: string[] = [];
	const walk = (node: unknown): void => {
		if (!isRecord(node)) return;
		if (
			node.type === 'CallExpression' &&
			isRecord(node.callee) &&
			node.callee.name === RUNTIME_REQUIRE &&
			Array.isArray(node.arguments)
		) {
			const literal = readStringLiteral(node.arguments[0]);
			if (literal) specifiers.push(literal.value);
		}
		for (const value of Object.values(node)) {
			if (Array.isArray(value)) value.forEach(walk);
			else walk(value);
		}
	};
	walk(program);
	return specifiers;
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

const RECOVERING_IMPORT = '__eco_recovering_import';

/**
 * The function a served module passes the `import()` of a dev module or vendor URL through, appended to the module.
 *
 * @remarks
 * A page that no update has reached names an earlier version, which the server refuses with `409`. A refused module
 * script fires `error` on its element, but a rejected `import()` tells only its caller and carries no status. The
 * function therefore asks {@link DEV_BUILD_VERSION_URL} whether the URL is outdated: a `409` asks the page to reload
 * through the recovery script's budget. The module itself is not requested again, so an import that failed for another
 * reason is not retried, however often its caller asks for it. The answer's body is read, since a browser keeps a
 * request whose body nobody reads open, and with it a connection. The failure still reaches the caller.
 */
export const RECOVERING_IMPORT_HELPER = `function ${RECOVERING_IMPORT}(url, loading) {
	return loading.catch((error) => {
		fetch(${JSON.stringify(`${DEV_BUILD_VERSION_URL}?${DEV_BUILD_URL_PARAM}=`)} + encodeURIComponent(url), { cache: 'no-store' }).then(async (response) => {
			await response.text();
			if (response.status === 409) dispatchEvent(new Event(${JSON.stringify(DEV_RECOVER_EVENT)}));
		}, () => {});
		throw error;
	});
}`;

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
 * A stamped import that is refused reloads the page; see {@link RECOVERING_IMPORT_HELPER}, which comes with it. The
 * loader `load` is a function the importing module passes, so the
 * `import()` stays in that module and keeps its options.
 */
export const VERSIONED_IMPORT_HELPER = `${RECOVERING_IMPORT_HELPER}
function ${VERSIONED_IMPORT}(base, url, load) {
	const text = String(url);
	const target = /^[./]/.test(text) || URL.canParse(text) ? URL.parse(text, base) : null;
	const graph = new URL(base).searchParams.get(${JSON.stringify(GRAPH_VERSION_PARAM)});
	const versioned = [${JSON.stringify(`${DEV_TRANSFORM_URL_PREFIX}/`)}, ${JSON.stringify(`${VENDOR_URL_PREFIX}/`)}];
	if (target === null || graph === null || target.origin !== new URL(base).origin || !versioned.some((prefix) => target.pathname.startsWith(prefix))) return load(text);
	target.searchParams.delete(${JSON.stringify(GRAPH_VERSION_PARAM)});
	target.searchParams.append(${JSON.stringify(GRAPH_VERSION_PARAM)}, graph);
	return ${RECOVERING_IMPORT}(target.href, load(target.href));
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
	/** The imports of `code` when they were read before, so the URLs lead where the crawl that read them went. */
	imports?: BrowserImports;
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

/** One import site of a served module and where it leads, or `undefined` for a URL, which is left as written. */
export type BrowserImport = { site: ImportSite; target: BrowserImportTarget | undefined };

/** One module Worker URL of a served module and the worker file it names. */
export type BrowserWorker = { url: WorkerUrl; path: string };

/** The browser imports of one compiled module: what the dev transform rewrites and serves. */
export type BrowserImports = {
	imports: readonly BrowserImport[];
	workers: readonly BrowserWorker[];
	/** Why the module cannot be served: a project import or Worker URL of it leads to no file, or to a denied one. */
	unresolved?: string;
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
	/** The symlinks that led to a file, as {@link canonicalPathOnceDeleted} names them: deleting one leaves the file in place. */
	links: readonly string[];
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
 * A `require()` of a project file fails in the browser and is left as written, but one of a denied file is reported as
 * an import of it is.
 * A type-only site carries no runtime import and is left out. A Node builtin, a classic worker and a Worker URL with a
 * query throw, as serving the module would. A relative, alias or `#` import or a Worker URL that resolves to no file is
 * `unresolved`, as it fails a build, and is returned with the files whose creation resolves it.
 */
export function readBrowserImports(code: string, sourcePath: string, projectRoot: string): BrowserImports {
	const normalizedSource = path.resolve(sourcePath);
	const parseResult = parseModuleSource(normalizedSource, code, {
		sourceType: 'module',
		lang: path.extname(normalizedSource).endsWith('x') ? 'tsx' : 'ts',
	});
	const { workers, unbundledWorkers, resolutionInputs, links, ...workerErrors } = readWorkers(
		parseResult.program,
		code,
		normalizedSource,
		projectRoot,
	);
	let { unresolved } = workerErrors;
	const imports: BrowserImport[] = [];
	const computedImports = versionComputedImports(code, parseResult.program);
	for (const site of collectImportSites(parseResult.program)) {
		if (site.isTypeOnly) continue;
		const { target, read } = resolveImportTarget(site.specifier, normalizedSource, projectRoot);
		imports.push({ site, target });
		if (!target && !isUrlSpecifier(site.specifier)) {
			unresolved ??= `[dev-transform] Could not resolve ${JSON.stringify(site.specifier)} imported in ${normalizedSource}.`;
		}
		if (target?.kind !== 'vendor') {
			const found = resolutionInputsOf(projectRoot, normalizedSource, site.specifier, target?.path, read);
			resolutionInputs.push(...found.inputs);
			links.push(...found.links);
		}
	}
	const required = readRequiredFiles(parseResult.program, code, normalizedSource, projectRoot);
	resolutionInputs.push(...required.resolutionInputs);
	links.push(...required.links);
	const files = [
		...imports.flatMap(({ target }) => (target?.kind === 'module' ? [target.path] : [])),
		...workers.map((worker) => worker.path),
		...required.files,
	];
	unresolved = describeDeniedImports(files, normalizedSource, projectRoot) ?? unresolved;
	return { imports, workers, unresolved, unbundledWorkers, resolutionInputs, links, computedImports };
}

/** The project files a compiled module passes to `require()`; see {@link readBrowserImports}. */
function readRequiredFiles(
	program: unknown,
	code: string,
	sourcePath: string,
	projectRoot: string,
): { files: string[]; resolutionInputs: string[]; links: string[] } {
	const files: string[] = [];
	const resolutionInputs: string[] = [];
	const links: string[] = [];
	if (!code.includes(RUNTIME_REQUIRE)) return { files, resolutionInputs, links };
	for (const specifier of collectRequiredSpecifiers(program)) {
		if (isUrlSpecifier(specifier) || isBarePackageImportSpecifier(specifier, projectRoot)) continue;
		const { path: file, read } = resolveProjectModule(projectRoot, sourcePath, specifier, { followBarrel: false });
		if (file) files.push(file);
		const found = resolutionInputsOf(projectRoot, sourcePath, specifier, file, read);
		resolutionInputs.push(...found.inputs);
		links.push(...found.links);
	}
	return { files, resolutionInputs, links };
}

/**
 * The error of a module when `files`, which it imports, requires or starts as a Worker, hold denied ones, as
 * `ecopages build` gives it.
 */
function describeDeniedImports(files: readonly string[], sourcePath: string, projectRoot: string): string | undefined {
	const uses = [...new Set(files)].flatMap((file) => {
		const denied = describeDeniedFile(projectRoot, file);
		return denied === undefined ? [] : [`${displayAppFile(projectRoot, sourcePath)} imports ${denied}`];
	});
	return uses.length === 0 ? undefined : `[dev-transform] ${formatDeniedBrowserFiles(uses.toSorted())}`;
}

/** The module Worker URLs of a compiled module; see {@link readBrowserImports}. */
function readWorkers(
	program: unknown,
	code: string,
	normalizedSource: string,
	projectRoot: string,
): Pick<BrowserImports, 'workers' | 'unbundledWorkers' | 'unresolved'> & {
	resolutionInputs: string[];
	links: string[];
} {
	const workers: BrowserWorker[] = [];
	const unbundledWorkers: WorkerUrl[] = [];
	const resolutionInputs: string[] = [];
	const links: string[] = [];
	let unresolved: string | undefined;
	if (!WORKER_CONSTRUCTOR_PATTERN.test(code)) return { workers, unbundledWorkers, resolutionInputs, links };
	for (const url of findWorkerUrls(program, code)) {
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
		const found = resolutionInputsOf(projectRoot, normalizedSource, url.specifier, workerPath, resolution.read);
		resolutionInputs.push(...found.inputs);
		links.push(...found.links);
		if (!workerPath) {
			unresolved ??= `[dev-transform] Could not resolve the ${url.constructorName} URL ${JSON.stringify(url.specifier)} in ${normalizedSource}.`;
			continue;
		}
		workers.push({ url, path: workerPath });
	}
	return { workers, unbundledWorkers, resolutionInputs, links, unresolved };
}

/** Whether `specifier` is a URL a browser loads as written: an absolute path, or one with a scheme. */
function isUrlSpecifier(specifier: string): boolean {
	return path.isAbsolute(specifier) || specifier.startsWith('/') || /^[a-z][\w+.-]*:/iu.test(specifier);
}

/**
 * What `specifier` resolving to `resolvedPath` depends on besides that file: the files the resolver `read`, and the
 * candidates that do not exist ahead of it, or all of them when it resolves to no file. `links` holds the symlink it came through.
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
): { inputs: string[]; links: string[] } {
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
	const absent = candidates.slice(0, index).filter((candidate) => !fileSystem.exists(candidate));
	const winner = candidates[index];
	const inputs = [...read, ...absent];
	if (winner === undefined) return { inputs, links: [] };
	const link = canonicalPathOnceDeleted(winner);
	return { inputs, links: link === canonicalPath(winner) ? [] : [link] };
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
	const variant = readModuleVariant(specifier);
	const withoutQuery = variant ? specifier.replace(/\?.*$/u, '') : specifier;
	const absolute = resolveAbsoluteModulePath(withoutQuery);
	if (absolute && !variant && isInstalledScript(absolute)) {
		return { target: { kind: 'vendor', specifier: absolute }, read: [] };
	}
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
	const { imports, workers, unresolved, unbundledWorkers, computedImports } =
		options.imports ?? readBrowserImports(options.code, normalizedSource, options.projectRoot);
	if (unresolved !== undefined) throw new Error(unresolved);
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
	const sites = imports.flatMap(({ site }, index) => {
		const resolved = resolvedSpecifiers[index];
		return resolved ? [{ site, resolved, index }] : [];
	});
	for (const { site, resolved, index } of sites) {
		edits.push(...rewriteSite(options.code, site, resolved, index, normalizedSource));
	}
	edits.push(...computedImports);

	edits.sort((left, right) => right.start - left.start);
	let code = options.code;
	for (const edit of edits) {
		code = `${code.slice(0, edit.start)}${edit.replacement}${code.slice(edit.end)}`;
	}

	const helper = findImportHelper(
		computedImports.length > 0,
		sites.some(({ site }) => site.expression !== undefined),
	);
	return {
		code: helper === undefined ? code : `${code}\n${helper}\n`,
		dependencies: [...dependencies],
		moduleVersions,
	};
}

/** The function a served module needs for its `import()` calls; the one for computed URLs brings the other with it. */
function findImportHelper(computesUrls: boolean, importsLiterals: boolean): string | undefined {
	if (computesUrls) return VERSIONED_IMPORT_HELPER;
	return importsLiterals ? RECOVERING_IMPORT_HELPER : undefined;
}

/** The edits that point one import site of `code` at the URL it resolved to. */
function rewriteSite(
	code: string,
	site: ImportSite,
	resolved: ResolvedSpecifier,
	index: number,
	sourcePath: string,
): ImportEdit[] {
	const quote = code[site.literal.start] === "'" ? "'" : '"';
	const quotedSpecifier = `${quote}${resolved.specifier}${quote}`;
	const interop = resolved.commonJs ? rewriteCommonJsSite(site, quotedSpecifier, index, sourcePath) : undefined;
	if (interop) return [interop];
	if (!site.expression) return [{ ...site.literal, replacement: quotedSpecifier }];
	const { start, end } = site.expression;
	const call = code.slice(start, site.literal.start);
	return [
		{
			start,
			end: site.literal.end,
			replacement: `${RECOVERING_IMPORT}(${quotedSpecifier}, ${call}${quotedSpecifier}`,
		},
		{ start: end - 1, end, replacement: '))' },
	];
}

/**
 * @remarks
 * Plain-module discovery imports the Eco Components of plain modules by absolute file path, so a module
 * whose plain imports reach a Component carries such a specifier into the browser.
 */
function resolveAbsoluteModulePath(specifier: string): string | undefined {
	return path.isAbsolute(specifier) && fileSystem.exists(specifier) ? path.resolve(specifier) : undefined;
}

/**
 * Whether `file` is a script of an installed package, which the browser gets from the vendor graph.
 *
 * @remarks
 * A module that names such a file by its path, as the code Ecopages generates does, must get the instance a bare import
 * of the package gives. A workspace package linked into `node_modules` is served as the app's own modules are.
 */
function isInstalledScript(file: string): boolean {
	return /\.[cm]?[jt]sx?$/u.test(file) && toInstalledModuleSpecifier(canonicalPath(file)) !== undefined;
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
			replacement: `${RECOVERING_IMPORT}(${quotedSpecifier}, import(${quotedSpecifier})).then(${namespace})`,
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
