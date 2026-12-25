import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { API, ASTNode, FileInfo, Options } from 'jscodeshift';
import jscodeshift from 'jscodeshift';
import { printOptions } from './print-options.ts';

export const parser = 'tsx';

/**
 * The role entries that hold the exports of each former subpath.
 *
 * @remarks
 * A subpath whose exports went to several entries lists them in order of preference: `integration` before
 * `integration/build`, since a production start loads only the first.
 */
const coreEntriesBySubpath: Record<string, string | readonly string[]> = {
	'assets/hashed-browser-asset': 'processor',
	'build/browser-runtime-manifest': 'build',
	'build/browser-runtime-plugin': 'build',
	'build/build-adapter': ['build', 'build/contracts'],
	'build/build-queue': 'build',
	'build/contracts/content-virtual-modules': 'build/contracts',
	'build/contracts/server-only-specifier': 'build/contracts',
	'build/jsx-ownership-plugins': 'build',
	'build/lit-static-render-worker-context': 'build',
	'build/server-module': 'build',
	cache: 'build',
	'client/navigation-scripts': 'client',
	'client/scroll': 'client',
	'client/view-transitions': 'client',
	'config/app-runtime': 'integration',
	constants: 'build',
	'dev-toolbar/define-dev-tool': 'dev-client',
	'dev-toolbar/dev-toolbar-manifest-contract': 'dev-client',
	'dev/development-restart': 'build',
	'dev/transform-server': ['integration', 'integration/build'],
	'diagnostics/request-pipeline-metrics': 'build',
	'eco/page-layout-normalization': 'client',
	hash: 'build',
	'hmr/hmr-entrypoint-output': ['integration', 'integration/build'],
	'hmr/hmr-registered-entrypoints-context': 'integration/build',
	'hmr/hmr-strategy': ['integration', 'integration/build'],
	'internal/finalize-config': 'config',
	'plugins/define-integration': 'integration/build',
	'plugins/integration-plugin': ['integration', 'integration/build', 'build/contracts'],
	'plugins/jsx-import-source.utils': 'integration',
	'plugins/package-specifier': 'build',
	'plugins/processor': ['processor', 'build/contracts'],
	'plugins/tsconfig-import-resolver': ['build', 'processor'],
	'route-renderer/orchestration/custom-element-scripts/custom-element-script-preloader': 'integration',
	'route-renderer/orchestration/custom-element-scripts/custom-element-server-module-importer': 'integration',
	'route-renderer/orchestration/custom-element-scripts/custom-element-ssr-preload-entrypoint': 'integration',
	'route-renderer/orchestration/document-shell/document-shell-render.service': 'integration',
	'route-renderer/orchestration/document-shell/layout-shell-props.service': 'integration',
	'route-renderer/orchestration/foreign-child/component-render-context': 'integration',
	'route-renderer/orchestration/foreign-child/foreign-subtree-execution.service': 'integration',
	'route-renderer/orchestration/integration-renderer': 'integration',
	'route-renderer/orchestration/page-browser-graph/page-browser-graph-merge.utils': 'integration',
	'route-renderer/orchestration/string-markup-renderer': 'integration',
	'route-renderer/page-loading/file-scoped-dependency-components': 'integration',
	'route-renderer/route-renderer': 'integration',
	'router/link-intent': 'client',
	'router/link-navigation-policy': 'client',
	'router/navigation-coordinator': 'client',
	'router/navigation-lifecycle': 'client',
	'router/navigation-pipeline': 'client',
	'services/asset-processing-service': ['integration', 'integration/build'],
	'utils/path-containment': 'build',
	'utils/resolve-entry-file': 'build',
};

/** Core subpaths that no longer exist, with what replaces them; an import of one is reported, never rewritten. */
const removedCoreSubpaths: Record<string, string> = {
	'dev-toolbar/build-error-contract':
		'the build error window events are removed; subscribe with subscribeToBuildErrors() from @ecopages/core/dev-client',
};

function removedSubpathAdvice(specifier: string): string | undefined {
	const prefix = '@ecopages/core/';
	return specifier.startsWith(prefix) ? removedCoreSubpaths[specifier.slice(prefix.length)] : undefined;
}

function entrypointsFor(specifier: string): readonly string[] {
	const prefix = '@ecopages/core/';
	if (!specifier.startsWith(prefix)) {
		return [];
	}

	const entries = coreEntriesBySubpath[specifier.slice(prefix.length)] ?? [];
	return (typeof entries === 'string' ? [entries] : entries).map((entry) => `${prefix}${entry}`);
}

/**
 * The `src` folder of the `@ecopages/core` a file imports: the installed package, or `packages/core` for a file of the
 * Ecopages repository.
 *
 * @remarks
 * The published package holds the same tree as declarations. A core older than the role entries has no Client entry,
 * so it is not found.
 */
