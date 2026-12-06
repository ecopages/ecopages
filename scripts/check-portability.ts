import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

/**
 * Repository root resolved from this script location.
 */
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Source file extensions scanned by the portability checks.
 */
const sourceExtensions = new Set(['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts']);

/**
 * A portability rule applied across one or more repository roots.
 */
type Check = {
	id: string;
	roots: string[];
	message: string;
	match: (relativePath: string, content: string) => number[];
	shouldSkip?: (relativePath: string) => boolean;
};

/**
 * A concrete portability violation found during scanning.
 */
type Violation = {
	checkId: string;
	message: string;
	relativePath: string;
	line: number;
	text: string;
};

type EdgeAllowlistEntry = {
	from: string;
	to: string;
	issue: string;
};

type CoreLayer = {
	name: string;
	order: number;
};

type CoreImportEdge = {
	from: string;
	to: string;
	line: number;
	text: string;
	fromLayer: CoreLayer;
	toLayer: CoreLayer;
};

const coreSourceRoot = 'packages/core/src';
const coreLayeringAllowlistPath = 'scripts/core-layering-allowlist.json';

const coreLayers = new Map<string, CoreLayer>([
	['foundation', { name: 'Foundation', order: 0 }],
	['contracts', { name: 'Contracts', order: 1 }],
	['build', { name: 'Build', order: 2 }],
	['rendering', { name: 'Rendering', order: 3 }],
	['development', { name: 'Development and HMR', order: 4 }],
	['assembly', { name: 'Application assembly', order: 5 }],
]);

const coreFolderLayers = new Map<string, string>([
	['types', 'foundation'],
	['errors', 'foundation'],
	['global', 'foundation'],
	['utils', 'foundation'],
	['html', 'foundation'],
	['client', 'foundation'],
	['islands', 'foundation'],
	['validation', 'foundation'],
	['deployment', 'foundation'],
	['plugins', 'contracts'],
	['eco', 'contracts'],
	['middleware', 'contracts'],
	['build', 'build'],
	['assets', 'build'],
	['cache', 'build'],
	['diagnostics', 'build'],
	['router', 'rendering'],
	['route-renderer', 'rendering'],
	['html-pages', 'rendering'],
	['page-cache', 'rendering'],
	['static-site-generator', 'rendering'],
	['dev', 'development'],
	['dev-toolbar', 'development'],
	['hmr', 'development'],
	['watchers', 'development'],
	['adapters', 'assembly'],
	['config', 'assembly'],
	['integration', 'assembly'],
]);

const coreRootFileLayers = new Map<string, string>([
	['constants.ts', 'foundation'],
	['declarations.d.ts', 'foundation'],
	['css-imports.d.ts', 'foundation'],
	['env.d.ts', 'foundation'],
	['env.ts', 'foundation'],
	['browser-env.ts', 'foundation'],
	['integration.ts', 'assembly'],
	['processor.ts', 'assembly'],
	['processor-contract.ts', 'assembly'],
	['build.ts', 'assembly'],
	['serve.ts', 'assembly'],
	['dev.ts', 'assembly'],
	['cli.ts', 'assembly'],
	['client.ts', 'assembly'],
	['dev-client.ts', 'assembly'],
	['index.ts', 'assembly'],
	['index.browser.ts', 'assembly'],
]);

/**
 * Recursively lists source files under a directory while skipping generated and vendor folders.
 */
async function listFiles(dirPath: string): Promise<string[]> {
	const entries = await readdir(dirPath, { withFileTypes: true });
	const files = await Promise.all(
		entries.map(async (entry) => {
			const fullPath = path.join(dirPath, entry.name);
			if (entry.isDirectory()) {
				if (
					entry.name === 'node_modules' ||
					entry.name === '.git' ||
					entry.name === 'dist' ||
					entry.name === '.eco' ||
					entry.name === '.agents'
				) {
					return [];
				}

				return listFiles(fullPath);
			}

			return sourceExtensions.has(path.extname(entry.name)) ? [fullPath] : [];
		}),
	);

	return files.flat();
}

/**
 * Returns every 1-based line number whose source text matches the provided pattern.
 * Comment-only lines are ignored so documentation examples do not fail the guardrail.
 */
