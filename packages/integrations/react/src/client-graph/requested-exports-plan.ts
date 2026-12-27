import { Visitor, type ParseResult } from 'oxc-parser';
import { analyzeReachability, isServerOnlySpecifier } from '@ecopages/core/internal/build';
import type { RequestedExports } from '@ecopages/core/integration/browser-graph';
import { REACT_CLIENT_ROOT_CALLEES } from '../plugin/react.constants.ts';
import {
	mergeRequestedExportRules,
	normalizeRequestedExportsKey,
	resolveRequestedExportsKey,
} from './requested-exports-registry.ts';
import { toRealPath } from './foreign-jsx-reach.ts';

/** How a replacement was made: the files it was read from, and the error when it could not be made. */
export type ModuleReplacement = { watchFiles: string[]; error?: unknown };

/** One module as the boundary transforms it: its source after read-file inlining, parsed once. */
export type PlannedModule = {
	source: string;
	program: ParseResult['program'] | undefined;
	/** Whether read-file inlining rewrote `source`. */
	inlined: boolean;
	/** The file each read-file placeholder in `source` stands for, by index (`inlineReadFileSyncCalls`). */
	inlinedFiles: string[];
	/** Set when `source` stands in place of the file's own, which then never loads. */
	replacement?: ModuleReplacement;
};

/**
 * Where an import leads: a module the scan follows, one it leaves alone (a package, an external or a
 * virtual module), or nowhere the build could find.
 */
export type ResolvedImport = { kind: 'module'; filePath: string } | { kind: 'skip' } | { kind: 'unresolved' };

export type RequestedExportsPlanOptions = {
	/** Entry files of the build; the scan starts from them. */
	seeds: Iterable<string>;
	/** Resolves an import the way the build does. */
	resolveImport(specifier: string, importer: string): Promise<ResolvedImport>;
	/** Reads and parses a module the way the boundary transforms it, or `undefined` when it cannot be read. */
	readModule(filePath: string): Promise<PlannedModule | undefined>;
	/** Whether the boundary transforms `filePath`, so its imports pass requested exports on. */
	transforms(filePath: string): boolean;
};

export type RequestedExportsPlan = {
	/** The exports the module's importers use, from the whole graph the scan reached; `undefined` for an entry. */
	requestedExports(filePath: string): RequestedExports | undefined;
	/** Hands the scanned module to its load once; later calls, and modules the scan missed, get `undefined`. */
	takeModule(filePath: string): PlannedModule | undefined;
};

function importSpecifiers(program: ParseResult['program']): string[] {
	const specifiers: string[] = [];
	const add = (source: object | null | undefined) => {
		if (source && 'value' in source && typeof source.value === 'string') specifiers.push(source.value);
	};
	new Visitor({
		ImportDeclaration: ({ source }) => add(source),
		ExportNamedDeclaration: ({ source }) => add(source),
		ExportAllDeclaration: ({ source }) => add(source),
		ImportExpression: ({ source }) => add(source),
		CallExpression: ({ callee, arguments: [source] }) => {
			if (callee.type === 'Identifier' && callee.name === 'require') add(source);
		},
	}).visit(program);
	return specifiers;
}