function findCoreSourceRoot(filePath: string): string | undefined {
	let directory = path.dirname(path.resolve(filePath));
	while (true) {
		for (const packageRoot of ['node_modules/@ecopages/core', 'packages/core']) {
			const sourceRoot = path.join(directory, packageRoot, 'src');
			if (['client.d.ts', 'client.ts'].some((entry) => existsSync(path.join(sourceRoot, entry)))) {
				return sourceRoot;
			}
		}

		const parent = path.dirname(directory);
		if (parent === directory) {
			return undefined;
		}
		directory = parent;
	}
}

/**
 * @remarks
 * A published declaration names its siblings with `.js`, beside which the module itself lies without its types, so
 * the declaration is looked up first.
 */
function resolveCoreModule(sourceRoot: string, fromFile: string, moduleSpecifier: string): string | undefined {
	const resolvedPath = path.resolve(path.dirname(fromFile), moduleSpecifier);
	const withoutJsExtension = resolvedPath.replace(/\.js$/, '');
	const candidates = [
		`${withoutJsExtension}.d.ts`,
		path.join(withoutJsExtension, 'index.d.ts'),
		resolvedPath,
		`${resolvedPath}.ts`,
		`${resolvedPath}.tsx`,
		path.join(resolvedPath, 'index.ts'),
		path.join(resolvedPath, 'index.tsx'),
	];
	return candidates.find(
		(candidate) => candidate.startsWith(sourceRoot) && existsSync(candidate) && statSync(candidate).isFile(),
	);
}

function namesFromExportStatement(
	statement: ASTNode,
	sourceFile: string,
	sourceRoot: string,
	visited: Set<string>,
): Iterable<string> {
	if (statement.type === 'ExportDefaultDeclaration') {
		return ['default'];
	}
	if (statement.type !== 'ExportNamedDeclaration' && statement.type !== 'ExportAllDeclaration') {
		return [];
	}

	const moduleSpecifier = literalValue(statement.source);
	const target = moduleSpecifier ? resolveCoreModule(sourceRoot, sourceFile, moduleSpecifier) : undefined;
	if (moduleSpecifier && !target) {
		return [];
	}
	if (statement.type === 'ExportAllDeclaration') {
		return target ? exportedNames(target, sourceRoot, visited) : [];
	}
	return [...namesFromDeclaration(statement.declaration), ...(statement.specifiers ?? []).flatMap(exportedName)];
}

function exportedName(specifier: unknown): string[] {
	const { exported } = specifier as { exported?: { name?: string; value?: string } };
	const name = exported?.name ?? exported?.value;
	return name ? [name] : [];
}

function namesFromDeclaration(declaration: unknown): string[] {
	const { id, declarations } = (declaration ?? {}) as { id?: { name?: string }; declarations?: unknown[] };
	return id?.name ? [id.name] : (declarations ?? []).flatMap(namesFromDeclaration);
}

function exportedNames(sourceFile: string, sourceRoot: string, visited = new Set<string>()): Set<string> {
	const names = new Set<string>();
	if (visited.has(sourceFile)) {
		return names;
	}
	visited.add(sourceFile);

	const root = jscodeshift.withParser(sourceFile.endsWith('.tsx') ? 'tsx' : 'ts')(readFileSync(sourceFile, 'utf8'));
	root.find(jscodeshift.Program).forEach(({ node }) => {
		for (const statement of node.body) {
			for (const name of namesFromExportStatement(statement, sourceFile, sourceRoot, visited)) {
				names.add(name);
			}
		}
	});
	return names;
}

function coreEntrypointNames(entrypoint: string, sourceRoot: string): Set<string> | undefined {
	const entryPath = entrypoint.replace('@ecopages/core/', '');
	const entryFile = resolveCoreModule(sourceRoot, path.join(sourceRoot, '__entry__.ts'), `./${entryPath}`);
	return entryFile ? exportedNames(entryFile, sourceRoot) : undefined;
}

function requestedNames(node: unknown): { names: string[] } | { reason: string } {
	const declaration = node as {
		type?: string;
		specifiers?: Array<{
			type?: string;
			imported?: { name?: string; value?: string };
			local?: { name?: string; value?: string };
		}>;
	};
	if (declaration.type === 'ExportAllDeclaration') {
		return { reason: 'wildcard re-exports cannot be verified' };
	}

	const specifiers = declaration.specifiers ?? [];
	if (specifiers.length === 0) {
		return { reason: 'side-effect imports cannot be verified' };
	}

	const names: string[] = [];
	for (const specifier of specifiers) {
		if (specifier.type === 'ImportNamespaceSpecifier') {
			return { reason: 'namespace imports cannot be verified' };
		}
		const imported =
			specifier.imported ??
			(specifier.type === 'ExportSpecifier' ? specifier.local : undefined) ??
			(specifier.type === 'ImportDefaultSpecifier' ? { name: 'default' } : undefined);
		const name = imported?.name ?? imported?.value;
		if (!name) {
			return { reason: 'the imported name cannot be verified' };
		}
		names.push(name);
	}
	return { names };
}