function findMatchingLines(pattern: RegExp, content: string): number[] {
	const matches: number[] = [];
	const lines = content.split('\n');

	for (const [index, line] of lines.entries()) {
		const trimmed = line.trim();
		if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) {
			continue;
		}

		pattern.lastIndex = 0;
		if (pattern.test(line)) {
			matches.push(index + 1);
		}
	}

	return matches;
}

function coreLayerForPath(relativePath: string): CoreLayer | undefined {
	const sourcePath = path.posix.relative(coreSourceRoot, relativePath);
	const folder = sourcePath.split('/')[0];
	const layerName = sourcePath.includes('/') ? coreFolderLayers.get(folder) : coreRootFileLayers.get(folder);
	return layerName ? coreLayers.get(layerName) : undefined;
}

function shouldSkipCoreLayering(relativePath: string): boolean {
	const sourcePath = path.posix.relative(`${coreSourceRoot}/`, relativePath);
	return (
		/(?:^|\/)(?:test|tests|__tests__|__fixtures__)(?:\/|$)/.test(sourcePath) ||
		/(?:^|\.)(?:test|tests|spec)(?:[.-][^.]+)*\.[cm]?[jt]sx?$/.test(path.posix.basename(sourcePath))
	);
}

function valueImportDeclarationSpecifier(node: ts.ImportDeclaration): string | undefined {
	return node.importClause?.isTypeOnly ? undefined : node.moduleSpecifier.text;
}

function valueExportDeclarationSpecifier(node: ts.ExportDeclaration): string | undefined {
	if (node.isTypeOnly || !node.moduleSpecifier || !ts.isStringLiteral(node.moduleSpecifier)) {
		return undefined;
	}

	return node.moduleSpecifier.text;
}

function valueImportEqualsSpecifier(node: ts.ImportEqualsDeclaration): string | undefined {
	const reference = node.moduleReference;
	if (node.isTypeOnly || !ts.isExternalModuleReference(reference) || !ts.isStringLiteral(reference.expression)) {
		return undefined;
	}

	return reference.expression.text;
}

type CoreModuleReference = {
	specifier: string;
	containingFile?: string;
};

function isImportMetaResolve(expression: ts.Expression): boolean {
	return (
		ts.isPropertyAccessExpression(expression) &&
		expression.name.text === 'resolve' &&
		ts.isMetaProperty(expression.expression) &&
		expression.expression.keywordToken === ts.SyntaxKind.ImportKeyword &&
		expression.expression.name.text === 'meta'
	);
}

function isRequireResolve(expression: ts.Expression): boolean {
	return (
		ts.isPropertyAccessExpression(expression) &&
		expression.name.text === 'resolve' &&
		ts.isIdentifier(expression.expression) &&
		expression.expression.text === 'require'
	);
}

function staticStringArgument(node: ts.CallExpression, index: number): string | undefined {
	const argument = node.arguments[index];
	return argument && ts.isStringLiteralLike(argument) ? argument.text : undefined;
}

function importMetaResolveReference(node: ts.CallExpression, specifier: string): CoreModuleReference | undefined {
	if (node.arguments.length === 1) return { specifier };
	const parentUrl = staticStringArgument(node, 1);
	if (!parentUrl) return undefined;

	try {
		const url = new URL(parentUrl);
		if (url.protocol !== 'file:') return undefined;
		return { specifier, containingFile: fileURLToPath(url) };
	} catch {
		return undefined;
	}
}

function valueCallModuleReference(node: ts.CallExpression): CoreModuleReference | undefined {
	const specifier = staticStringArgument(node, 0);
	if (!specifier) return undefined;
	if (isImportMetaResolve(node.expression)) return importMetaResolveReference(node, specifier);
	if (isRequireResolve(node.expression)) {
		return node.arguments.length === 1 ? { specifier } : undefined;
	}
	if (
		node.expression.kind === ts.SyntaxKind.ImportKeyword ||
		(ts.isIdentifier(node.expression) && node.expression.text === 'require')
	) {
		return { specifier };
	}
	return undefined;
}