/** Specifiers of the top-level import and re-export statements, the edges that pass requested exports on. */
function statementSpecifiers(program: ParseResult['program']): Set<string> {
	const specifiers = new Set<string>();
	for (const statement of program.body as any[]) {
		if (
			statement.type === 'ImportDeclaration' ||
			((statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportAllDeclaration') &&
				statement.source)
		) {
			specifiers.add(statement.source.value as string);
		}
	}
	return specifiers;
}

/**
 * The names a replaced module takes from each module it imports, all of which count: nothing prunes its source.
 *
 * @remarks
 * `export *`, a namespace and a dynamic import take every export. A bare import takes none, so it adds nothing to the
 * names another statement takes.
 */
function importedNames(program: ParseResult['program']): Map<string, RequestedExports> {
	const names = new Map<string, RequestedExports>();
	const add = (source: string, name?: { type: string; name?: string }) =>
		mergeRequestedExportRules(
			names,
			source,
			name?.type === 'Identifier' && name.name !== undefined ? new Set([name.name]) : '*',
		);
	new Visitor({
		ImportDeclaration({ source, specifiers }) {
			for (const specifier of specifiers) {
				add(source.value, specifier.type === 'ImportSpecifier' ? specifier.imported : undefined);
			}
		},
		ExportNamedDeclaration({ source, specifiers }) {
			if (source) for (const { local } of specifiers) add(source.value, local);
		},
		ExportAllDeclaration: ({ source }) => add(source.value),
		ImportExpression({ source }) {
			if ('value' in source && typeof source.value === 'string') add(source.value);
		},
	}).visit(program);
	for (const specifier of importSpecifiers(program)) {
		if (!names.has(specifier)) names.set(specifier, '*');
	}
	return names;
}

/** What a module's browser code imports, given the exports its importers use. */
function readReachableImports(
	program: ParseResult['program'],
	{ source, replacement }: PlannedModule,
	filePath: string,
	requested: RequestedExports | undefined,
): Map<string, RequestedExports> {
	if (replacement) return importedNames(program);
	return analyzeReachability(source, filePath, {
		program,
		requestedExports: requested,
		clientRootCallees: REACT_CLIENT_ROOT_CALLEES,
	}).reachableImports;
}

/**
 * Computes, before any module transforms, which exports each module's importers use.
 *
 * @remarks
 * A module's pruning depends on the exports its importers request, so computing them while modules load
 * made the result depend on which importer Rolldown loaded first. The plan starts from the build's entries
 * and follows only the imports a module's browser code reaches, after server-only Page options are set
 * aside, as the boundary's own analysis finds them: a module reached only through a stripped `props`
 * is never loaded, so it requests nothing. A module the boundary does not transform, such as a
 * bootstrap entry, passes every import on and requests nothing. Requested exports flow from importers to
 * imports through a worklist that analyses a module again whenever its requests grow, so a cycle settles on
 * the union of what reaches it. Each module is read and parsed once, and its load reuses that parse. An
 * entry keeps all of its exports, so a build that loads only its entries, such as a development transform,
 * never needs the plan.
 *
 * Imports resolve the way the build resolves them, so a workspace package imported by name is followed like
 * a relative import; installed packages, externals and virtual modules are not. A module reached through
 * an import the registry has no key for (a package name or a tsconfig path alias) keeps all of its exports,
 * as it does when no importer requests anything, and still passes its own imports on. When an import the
 * scan follows resolves nowhere, the plan cannot know what reaches its target, so it requests nothing from
 * any module and every module keeps all of its exports.
 *
 * A replaced module counts by the source it becomes, so what only its original code imports is not
 * reached, and what the new code imports keeps the exports it names.
 */
export async function createRequestedExportsPlan(options: RequestedExportsPlanOptions): Promise<RequestedExportsPlan> {
	const modules = new Map<string, PlannedModule | undefined>();
	const readModule = async (filePath: string) => {
		if (!modules.has(filePath)) modules.set(filePath, await options.readModule(filePath));
		return modules.get(filePath);
	};
	const seeds = new Set([...options.seeds].map(toRealPath));
	const registry = new Map<string, RequestedExports>();
	let complete = true;
	const requestedExports = (filePath: string) =>
		!complete || seeds.has(filePath) ? undefined : registry.get(normalizeRequestedExportsKey(filePath));
	const resolveAll = (specifiers: Iterable<string>, importer: string) =>
		Promise.all(
			[...new Set(specifiers)]
				.filter((specifier) => !isServerOnlySpecifier(specifier))
				.map(async (specifier) => {
					const resolved = await options.resolveImport(specifier, importer);
					if (resolved.kind === 'unresolved') complete = false;
					return [specifier, resolved.kind === 'module' ? resolved.filePath : undefined] as const;
				}),
		).then((entries) => new Map(entries));

	const reached = new Set<string>();
	const queued = new Set<string>();
	const queue: string[] = [];
	const enqueue = (filePath: string) => {
		if (queued.has(filePath)) return;
		queued.add(filePath);
		queue.push(filePath);
	};
	const reach = (filePath: string) => {
		if (reached.has(filePath)) return;
		reached.add(filePath);
		enqueue(filePath);
	};

	for (const seed of [...seeds].sort()) reach(seed);
	while (complete && queue.length > 0) {
		const filePath = queue.shift()!;
		queued.delete(filePath);
		const module = await readModule(filePath);
		if (!module?.program) continue;
		if (!options.transforms(filePath)) {
			for (const target of (await resolveAll(importSpecifiers(module.program), filePath)).values()) {
				if (target) reach(target);
			}
			continue;
		}
		const reachableImports = readReachableImports(module.program, module, filePath, requestedExports(filePath));
		const keyed = statementSpecifiers(module.program);
		const targets = await resolveAll(reachableImports.keys(), filePath);
		for (const [specifier, rules] of reachableImports) {
			const target = targets.get(specifier);
			const key = keyed.has(specifier) ? resolveRequestedExportsKey(filePath, specifier) : undefined;
			if (key && mergeRequestedExportRules(registry, key, rules) && target) enqueue(target);
			if (target) reach(target);
		}
	}

	return {
		requestedExports: (filePath) => requestedExports(toRealPath(filePath)),
		takeModule(filePath) {
			const realPath = toRealPath(filePath);
			const module = modules.get(realPath);
			modules.delete(realPath);
			return module;
		},
	};
}