/**
 * The specifiers of an import, by the entry each name is taken from.
 *
 * @remarks
 * One entry that exports every name wins over a split. The installed core may be older than an entry, which then
 * holds nothing.
 */
function assignEntrypoints(
	names: string[],
	exportsByEntry: ReadonlyMap<string, Set<string>>,
): { namesByEntry: Map<string, Set<string>>; missing: string[] } {
	for (const [entry, exported] of exportsByEntry) {
		if (names.every((name) => exported.has(name))) {
			return { namesByEntry: new Map([[entry, new Set(names)]]), missing: [] };
		}
	}

	const namesByEntry = new Map<string, Set<string>>();
	const missing: string[] = [];
	for (const name of names) {
		const entry = [...exportsByEntry].find(([, exported]) => exported.has(name))?.[0];
		if (!entry) {
			missing.push(name);
			continue;
		}
		namesByEntry.set(entry, (namesByEntry.get(entry) ?? new Set()).add(name));
	}
	return { namesByEntry, missing };
}

function warnUnsupported(file: FileInfo, specifier: string, entrypoints: readonly string[], detail: string): void {
	console.warn(
		`[migrate-core-entrypoints] ${file.path}: left ${specifier} unchanged for ${entrypoints.join(' and ')}; ${detail}. Review this import manually.`,
	);
}

function literalValue(node: unknown): string | undefined {
	if (!node || typeof node !== 'object') {
		return undefined;
	}

	const literal = node as { type?: string; value?: unknown };
	return (literal.type === 'StringLiteral' || literal.type === 'Literal') && typeof literal.value === 'string'
		? literal.value
		: undefined;
}

function setLiteral(node: unknown, value: string): void {
	(node as { value?: unknown }).value = value;
}

/** Rewrites the subpath a resolution call names, or warns when its exports went to several entries. */
function rewriteResolvedLiteral(node: unknown, file: FileInfo): boolean {
	const specifier = literalValue(node);
	const entrypoints = specifier ? entrypointsFor(specifier) : [];
	if (!specifier || entrypoints.length === 0) {
		return false;
	}
	if (entrypoints.length > 1) {
		warnUnsupported(file, specifier, entrypoints, 'its exports are split over these entries');
		return false;
	}
	setLiteral(node, entrypoints[0]);
	return true;
}

function warnUnverifiedDynamicAccess(node: unknown, file: FileInfo): void {
	const specifier = literalValue(node);
	const entrypoints = specifier ? entrypointsFor(specifier) : [];
	if (specifier && entrypoints.length > 0) {
		warnUnsupported(file, specifier, entrypoints, 'dynamic module access cannot be verified');
	}
}

function isImportMetaResolve(callee: unknown): boolean {
	const call = callee as
		| {
				type?: string;
				property?: { type?: string; name?: string };
				object?: {
					type?: string;
					property?: { type?: string; name?: string };
					meta?: { type?: string; name?: string };
				};
		  }
		| undefined;
	return (
		call?.type === 'MemberExpression' &&
		call.property?.name === 'resolve' &&
		call.object?.type === 'MetaProperty' &&
		call.object.property?.name === 'meta' &&
		call.object.meta?.type === 'Identifier' &&
		call.object.meta.name === 'import'
	);
}

function isRequireResolve(callee: unknown): boolean {
	const call = callee as
		| {
				type?: string;
				property?: { name?: string };
				object?: { type?: string; name?: string };
		  }
		| undefined;
	return (
		call?.type === 'MemberExpression' &&
		call.property?.name === 'resolve' &&
		call.object?.type === 'Identifier' &&
		call.object.name === 'require'
	);
}