function valueImportModuleReference(node: ts.Node): CoreModuleReference | undefined {
	if (ts.isCallExpression(node)) return valueCallModuleReference(node);
	let specifier: string | undefined;
	if (ts.isImportDeclaration(node)) specifier = valueImportDeclarationSpecifier(node);
	if (ts.isExportDeclaration(node)) specifier = valueExportDeclarationSpecifier(node);
	if (ts.isImportEqualsDeclaration(node)) specifier = valueImportEqualsSpecifier(node);
	if (specifier) return { specifier };
	return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isEdgeAllowlistEntry(value: unknown): value is EdgeAllowlistEntry {
	return (
		isRecord(value) &&
		typeof value.from === 'string' &&
		typeof value.to === 'string' &&
		typeof value.issue === 'string' &&
		/^#\d+$/.test(value.issue)
	);
}

type EdgeAllowlist = {
	edges: Map<string, { entry: EdgeAllowlistEntry; line: number }>;
	violations: Violation[];
};

/**
 * Reads a `{ from, to, issue }` allowlist, keyed by `from -> to`.
 *
 * @remarks
 * A file that is not an array, a malformed entry and a duplicate edge come back as violations of `checkId`, so a
 * broken allowlist fails the check instead of allowing everything. Invalid JSON throws.
 */
async function readEdgeAllowlist(
	repositoryRoot: string,
	relativePath: string,
	checkId: string,
): Promise<EdgeAllowlist> {
	const edges: EdgeAllowlist['edges'] = new Map();
	const violations: Violation[] = [];
	const parsed: unknown = JSON.parse(await readFile(path.join(repositoryRoot, relativePath), 'utf8'));
	if (!Array.isArray(parsed)) {
		violations.push({
			checkId,
			message: 'The allowlist must be an array of { from, to, issue } entries.',
			relativePath,
			line: 1,
			text: '',
		});
		return { edges, violations };
	}

	for (const [index, value] of parsed.entries()) {
		if (!isEdgeAllowlistEntry(value)) {
			violations.push({
				checkId,
				message:
					'Each allowlist entry needs a source path, the path or package it reaches, and the issue that removes the edge.',
				relativePath,
				line: index + 1,
				text: JSON.stringify(value),
			});
			continue;
		}

		const edgeKey = `${value.from} -> ${value.to}`;
		if (edges.has(edgeKey)) {
			violations.push({
				checkId,
				message: `Duplicate allowlist entry for ${edgeKey}.`,
				relativePath,
				line: index + 1,
				text: edgeKey,
			});
			continue;
		}

		edges.set(edgeKey, { entry: value, line: index + 1 });
	}

	return { edges, violations };
}

export async function checkCoreLayering(repositoryRoot = rootDir): Promise<Violation[]> {
	const violations: Violation[] = [];
	const sourceFiles = (await listFiles(path.join(repositoryRoot, coreSourceRoot)))
		.filter(
			(filePath) => !shouldSkipCoreLayering(path.relative(repositoryRoot, filePath).replaceAll(path.sep, '/')),
		)
		.map((filePath) => path.resolve(filePath));
	const sourceFileSet = new Set(sourceFiles);
	const upwardEdges = new Map<string, CoreImportEdge>();

	for (const filePath of sourceFiles) {
		const relativePath = path.relative(repositoryRoot, filePath).replaceAll(path.sep, '/');
		const fromLayer = coreLayerForPath(relativePath);
		if (!fromLayer) {
			violations.push({
				checkId: 'core-layering',
				message: 'Add this source folder or root file to the documented core layer map.',
				relativePath,
				line: 1,
				text: '',
			});
			continue;
		}

		const content = await readFile(filePath, 'utf8');
		const sourceFile = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true);
		const visit = (node: ts.Node): void => {
			const moduleReference = valueImportModuleReference(node);
			if (moduleReference) {
				const resolved = ts.resolveModuleName(
					moduleReference.specifier,
					moduleReference.containingFile ?? filePath,
					{
						allowImportingTsExtensions: true,
						module: ts.ModuleKind.ESNext,
						moduleResolution: ts.ModuleResolutionKind.Bundler,
					},
					ts.sys,
				).resolvedModule?.resolvedFileName;
				const targetPath = resolved ? path.resolve(resolved) : undefined;
				if (targetPath && sourceFileSet.has(targetPath)) {
					const to = path.relative(repositoryRoot, targetPath).replaceAll(path.sep, '/');
					const toLayer = coreLayerForPath(to);
					if (!toLayer) {
						violations.push({
							checkId: 'core-layering',
							message: 'Add this source folder or root file to the documented core layer map.',
							relativePath: to,
							line: 1,
							text: '',
						});
					} else if (fromLayer.order < toLayer.order) {
						const edgeKey = `${relativePath} -> ${to}`;
						const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
						upwardEdges.set(edgeKey, {
							from: relativePath,
							to,
							line: line + 1,
							text: content.split('\n')[line]?.trim() ?? '',
							fromLayer,
							toLayer,
						});
					}
				}
			}

			ts.forEachChild(node, visit);
		};
		visit(sourceFile);
	}

	const allowlist = await readEdgeAllowlist(repositoryRoot, coreLayeringAllowlistPath, 'core-layering');
	violations.push(...allowlist.violations);
	const allowedEdges = allowlist.edges;

	for (const [edgeKey, edge] of upwardEdges) {
		if (allowedEdges.has(edgeKey)) {
			continue;
		}

		violations.push({
			checkId: 'core-layering',
			message: `${edge.fromLayer.name} source cannot import from the higher ${edge.toLayer.name} layer without a tracked exception.`,
			relativePath: edge.from,
			line: edge.line,
			text: edge.text,
		});
	}

	for (const [edgeKey, allowed] of allowedEdges) {
		if (!upwardEdges.has(edgeKey)) {
			violations.push({
				checkId: 'core-layering',
				message: `Stale allowlist entry; remove it after resolving the edge tracked by ${allowed.entry.issue}.`,
				relativePath: coreLayeringAllowlistPath,
				line: allowed.line,
				text: edgeKey,
			});
		}
	}

	return violations;
}

