import { fileSystem } from '@ecopages/file-system';
import { formatRefusedImport, isImportableStylesheet, rebaseStylesheetReferences } from '@ecopages/core/processor';
import { createRequire } from 'node:module';
import { path } from '@ecopages/file-system/path';
import postcss from 'postcss';
import postcssImportDefault from 'postcss-import';
import type postcssImport from 'postcss-import';
import resolveImportIdDefault from './postcss-import-resolve-id.js';

type PostcssImportOptions = NonNullable<Parameters<typeof postcssImport>[0]>;
type ResolveImportId = (id: string, base: string, options: PostcssImportOptions, node: unknown) => Promise<string>;
type PackageJson = {
	style?: string;
	main?: string;
	exports?: Record<string, string | { style?: string; import?: string; require?: string; default?: string }>;
};

/**
 * Finds the nearest directory containing a package.json by walking up from a file path.
 * Falls back to `process.cwd()` when no package.json is found.
 */
export function resolveAppRootFromPath(filePath: string): string {
	let dir = path.dirname(path.resolve(filePath));
	const filesystemRoot = path.parse(dir).root;

	while (dir !== filesystemRoot) {
		if (fileSystem.exists(path.join(dir, 'package.json'))) {
			return dir;
		}

		const parent = path.dirname(dir);
		if (parent === dir) {
			break;
		}
		dir = parent;
	}

	return path.cwd();
}

function loadPostcssImport(requireFromApp: NodeRequire): typeof postcssImportDefault {
	try {
		return requireFromApp('postcss-import') as typeof postcssImportDefault;
	} catch {
		return postcssImportDefault;
	}
}

/**
 * @remarks
 * The fallback is imported statically: a server bundle that inlines this module keeps the import, where a
 * `require` relative to this module would resolve from the bundle's folder.
 */
function loadResolveImportId(requireFromApp: NodeRequire): ResolveImportId {
	try {
		return requireFromApp('postcss-import/lib/resolve-id') as ResolveImportId;
	} catch {
		return resolveImportIdDefault;
	}
}

function splitPackageSpecifier(id: string): { packageName: string; subpath: string } {
	if (id.startsWith('@')) {
		const [scope, name, ...rest] = id.split('/');
		return {
			packageName: `${scope}/${name}`,
			subpath: rest.join('/'),
		};
	}

	const [packageName, ...rest] = id.split('/');
	return { packageName, subpath: rest.join('/') };
}

function resolveExportTarget(pkg: PackageJson, packageDir: string, subpath: string): string | null {
	const exports = pkg.exports;
	if (!exports) {
		return null;
	}

	const keys = [`./${subpath}`, `./${subpath.replace(/\.css$/, '')}`];
	for (const key of keys) {
		const entry = exports[key];
		if (!entry) {
			continue;
		}

		const target =
			typeof entry === 'string' ? entry : (entry.style ?? entry.import ?? entry.require ?? entry.default);
		if (!target) {
			continue;
		}

		const resolved = path.join(packageDir, target);
		if (fileSystem.exists(resolved)) {
			return resolved;
		}
	}

	return null;
}

function findPackageDirFromNodeModules(packageName: string, appRoot: string): string | null {
	let dir = path.resolve(appRoot);
	const filesystemRoot = path.parse(dir).root;

	while (true) {
		const candidate = path.join(dir, 'node_modules', packageName, 'package.json');
		if (fileSystem.exists(candidate)) {
			return path.dirname(candidate);
		}

		if (dir === filesystemRoot) {
			break;
		}

		const parent = path.dirname(dir);
		if (parent === dir) {
			break;
		}
		dir = parent;
	}

	return null;
}

function resolveBarePackageImport(id: string, appRoot: string): string {
	const { packageName, subpath } = splitPackageSpecifier(id);
	const packageDir = findPackageDirFromNodeModules(packageName, appRoot);
	if (!packageDir) {
		throw new Error(`Unable to locate package "${packageName}" from "${appRoot}"`);
	}
	const packageJsonPath = path.join(packageDir, 'package.json');
	const pkg = JSON.parse(fileSystem.readFileSync(packageJsonPath)) as PackageJson;

	if (subpath) {
		const directPath = path.join(packageDir, subpath);
		if (fileSystem.exists(directPath)) {
			return directPath;
		}

		const exportPath = resolveExportTarget(pkg, packageDir, subpath);
		if (exportPath) {
			return exportPath;
		}

		throw new Error(`Unable to resolve "${id}"`);
	}

	if (pkg.style) {
		const stylePath = path.join(packageDir, pkg.style);
		if (fileSystem.exists(stylePath)) {
			return stylePath;
		}
	}

	const indexCssPath = path.join(packageDir, 'index.css');
	if (fileSystem.exists(indexCssPath)) {
		return indexCssPath;
	}

	if (pkg.main && /\.css$/.test(pkg.main)) {
		const mainPath = path.join(packageDir, pkg.main);
		if (fileSystem.exists(mainPath)) {
			return mainPath;
		}
	}

	throw new Error(`Unable to resolve CSS entry for package "${id}"`);
}