function rewriteModuleImports(
	root: ReturnType<API['jscodeshift']>,
	j: API['jscodeshift'],
	file: FileInfo,
	sourceRoot: string | undefined,
): boolean {
	let changed = false;
	const staticDeclarations = [
		root.find(j.ImportDeclaration),
		root.find(j.ExportNamedDeclaration),
		root.find(j.ExportAllDeclaration),
	];
	for (const collection of staticDeclarations) {
		collection.forEach((nodePath) => {
			const declaration = nodePath.node as { source?: unknown; specifiers?: unknown[] };
			const specifier = literalValue(declaration.source);
			const removed = specifier ? removedSubpathAdvice(specifier) : undefined;
			if (specifier && removed) {
				console.warn(`[migrate-core-entrypoints] ${file.path}: left ${specifier} unchanged; ${removed}.`);
				return;
			}
			const entrypoints = specifier ? entrypointsFor(specifier) : [];
			if (!specifier || entrypoints.length === 0) {
				return;
			}
			if (!sourceRoot) {
				warnUnsupported(
					file,
					specifier,
					entrypoints,
					'no installed @ecopages/core with that entry was found, so install the version you upgrade to first',
				);
				return;
			}

			const requested = requestedNames(nodePath.node);
			if ('reason' in requested) {
				warnUnsupported(file, specifier, entrypoints, requested.reason);
				return;
			}
			const exportsByEntry = new Map<string, Set<string>>();
			for (const entrypoint of entrypoints) {
				const names = coreEntrypointNames(entrypoint, sourceRoot);
				if (names) exportsByEntry.set(entrypoint, names);
			}
			if (exportsByEntry.size === 0) {
				warnUnsupported(file, specifier, entrypoints, 'no such entry could be inspected');
				return;
			}
			const { namesByEntry, missing } = assignEntrypoints(requested.names, exportsByEntry);
			if (missing.length > 0) {
				warnUnsupported(
					file,
					specifier,
					entrypoints,
					`${missing.map((name) => `'${name}'`).join(', ')} ${missing.length === 1 ? 'is' : 'are'} not exported`,
				);
				return;
			}

			const [first, ...others] = [...namesByEntry];
			const specifiersOf = (names: Set<string>) =>
				(declaration.specifiers ?? []).filter((_, index) => names.has(requested.names[index]));
			const added = others.map(([entrypoint, names]) => ({
				...declaration,
				specifiers: specifiersOf(names),
				source: j.stringLiteral(entrypoint),
				comments: null,
				original: null,
				loc: null,
			}));
			declaration.specifiers = specifiersOf(first[1]);
			setLiteral(declaration.source, first[0]);
			if (added.length > 0) nodePath.insertAfter(...added);
			changed = true;
		});
	}

	root.find(j.CallExpression).forEach((path) => {
		const call = path.node as { callee?: { type?: string; name?: string }; arguments?: unknown[] };
		if (!call.arguments?.length) {
			return;
		}
		if (isImportMetaResolve(call.callee) || isRequireResolve(call.callee)) {
			const resolved = literalValue(call.arguments[0]);
			const removed = resolved ? removedSubpathAdvice(resolved) : undefined;
			if (resolved && removed) {
				console.warn(`[migrate-core-entrypoints] ${file.path}: left ${resolved} unchanged; ${removed}.`);
				return;
			}
			changed = rewriteResolvedLiteral(call.arguments[0], file) || changed;
		} else if (
			call.callee?.type === 'Import' ||
			(call.callee?.type === 'Identifier' && call.callee.name === 'require')
		) {
			warnUnverifiedDynamicAccess(call.arguments[0], file);
		}
	});

	root.find(j.ImportExpression).forEach((path) => {
		warnUnverifiedDynamicAccess((path.node as { source?: unknown }).source, file);
	});

	return changed;
}

/**
 * Drops the argument of `getEcoNavigationRuntime(window)`, which takes none since the navigation runtime is module
 * state, in a file that imports the function from `@ecopages/core`.
 */
function dropNavigationRuntimeArguments(root: ReturnType<API['jscodeshift']>, j: API['jscodeshift']): boolean {
	const localNames = new Set<string>();
	root.find(j.ImportDeclaration).forEach((nodePath) => {
		const source = literalValue(nodePath.node.source);
		if (!source?.startsWith('@ecopages/core/')) {
			return;
		}
		for (const specifier of nodePath.node.specifiers ?? []) {
			if (specifier.type === 'ImportSpecifier' && specifier.imported.name === 'getEcoNavigationRuntime') {
				const local = specifier.local?.name;
				localNames.add(typeof local === 'string' ? local : 'getEcoNavigationRuntime');
			}
		}
	});
	let changed = false;
	root.find(j.CallExpression).forEach((nodePath) => {
		const call = nodePath.node;
		if (call.callee.type === 'Identifier' && localNames.has(call.callee.name) && call.arguments.length > 0) {
			call.arguments = [];
			changed = true;
		}
	});
	return changed;
}

export default function transformer(file: FileInfo, api: API, _options: Options): string | null {
	const j = api.jscodeshift;
	const root = j(file.source);
	const rewroteImports = rewriteModuleImports(root, j, file, findCoreSourceRoot(file.path));
	const droppedArguments = dropNavigationRuntimeArguments(root, j);
	if (!rewroteImports && !droppedArguments) {
		return null;
	}

	return root.toSource(printOptions(file.source));
}