function getModuleSpecifier(node: ts.Node): string | undefined {
	if (
		(ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
		node.moduleSpecifier &&
		ts.isStringLiteral(node.moduleSpecifier)
	) {
		return node.moduleSpecifier.text;
	}
	if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
		return node.argument.literal.text;
	}
	return undefined;
}

/**
 * Verifies that core's shared type contracts import only sibling type modules or packages.
 */
export async function checkCoreTypesLeaf(repositoryRoot = rootDir): Promise<Violation[]> {
	const violations: Violation[] = [];
	const typeRoot = path.resolve(repositoryRoot, coreSourceRoot, 'types');
	const files = await listFiles(typeRoot);
	for (const filePath of files) {
		const content = await readFile(filePath, 'utf8');
		const sourceFile = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true);
		const visit = (node: ts.Node): void => {
			const specifier = getModuleSpecifier(node);
			if (specifier) {
				const resolved = ts.resolveModuleName(
					specifier,
					filePath,
					{
						allowImportingTsExtensions: true,
						module: ts.ModuleKind.ESNext,
						moduleResolution: ts.ModuleResolutionKind.Bundler,
					},
					ts.sys,
				).resolvedModule?.resolvedFileName;
				if (
					resolved &&
					path.resolve(resolved).startsWith(`${path.resolve(repositoryRoot, coreSourceRoot)}${path.sep}`)
				) {
					const relativeToTypes = path.relative(typeRoot, path.resolve(resolved));
					if (relativeToTypes.startsWith('..') || path.isAbsolute(relativeToTypes)) {
						const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
						violations.push({
							checkId: 'core-types-leaf',
							message: 'Core type contracts may import other type contracts, not implementation modules.',
							relativePath: path.relative(repositoryRoot, filePath).replaceAll(path.sep, '/'),
							line: line + 1,
							text: content.split('\n')[line]?.trim() ?? '',
						});
					}
				}
			}

			ts.forEachChild(node, visit);
		};
		visit(sourceFile);
	}

	return violations;
}

/**
 * Lists every workspace `package.json` under `packages/`, skipping installed dependencies.
 */
async function listPackageManifests(dirPath: string): Promise<string[]> {
	const entries = await readdir(dirPath, { withFileTypes: true });
	const manifests = await Promise.all(
		entries.map(async (entry) => {
			const fullPath = path.join(dirPath, entry.name);
			if (entry.isDirectory()) {
				return ['node_modules', '.git', 'dist', '.eco', 'src'].includes(entry.name)
					? []
					: listPackageManifests(fullPath);
			}
			return entry.name === 'package.json' ? [fullPath] : [];
		}),
	);
	return manifests.flat();
}