/**
 * Rebases the relative `url()` references of the declarations postcss-import inlined from other files, so they
 * resolve from the importing stylesheet as they did from their own file.
 *
 * @remarks
 * Core resolves a processed stylesheet's relative references from its source file's real directory and emits the
 * files they name; without this, `url(files/font.woff2)` from `@import '@fontsource/inter'` would resolve beside
 * the app's file. Core's {@link rebaseStylesheetReferences} does the rewrite with its stylesheet tokenizer; core
 * decides which referenced files it copies.
 */
function rebaseInlinedUrls(): postcss.Plugin {
	return {
		postcssPlugin: 'ecopages-rebase-inlined-urls',
		Once(root) {
			const entry = root.source?.input.file;
			if (!entry) return;
			root.walkDecls((decl) => {
				const file = decl.source?.input.file;
				if (!file || file === entry || !/url\(|image-set\(/i.test(decl.value)) return;
				decl.value = rebaseStylesheetReferences(decl.value, file, entry);
			});
		},
	};
}

const IMPORT_SPECIFIER = /^\s*(?:url\(\s*)?(?:"([^"]*)"|'([^']*)'|([^\s)'"]+))/i;
const REMOTE_SPECIFIER = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

/** The partial an `@import` at-rule names, or `undefined` for a remote, `data:` or unparsable one. */
function importSpecifier(node: postcss.AtRule): string | undefined {
	const match = IMPORT_SPECIFIER.exec(node.params);
	const specifier = match?.[1] ?? match?.[2] ?? match?.[3];
	return specifier && !REMOTE_SPECIFIER.test(specifier) ? specifier : undefined;
}

const IMPORT_TARGET = /^\s*(?:url\(\s*(?:"[^"]*"|'[^']*'|[^\s)'"]+)\s*\)|"[^"]*"|'[^']*')/i;
const ANONYMOUS_LAYER = /^layer(?![\w(-])/i;
const NAMED_LAYER = /^layer\(\s*([^)]+?)\s*\)/i;

/** What an `@import` says after its file: `layer(...)`, `supports(...)` and a media query, or an empty string. */
const importConditions = (node: postcss.AtRule): string =>
	node.params.replace(IMPORT_TARGET, '').trim().replace(/\s+/g, ' ');

/** What to change in the `@import`s of one stylesheet before `postcss-import` runs, by their offset in its source. */
type ImportEdits = { removed: Set<number>; toUrl: Set<number> };

/** What {@link planImports} found in a stylesheet and the partials it reaches. */
type ImportPlan = {
	edits: Map<string, ImportEdits>;
	/** The `@import`s of files that are not stylesheets, to put at the top of the output. */
	refused: postcss.AtRule[];
};

/**
 * Writes the string of an `@import` as a `url()`, which means the same.
 *
 * @remarks
 * Tailwind v4 inlines every `@import "file"` it finds, whatever the file and wherever the at-rule stands, and leaves
 * an `@import url("file")` to the browser.
 */
function toUrlImport(params: string): string {
	return params.replace(/^\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/su, 'url($1)');
}

/**
 * The `url()` form of an `@import` of `file`, written from `entryFile`, where it moves to.
 *
 * @remarks
 * A specifier that is not a path from `file` to the real path `target`, such as a package name, stays as written. The
 * path starts at the real path of the directory `file` is in, as it does for `postcss-import`: a linked file keeps the
 * directory of its link.
 */
function hoistedParams(node: postcss.AtRule, file: string, target: string, entryFile: string): string {
	const params = toUrlImport(node.params);
	if (file === entryFile) return params;
	const named = path.resolve(fileSystem.realpath(path.dirname(file)), importSpecifier(node) ?? '');
	const isPath = fileSystem.exists(named) && fileSystem.realpath(named) === target;
	return isPath ? rebaseStylesheetReferences(params, file, entryFile) : params;
}