function collectExportTargets(value: unknown, label: string, targets: Array<[string, string]>): void {
	if (typeof value === 'string') {
		targets.push([label, value]);
		return;
	}
	if (isRecord(value)) {
		for (const [key, entry] of Object.entries(value)) {
			collectExportTargets(entry, `${label}${key.startsWith('.') ? `[${key}]` : `.${key}`}`, targets);
		}
	}
}

/**
 * Verifies that no published workspace package export points at a `.tsx` or `.jsx` file.
 *
 * @remarks
 * A linked workspace package is loaded by the runtime itself, the way a published install is.
 * Node's type stripping loads `.ts` but not JSX, so a JSX export would only work when a bundler
 * or loader happens to sit in front of it. Private packages are skipped: they are test fixtures
 * an app compiles as its own source.
 */
export async function checkNativeLoadableExports(repositoryRoot = rootDir): Promise<Violation[]> {
	const violations: Violation[] = [];
	for (const manifestPath of await listPackageManifests(path.join(repositoryRoot, 'packages'))) {
		const manifest: unknown = JSON.parse(await readFile(manifestPath, 'utf8'));
		if (!isRecord(manifest) || manifest.private === true) {
			continue;
		}
		const targets: Array<[string, string]> = [];
		collectExportTargets(manifest.exports, 'exports', targets);
		for (const [label, target] of targets) {
			if (/\.(tsx|jsx)$/u.test(target)) {
				violations.push({
					checkId: 'native-loadable-exports',
					message:
						'Package exports must point at files the runtime loads natively: use .ts, not .tsx or .jsx.',
					relativePath: path.relative(repositoryRoot, manifestPath).replaceAll(path.sep, '/'),
					line: 1,
					text: `${label}: ${target}`,
				});
			}
		}
	}
	return violations;
}

const serveEntriesPath = 'scripts/serve-entries.json';
const serveForbiddenPackagesPath = 'packages/core/src/build/build-only-packages.json';
const serveClosureAllowlistPath = 'scripts/serve-closure-allowlist.json';

/**
 * Where a production start begins loading code, and the files only build or dev code may load.
 *
 * @remarks
 * `roots` are workspace package specifiers, resolved through each package's `exports`. `build` and `dev` are
 * repository-relative globs. `allowlistClosed` ends the burn-down of `scripts/serve-closure-allowlist.json`: once it
 * is `true`, every entry there fails, so an edge is fixed instead of listed.
 */
type ServeEntries = {
	roots: string[];
	build: string[];
	dev: string[];
	allowlistClosed?: boolean;
};

/** How a walked file was reached: the file that imports it, the line of that import, and the serve entry. */
type ServeReach = {
	root: string;
	parent?: string;
	line: number;
};

/** An import that leaves serve code, found while walking a serve closure. */
type ServeBoundaryEdge = {
	from: string;
	to: string;
	line: number;
	message: string;
	chain: string;
};

const runtimeModuleExtensions = new Set([...sourceExtensions, '.mjs', '.cjs']);

const serveResolutionOptions: ts.CompilerOptions = {
	allowImportingTsExtensions: true,
	module: ts.ModuleKind.ESNext,
	moduleResolution: ts.ModuleResolutionKind.Bundler,
};

function isStringArray(value: unknown): value is string[] {
	return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

function isServeEntries(value: unknown): value is ServeEntries {
	return (
		isRecord(value) &&
		isStringArray(value.roots) &&
		isStringArray(value.build) &&
		isStringArray(value.dev) &&
		(value.allowlistClosed === undefined || typeof value.allowlistClosed === 'boolean')
	);
}

/**
 * Returns the specifier of a module a node loads when it runs.
 *
 * @remarks
 * `import.meta.resolve()` and `require.resolve()` locate a file without loading it, so they are not edges here,
 * while a literal `import()` or `require()` is: a whole-package copy follows it as it follows a static import. An
 * `import()` of a computed specifier, such as `import(import.meta.resolve(name))`, has no literal to follow, so
 * only the start-closure e2e sees what it loads.
 */
function loadedModuleSpecifier(node: ts.Node): string | undefined {
	if (ts.isCallExpression(node) && (isImportMetaResolve(node.expression) || isRequireResolve(node.expression))) {
		return undefined;
	}
	return valueImportModuleReference(node)?.specifier;
}

function isBareSpecifier(specifier: string): boolean {
	return !/^[./#]/u.test(specifier) && !/^[a-z][a-z0-9+.-]*:/iu.test(specifier);
}

function packageNameOf(specifier: string): string {
	const segments = specifier.split('/');
	return specifier.startsWith('@') ? segments.slice(0, 2).join('/') : segments[0]!;
}

/** Reports each boundary edge the allowlist does not track, and each entry that names no edge any more. */
function untrackedServeEdges(boundaryEdges: Map<string, ServeBoundaryEdge>, allowlist: EdgeAllowlist): Violation[] {
	const violations: Violation[] = [];
	for (const [edgeKey, edge] of boundaryEdges) {
		if (allowlist.edges.has(edgeKey)) continue;
		violations.push({
			checkId: 'serve-closure',
			message: edge.message,
			relativePath: edge.from,
			line: edge.line,
			text: edge.chain,
		});
	}
	for (const [edgeKey, allowed] of allowlist.edges) {
		if (!boundaryEdges.has(edgeKey)) {
			violations.push({
				checkId: 'serve-closure',
				message: `This edge no longer exists; remove the stale entry tracked by ${allowed.entry.issue}.`,
				relativePath: serveClosureAllowlistPath,
				line: allowed.line,
				text: edgeKey,
			});
		}
	}
	return violations;
}

/**
 * Walks every module a production start can load from the serve entries and reports each import that reaches a
 * build-only package or a build or dev file.
 *
 * @remarks
 * The walk follows workspace sources only, and skips an import that does not resolve to one. A third-party package ends the walk at its name, so a package that is not
 * forbidden but loads one that is goes unseen here; the start-closure e2e catches that at run time. The walk stops
 * at every violating target, so an allowlist entry names the import that crosses the boundary, and a reached file
 * keeps the shortest chain from any serve entry.
 */
async function walkServeClosure(
	repositoryRoot: string,
	rootsOverride?: string[],
): Promise<{ violations: Violation[]; boundaryEdges?: Map<string, ServeBoundaryEdge>; allowlistClosed?: boolean }> {
	const violations: Violation[] = [];
	const entries: unknown = JSON.parse(await readFile(path.join(repositoryRoot, serveEntriesPath), 'utf8'));
	const forbidden: unknown = JSON.parse(
		await readFile(path.join(repositoryRoot, serveForbiddenPackagesPath), 'utf8'),
	);
	if (!isServeEntries(entries) || !isStringArray(forbidden)) {
		violations.push({
			checkId: 'serve-closure',
			message: `${serveEntriesPath} needs string arrays roots, build and dev and an optional boolean allowlistClosed, and ${serveForbiddenPackagesPath} a string array.`,
			relativePath: serveEntriesPath,
			line: 1,
			text: '',
		});
		return { violations };
	}

	const workspacePackages = new Map<string, string>();
	for (const manifestPath of await listPackageManifests(path.join(repositoryRoot, 'packages'))) {
		const manifest: unknown = JSON.parse(await readFile(manifestPath, 'utf8'));
		if (isRecord(manifest) && typeof manifest.name === 'string') {
			workspacePackages.set(manifest.name, path.dirname(manifestPath));
		}
	}

	const resolutionCache = ts.createModuleResolutionCache(
		repositoryRoot,
		(fileName) => fileName,
		serveResolutionOptions,
	);
	const resolveFile = (specifier: string, containingFile: string): string | undefined => {
		const resolved = ts.resolveModuleName(
			specifier,
			containingFile,
			serveResolutionOptions,
			ts.sys,
			resolutionCache,
		).resolvedModule?.resolvedFileName;
		if (!resolved) return undefined;
		const runtimeFile = resolved.replace(/\.d\.([cm]?)ts$/u, '.$1js');
		return runtimeFile === resolved || ts.sys.fileExists(runtimeFile) ? path.resolve(runtimeFile) : undefined;
	};
	const resolveWorkspace = (specifier: string): string | undefined => {
		const packageDir = workspacePackages.get(packageNameOf(specifier));
		return packageDir ? resolveFile(specifier, path.join(packageDir, '__serve-closure__.ts')) : undefined;
	};
	const relative = (filePath: string) => path.relative(repositoryRoot, filePath).replaceAll(path.sep, '/');
	const sideOf = (relativePath: string): 'build' | 'dev' | undefined => {
		if (entries.build.some((glob) => path.posix.matchesGlob(relativePath, glob))) return 'build';
		if (entries.dev.some((glob) => path.posix.matchesGlob(relativePath, glob))) return 'dev';
		return undefined;
	};
	const reached = new Map<string, ServeReach>();
	const chainTo = (from: string, line: number, to: string): string => {
		const hops = [`${from}:${line}`];
		let reach = reached.get(from)!;
		while (reach.parent) {
			hops.unshift(`${reach.parent}:${reach.line}`);
			reach = reached.get(reach.parent)!;
		}
		return [reach.root, ...hops, to].join(' -> ');
	};

	const queue: string[] = [];
	for (const root of rootsOverride ?? entries.roots) {
		const rootFile = root.startsWith('packages/')
			? ts.sys.fileExists(path.join(repositoryRoot, root))
				? path.join(repositoryRoot, root)
				: undefined
			: resolveWorkspace(root);
		if (!rootFile) {
			violations.push({
				checkId: 'serve-closure',
				message: `The serve entry ${root} does not resolve to a workspace source file.`,
				relativePath: serveEntriesPath,
				line: 1,
				text: root,
			});
			continue;
		}
		const rootPath = relative(rootFile);
		const rootSide = sideOf(rootPath);
		if (rootSide) {
			violations.push({
				checkId: 'serve-closure',
				message: `The serve entry ${root} resolves to the ${rootSide} file ${rootPath}.`,
				relativePath: serveEntriesPath,
				line: 1,
				text: root,
			});
		} else if (!reached.has(rootPath)) {
			reached.set(rootPath, { root, line: 0 });
			queue.push(rootPath);
		}
	}

	const boundaryEdges = new Map<string, ServeBoundaryEdge>();
	for (let index = 0; index < queue.length; index += 1) {
		const from = queue[index]!;
		const filePath = path.join(repositoryRoot, from);
		if (!runtimeModuleExtensions.has(path.extname(filePath))) continue;
		const sourceFile = ts.createSourceFile(
			filePath,
			await readFile(filePath, 'utf8'),
			ts.ScriptTarget.Latest,
			true,
		);
		const visit = (node: ts.Node): void => {
			const specifier = loadedModuleSpecifier(node);
			if (specifier && !specifier.startsWith('node:')) {
				const line = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
				const bare = isBareSpecifier(specifier);
				const packageName = bare ? packageNameOf(specifier) : undefined;
				const recordEdge = (to: string, message: string) => {
					const edgeKey = `${from} -> ${to}`;
					if (!boundaryEdges.has(edgeKey)) {
						boundaryEdges.set(edgeKey, { from, to, line, message, chain: chainTo(from, line, to) });
					}
				};
				if (packageName && forbidden.some((pattern) => path.posix.matchesGlob(packageName, pattern))) {
					recordEdge(
						packageName,
						`Serve code reaches the build-only package "${packageName}": serve imports no build or dev code, statically or dynamically.`,
					);
				} else if (!packageName || workspacePackages.has(packageName)) {
					const target = packageName ? resolveWorkspace(specifier) : resolveFile(specifier, filePath);
					if (target) {
						const to = relative(target);
						const side = sideOf(to);
						if (side) {
							recordEdge(
								to,
								`Serve code reaches the ${side} file ${to}: serve imports no build or dev code, statically or dynamically.`,
							);
						} else if (!reached.has(to)) {
							reached.set(to, { root: reached.get(from)!.root, parent: from, line });
							queue.push(to);
						}
					}
				}
			}

			ts.forEachChild(node, visit);
		};
		visit(sourceFile);
	}

	return { violations, boundaryEdges, allowlistClosed: entries.allowlistClosed };
}

/**
 * Lists every chain by which `roots` reach a build-only package or a build or dev file, ignoring the allowlist.
 *
 * @remarks
 * A root is a workspace package specifier or a repository-relative file under `packages/`. Tests use it to pin a
 * serve entry, or one module, as clean, so a root that does not resolve, or that is itself a build or dev file,
 * throws instead of walking nothing.
 */
export async function findServeClosureCrossings(roots: string[], repositoryRoot = rootDir): Promise<string[]> {
	const { violations, boundaryEdges } = await walkServeClosure(repositoryRoot, roots);
	if (violations.length > 0) throw new Error(violations.map(({ message }) => message).join('\n'));
	return [...(boundaryEdges?.values() ?? [])].map(({ chain }) => chain);
}

export async function checkServeClosure(repositoryRoot = rootDir): Promise<Violation[]> {
	const { violations, boundaryEdges, allowlistClosed } = await walkServeClosure(repositoryRoot);
	if (!boundaryEdges) return violations;
	const allowlist = await readEdgeAllowlist(repositoryRoot, serveClosureAllowlistPath, 'serve-closure');
	if (allowlistClosed) {
		for (const [edgeKey, allowed] of allowlist.edges) {
			violations.push({
				checkId: 'serve-closure',
				message: `The serve-closure allowlist is closed: fix the edge instead of listing it.`,
				relativePath: serveClosureAllowlistPath,
				line: allowed.line,
				text: edgeKey,
			});
		}
		allowlist.edges.clear();
	}
	violations.push(...allowlist.violations, ...untrackedServeEdges(boundaryEdges, allowlist));
	return violations;
}

/**
 * Portability checks that enforce the current runtime-neutral authoring policy.
 */
const checks: Check[] = [
	{
		id: 'package-bun-fs',
		roots: ['packages'],
		message: 'Direct Bun filesystem APIs are not allowed in Ecopages packages outside @ecopages/file-system.',
		shouldSkip: (relativePath) =>
			relativePath.startsWith('packages/file-system/src/') ||
			relativePath.includes('/test/') ||
			relativePath.includes('.test.'),
		match: (relativePath, content) =>
			relativePath.startsWith('packages/') ? findMatchingLines(/\bBun\.(write|file)\b/, content) : [],
	},
	{
		id: 'app-runtime-subpaths',
		roots: ['apps', 'templates', 'playground', 'e2e'],
		message:
			'Apps, templates, playgrounds, and fixtures should use the root @ecopages/core exports instead of runtime subpaths.',
		match: (_relativePath, content) => findMatchingLines(/@ecopages\/core\/(bun|node)(?:\/[^'"\s]+)?/, content),
	},
	{
		id: 'test-process-env-write',
		roots: ['packages', 'apps', 'templates', 'playground', 'e2e', 'scripts'],
		message:
			'Tests must change environment variables with vi.stubEnv: Vitest restores them (unstubEnvs), so a failing test cannot leak them into the next one.',
		shouldSkip: (relativePath) => !/\.test\./.test(path.posix.basename(relativePath)),
		match: (_relativePath, content) =>
			findMatchingLines(/process\.env(\.\w+|\[[^\]]+\])\s*=(?!=)|delete process\.env/, content),
	},
];

/**
 * Runs every portability check and reports actionable violations.
 */
async function main(): Promise<void> {
	const violations: Violation[] = [];

	for (const check of checks) {
		for (const root of check.roots) {
			const absoluteRoot = path.join(rootDir, root);
			const files = await listFiles(absoluteRoot);

			for (const filePath of files) {
				const relativePath = path.relative(rootDir, filePath).replaceAll(path.sep, '/');
				if (check.shouldSkip?.(relativePath)) {
					continue;
				}

				const content = await readFile(filePath, 'utf8');
				const lines = content.split('\n');
				for (const line of check.match(relativePath, content)) {
					violations.push({
						checkId: check.id,
						message: check.message,
						relativePath,
						line,
						text: lines[line - 1]?.trim() ?? '',
					});
				}
			}
		}
	}
	violations.push(...(await checkCoreLayering()));
	violations.push(...(await checkCoreTypesLeaf()));
	violations.push(...(await checkNativeLoadableExports()));
	violations.push(...(await checkServeClosure()));

	if (violations.length === 0) {
		console.log('Portability checks passed');
		return;
	}

	console.error('Portability checks failed:\n');
	for (const violation of violations) {
		console.error(`- [${violation.checkId}] ${violation.relativePath}:${violation.line}`);
		console.error(`  ${violation.message}`);
		if (violation.text) {
			console.error(`  ${violation.text}`);
		}
	}

	process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	await main();
}