/**
 * Finds the `@import`s, in the entry stylesheet and the partials it reaches, that must not be inlined: those of a
 * file that is not a stylesheet, and those of a stylesheet that a later `@import` imports again.
 *
 * @remarks
 * Core's `isImportableStylesheet` decides what is a stylesheet, by the real path, before the file is read. Such an
 * `@import` is reported to `warn` and kept as a `url()`, and so is each `@import` that leads to one: `postcss-import`
 * skips an `@import` that follows a rule, and Tailwind would read that partial itself.
 *
 * `postcss-import` inlines a stylesheet where it is first imported, but the cascade orders it at its last import, as
 * core and Lightning CSS do. So the walk goes from the last `@import` to the first and keeps the one it meets first of
 * each file under the same conditions, those of the `@import`s that lead to it included. It does not enter a file it
 * drops, so what that file imports counts only where it is kept.
 *
 * An edit is for a file, wherever that is imported, so an `@import` goes only when no place needs it. Where one place
 * does and another does not, `postcss-import` decides, and keeps the first. An `@import` that closes a cycle is not
 * counted, since `postcss-import` skips it, and one inside a block counts for no other place, since it stays there. An
 * `@import` that does not resolve is left to `postcss-import`, which reports it.
 */
async function planImports(
	entry: postcss.Root,
	entryFile: string,
	resolve: ResolveImportId,
	options: PostcssImportOptions,
	warn: (message: string, node: postcss.AtRule) => void,
): Promise<ImportPlan> {
	const edits: ImportPlan['edits'] = new Map();
	const refused = new Map<string, postcss.AtRule>();
	const warnings: [message: string, node: postcss.AtRule][] = [];
	const kept = new Set<string>();
	const keptStatements = new Set<string>();
	const dropped: { file: string; offset: number }[] = [];
	const partials = new Map<string, postcss.Root>();
	let anonymousLayers = 0;

	const editsOf = (file: string): ImportEdits => {
		const known = edits.get(file) ?? { removed: new Set<number>(), toUrl: new Set<number>() };
		edits.set(file, known);
		return known;
	};

	const readPartial = async (file: string): Promise<postcss.Root> => {
		const known = partials.get(file);
		if (known) return known;
		const partial = postcss.parse(await fileSystem.readFile(file), { from: file });
		partials.set(file, partial);
		return partial;
	};

	/** Whether an `@import` is the last of `target` under `conditions`. An anonymous layer is never the same as another. */
	const keep = (statement: { file: string; offset: number }, target: string, conditions: string[]): boolean => {
		const isUnique = conditions.some((condition) => ANONYMOUS_LAYER.test(condition));
		const key = JSON.stringify([target, ...conditions, ...(isUnique ? [(anonymousLayers += 1)] : [])]);
		if (kept.has(key)) {
			dropped.push(statement);
			return false;
		}
		kept.add(key);
		keptStatements.add(`${statement.offset}:${statement.file}`);
		return true;
	};

	const resolveTarget = (specifier: string, file: string, node: postcss.AtRule): Promise<string | undefined> =>
		resolve(specifier, path.dirname(file), options, node).catch(() => undefined);

	const refuse = (statement: { file: string; offset: number }, node: postcss.AtRule, target: string): void => {
		const real = fileSystem.realpath(target);
		warnings.push([formatRefusedImport(importSpecifier(node)!, statement.file, real), node]);
		const params = hoistedParams(node, statement.file, real, entryFile);
		refused.set(JSON.stringify([real, importConditions(node)]), node.clone({ params }));
		editsOf(statement.file).removed.add(statement.offset);
	};

	/** Returns whether an `@import` of a file that is not a stylesheet was found in `root` or below it. */
	const visit = async (
		root: postcss.Root,
		file: string,
		ancestors: string[],
		conditions: string[],
	): Promise<boolean> => {
		const nodes: postcss.AtRule[] = [];
		root.walkAtRules(/^import$/i, (node) => void nodes.unshift(node));
		let reachesRefused = false;
		for (const node of nodes) {
			const specifier = importSpecifier(node);
			const offset = node.source?.start?.offset;
			if (!specifier || offset === undefined) continue;

			const target = await resolveTarget(specifier, file, node);
			if (target === undefined || ancestors.includes(target)) continue;
			const exists = fileSystem.exists(target);
			if (exists && !isImportableStylesheet(fileSystem.realpath(target))) {
				refuse({ file, offset }, node, target);
				reachesRefused = true;
				continue;
			}
			const isNested = node.parent !== root;
			const all = [...conditions, isNested ? `nested at ${offset} in ${file}` : importConditions(node)].filter(
				Boolean,
			);
			if (!isNested && !keep({ file, offset }, target, all)) continue;
			try {
				if (await visit(await readPartial(target), target, [...ancestors, target], all)) {
					editsOf(file).toUrl.add(offset);
					reachesRefused = true;
				}
			} catch {
				continue;
			}
		}
		return reachesRefused;
	};

	await visit(entry, entryFile, [entryFile], []);

	for (const { file, offset } of dropped) {
		if (!keptStatements.has(`${offset}:${file}`)) editsOf(file).removed.add(offset);
	}
	for (const [message, node] of warnings.reverse()) warn(message, node);
	return { edits, refused: [...refused.values()].reverse() };
}

/**
 * Applies the edits of one stylesheet.
 *
 * @remarks
 * A removed `@import` into a named layer leaves `@layer name;`, since the first mention of a layer sets its order.
 */
function editImports(root: postcss.Root, { removed, toUrl }: ImportEdits): void {
	root.walkAtRules(/^import$/i, (node) => {
		const offset = node.source?.start?.offset;
		if (offset === undefined) return;
		const layer = removed.has(offset) ? NAMED_LAYER.exec(importConditions(node))?.[1] : undefined;
		if (layer) node.replaceWith(postcss.atRule({ name: 'layer', params: layer, source: node.source }));
		else if (removed.has(offset)) node.remove();
		else if (toUrl.has(offset)) node.params = toUrlImport(node.params);
	});
}

/** Puts `imports` at the top of `root`, after its `@charset`, where an `@import` has to stand. */
function hoistImports(root: postcss.Root, imports: postcss.AtRule[]): void {
	if (imports.length === 0) return;
	const first = root.first;
	if (first?.type === 'atrule' && first.name.toLowerCase() === 'charset') first.after(imports);
	else root.prepend(imports);
}

/**
 * Reads the stylesheet `postcss-import` inlines.
 *
 * @remarks
 * {@link planImports} has taken out the `@import`s of other files. This also covers the input it cannot plan, CSS
 * without a file name, so no other file is ever read.
 */
async function readImportedStylesheet(file: string): Promise<string> {
	if (!isImportableStylesheet(fileSystem.realpath(file))) {
		throw new Error(`[ecopages] An @import names ${file}, which is not a stylesheet.`);
	}
	return fileSystem.readFile(file);
}

/**
 * Creates a postcss-import step that resolves bare package imports from the app root, orders a stylesheet imported
 * twice at its last import as the cascade does, leaves the `@import` of a file that is not a stylesheet external with
 * a warning, and rebases the relative `url()` references of the files it inlines onto the importing stylesheet.
 *
 * @remarks
 * Every run builds its own `postcss-import` instance, since which imports it drops depends on the stylesheet.
 */
export function createAppAwarePostcssImport(appRoot: string): postcss.AcceptedPlugin {
	const requireFromApp = createRequire(path.join(appRoot, 'package.json'));
	const postcssImport = loadPostcssImport(requireFromApp);
	const resolveImportId = loadResolveImportId(requireFromApp);

	const resolve: ResolveImportId = (id, base, options, node) => {
		return resolveImportId(id, base, options, node).catch((error: unknown) => {
			if (id.startsWith('.') || path.isAbsolute(id)) {
				throw error;
			}

			try {
				return resolveBarePackageImport(id, appRoot);
			} catch {
				throw error;
			}
		});
	};
	const importOptions: PostcssImportOptions = {
		root: appRoot,
		path: [],
		addModulesDirectories: [],
		resolve: resolve as unknown as NonNullable<PostcssImportOptions['resolve']>,
	};

	return {
		postcssPlugin: 'ecopages-postcss-import',
		async Once(root, { result }) {
			const entryFile = root.source?.input.file;
			const plan = entryFile
				? await planImports(root, entryFile, resolve, importOptions, (message, node) => {
						result.warn(message, { node });
					})
				: undefined;
			const entryEdits = entryFile ? plan?.edits.get(entryFile) : undefined;
			if (entryEdits) editImports(root, entryEdits);

			const inner = await postcss([
				postcssImport({
					...importOptions,
					load: async (filename: string) => {
						const css = await readImportedStylesheet(filename);
						const edits = plan?.edits.get(filename);
						if (!edits) return css;
						const partial = postcss.parse(css, { from: filename });
						editImports(partial, edits);
						return partial.toString();
					},
				}),
				rebaseInlinedUrls(),
			]).process(root, { from: entryFile });
			result.messages.push(...inner.messages);
			if (plan) hoistImports(root, plan.refused);
		},
	};
}
