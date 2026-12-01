import MagicString from 'magic-string';
import type { ModuleType, RolldownPlugin } from 'rolldown';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import {
	collectViewIntegrations,
	findViewOwner,
	isExemptFromViewReference,
	isViewModule,
	viewReferenceModuleSource,
} from '../server/view-reference.ts';
import { WORKER_CONSTRUCTOR_PATTERN, findWorkerUrls, isUnbundledWorkerUrl } from '../worker-urls.ts';
import { fromRolldownModuleId } from './rolldown-module-id.ts';

/** How one build emits the server graph that `ecopages start` runs. */
export type ServerGraphBuildOptions = {
	/** The server entry (`app.ts`). */
	entryPath: string;
	/**
	 * The modules of the server entry's import graph, found by a scan of the entry that stops at views. A view any of
	 * them imports becomes a View Reference.
	 */
	entryGraph?: ReadonlySet<string>;
	/**
	 * Scan mode: called with each module of the server entry's graph, and the build is only that scan. The plugins
	 * are then the View Reference plugin, which keeps the scan from entering views, and the collector.
	 */
	scanEntryGraph?: (file: string) => void;
	appRoot: string;
	/** Id written into the graph's copy of core and shared with the other manifests. */
	buildId?: string;
	/**
	 * The source config the graph is built from, relative to the graph's directory, written into its copy of core so a
	 * `createApp({ configFile })` naming another file fails instead of being ignored.
	 */
	sourceConfig?: string;
	integrations: readonly { name: string; extensions: readonly string[]; compilesPageModules: boolean }[];
	/** Called with each view the entry imports, so the build can record the explicit views it must prepare. */
	onViewReference?: (file: string) => void;
	/**
	 * Called with each `ssr: true` script emitted as an entry. Every module of the graph is an entry chunk, so the
	 * build cannot tell these from the build output.
	 */
	onSsrScriptEntry?: (file: string) => void;
};

const VIEW_REFERENCE_PREFIX = '\0ecopages:view-ref:';

/** Entry names whose output files keep a fixed name, so launchers and the deploy manifest can find them. */
export const FIXED_SERVER_GRAPH_ENTRY_FILES: Readonly<Record<string, string>> = {
	app: 'app.mjs',
	'eco.config': 'eco.config.mjs',
};

const EMITTED_SERVER_GRAPH_MODULE_PATTERN = /\/src\/deployment\/emitted-deployment\.[cm]?[jt]s$/u;
const CORE_PACKAGE_NAME = '@ecopages/core';

const packageNames = new Map<string, string | undefined>();

function nearestPackageName(file: string): string | undefined {
	let dir = path.dirname(file);
	while (true) {
		if (packageNames.has(dir)) return packageNames.get(dir);
		const manifest = path.join(dir, 'package.json');
		if (fileSystem.exists(manifest)) {
			const name = (JSON.parse(fileSystem.readFileSync(manifest).toString()) as { name?: string }).name;
			packageNames.set(dir, name);
			return name;
		}
		const parent = path.dirname(dir);
		if (parent === dir) return undefined;
		dir = parent;
	}
}

/**
 * True for the metadata module of the copy of core the graph bundles.
 *
 * @remarks
 * Matched by its place in the `@ecopages/core` package, not by this file's own path: the CLI that prepares the
 * graph may load another copy of core than the app installs, and the graph bundles the app's.
 */
function isEmittedServerGraphModule(id: string): boolean {
	const file = path.resolve(fromRolldownModuleId(id));
	return EMITTED_SERVER_GRAPH_MODULE_PATTERN.test(file) && nearestPackageName(file) === CORE_PACKAGE_NAME;
}

/** Placeholder the metadata module carries until its chunk renders, so no other transform rewrites the URL. */
const GRAPH_ROOT_URL_PLACEHOLDER = '__ECOPAGES_SERVER_GRAPH_ROOT_URL__';

const PARSER_LANGUAGES = ['js', 'jsx', 'ts', 'tsx'] as const;

/** Rolldown names modules by their real path, so the entry is compared the same way. */
function realpathOf(file: string): string {
	const resolved = path.resolve(file);
	return fileSystem.exists(resolved) ? fileSystem.realpath(resolved) : resolved;
}

function parserLanguage(moduleType: ModuleType): (typeof PARSER_LANGUAGES)[number] {
	return PARSER_LANGUAGES.find((language) => language === moduleType) ?? 'js';
}

/**
 * Turns the views the server entry's import graph imports into View References, as development does.
 *
 * @remarks
 * A view any module of `entryGraph` imports, at any depth, becomes a reference, so a handler file can import the
 * views it renders. The reference is a virtual module of its own, `\0ecopages:view-ref:<root-relative path>`, so it
 * is never the same module as the view: a Page that imports the same file as its Layout gets the real view, and the
 * view is emitted once, as its own chunk, which the module loader finds. A view whose Integration compiles Pages
 * itself (HTML Pages) has no module to emit; a module outside the entry's graph that imports one fails the build,
 * naming both files. In scan mode every module the scan reaches is in the entry's graph.
 */
function createViewReferencePlugin(options: ServerGraphBuildOptions): RolldownPlugin {
	const entryPath = realpathOf(options.entryPath);
	const entryGraph = options.entryGraph ? new Set([...options.entryGraph].map(realpathOf)) : undefined;
	const inEntryGraph = (file: string) =>
		options.scanEntryGraph !== undefined || file === entryPath || entryGraph?.has(file) === true;
	const integrations = collectViewIntegrations(options.integrations);
	const compilesPageModules = new Set(
		options.integrations
			.filter((integration) => integration.compilesPageModules)
			.map((integration) => integration.name),
	);
	return {
		name: 'ecopages-server-graph-view-references',
		resolveId: {
			order: 'pre',
			async handler(source, importer, extra) {
				if (!importer || importer.startsWith('\0')) return null;
				const importerPath = realpathOf(fromRolldownModuleId(importer));
				const resolved = await this.resolve(source, importer, { ...extra, skipSelf: true });
				if (!resolved || resolved.external) return null;
				const file = path.resolve(fromRolldownModuleId(resolved.id).split('?')[0]!);
				if (isExemptFromViewReference(file, { entryPath, appRoot: options.appRoot })) return null;
				const owner = findViewOwner(integrations, file);
				if (!owner || !isViewModule(file, fileSystem.readFileSync(file))) return null;
				if (inEntryGraph(importerPath))
					return `${VIEW_REFERENCE_PREFIX}${path.relative(options.appRoot, file)}`;
				if (compilesPageModules.has(owner.name)) {
					this.error(
						`${path.relative(options.appRoot, importerPath)} imports ${path.relative(options.appRoot, file)}, a view its Integration compiles itself, which only the server entry and the modules it imports can import. Import it from ${path.relative(options.appRoot, entryPath)} or a module it imports, where it becomes a View Reference.`,
					);
				}
				return null;
			},
		},
		load(id) {
			if (!id.startsWith(VIEW_REFERENCE_PREFIX)) return null;
			const file = path.resolve(options.appRoot, id.slice(VIEW_REFERENCE_PREFIX.length));
			const owner = findViewOwner(integrations, file);
			if (options.scanEntryGraph) {
				return {
					code: viewReferenceModuleSource(file, owner?.name, options.appRoot),
					moduleSideEffects: false,
				};
			}
			options.onViewReference?.(file);
			if (!owner || !compilesPageModules.has(owner.name)) this.emitFile({ type: 'chunk', id: file });
			return { code: viewReferenceModuleSource(file, owner?.name, options.appRoot), moduleSideEffects: false };
		},
	};
}

/** Scan mode: reports every module the scan of the server entry reaches. */
function createEntryGraphCollectorPlugin(collect: (file: string) => void): RolldownPlugin {
	return {
		name: 'ecopages-server-graph-entry-collector',
		transform: {
			order: 'post',
			handler(_code, id) {
				if (!id.startsWith('\0')) collect(realpathOf(fromRolldownModuleId(id)));
				return null;
			},
		},
	};
}

/**
 * Writes the graph's own directory and build id into its copy of `deployment/emitted-deployment.ts`.
 *
 * @remarks
 * The URL is inserted when that one chunk renders, after every transform, so no other module's output changes and no
 * transform rewrites `import.meta.url` for it. It climbs from the chunk's own file to the output root.
 */
function createServerGraphMetadataPlugin(options: ServerGraphBuildOptions): RolldownPlugin {
	return {
		name: 'ecopages-server-graph-metadata',
		load(id) {
			if (!isEmittedServerGraphModule(id)) return null;
			return [
				"import { fileURLToPath } from 'node:url';",
				`export const emittedServerGraph = { serverDir: fileURLToPath(${GRAPH_ROOT_URL_PLACEHOLDER}), buildId: ${JSON.stringify(options.buildId)}, sourceConfig: ${JSON.stringify(options.sourceConfig)} };`,
				'',
			].join('\n');
		},
		renderChunk(code, chunk) {
			if (!chunk.facadeModuleId || !isEmittedServerGraphModule(chunk.facadeModuleId)) return null;
			const toRoot = path.relative(path.dirname(chunk.fileName), '.') || '.';
			return {
				code: code.replaceAll(
					GRAPH_ROOT_URL_PLACEHOLDER,
					`new URL(${JSON.stringify(`${toRoot}/`)}, import.meta.url)`,
				),
				map: null,
			};
		},
	};
}

/**
 * Emits every module as a chunk that keeps its whole export signature.
 *
 * @remarks
 * A preserved module otherwise exports only what its importers use, so its file and hash change when another module
 * starts or stops using one of its exports. With every module an entry, a module's output depends only on its own
 * source and the file names of what it imports, which is what keeps unchanged modules on the same file across
 * builds. Virtual modules cannot be emitted by id and keep Rolldown's default.
 */
function createModuleSignaturePlugin(): RolldownPlugin {
	return {
		name: 'ecopages-server-graph-module-signatures',
		transform: {
			order: 'post',
			handler(_code, id) {
				if (id.startsWith('\0')) return null;
				this.emitFile({ type: 'chunk', id, preserveSignature: 'strict' });
				return null;
			},
		},
	};
}

/**
 * Builds each server `new Worker(new URL('./x', import.meta.url))` as an entry of the graph.
 *
 * @remarks
 * Node's `worker_threads` loads the emitted file as a module from its extension, so the URL's options are not read.
 * The expression becomes a `URL` object, the argument type Node requires. It runs before the other transforms, so the
 * `import.meta.url` it reads is still the source's, before a package module's `import.meta` is rewritten to its
 * installed file.
 */
function createServerWorkerEntriesPlugin(): RolldownPlugin {
	return {
		name: 'ecopages-server-graph-worker-entries',
		transform: {
			order: 'pre',
			filter: { code: WORKER_CONSTRUCTOR_PATTERN },
			async handler(code, id, meta) {
				const program = parseModuleSource(id, code, {
					sourceType: 'module',
					lang: parserLanguage(meta.moduleType),
				}).program;
				let source: MagicString | undefined;
				for (const url of findWorkerUrls(program, code)) {
					if ((url.kind !== 'entry' && url.kind !== 'classic') || isUnbundledWorkerUrl(url)) continue;
					const resolved = await this.resolve(url.specifier, id);
					if (!resolved || resolved.external) continue;
					const referenceId = this.emitFile({ type: 'chunk', id: resolved.id });
					source ??= new MagicString(code);
					source.overwrite(
						url.expression.start,
						url.expression.end,
						`new URL(import.meta.ROLLUP_FILE_URL_${referenceId})`,
					);
				}
				return source ? { code: source.toString(), map: source.generateMap({ hires: true }) } : null;
			},
		},
	};
}

type AstNode = { type?: string; start?: number; end?: number; [key: string]: unknown };

function isAstNode(value: unknown): value is AstNode {
	return typeof value === 'object' && value !== null;
}

function walk(value: unknown, visit: (node: AstNode) => void): void {
	if (Array.isArray(value)) {
		for (const child of value) walk(child, visit);
		return;
	}
	if (!isAstNode(value)) return;
	visit(value);
	for (const child of Object.values(value)) walk(child, visit);
}

/** Matches `import.meta.resolve('<bare specifier>')` and returns the specifier. */
function readImportMetaResolveSpecifier(node: AstNode): string | undefined {
	if (node.type !== 'CallExpression' || !isAstNode(node.callee)) return undefined;
	const callee = node.callee;
	if (callee.type !== 'MemberExpression' && callee.type !== 'StaticMemberExpression') return undefined;
	const object = callee.object;
	const property = callee.property;
	if (!isAstNode(object) || object.type !== 'MetaProperty') return undefined;
	if (!isAstNode(property) || property.name !== 'resolve') return undefined;
	const [argument] = Array.isArray(node.arguments) ? node.arguments : [];
	if (!isAstNode(argument) || argument.type !== 'Literal' || typeof argument.value !== 'string') return undefined;
	return /^(?:\.|\/|[a-z]+:)/u.test(argument.value) ? undefined : argument.value;
}

const IMPORT_META_RESOLVE_PATTERN = /import\.meta\.resolve\s*\(/u;

/**
 * Resolves a bundled module's `import.meta.resolve('<package>')` from the module's source location.
 *
 * @remarks
 * Bundled into the graph, a module resolves from its output file, where an isolated install (pnpm, Bun's isolated
 * linker) does not expose the packages it depends on but the app does not declare, such as an Integration's own
 * renderer. The call becomes the same relative URL the installed-package plugin gives that package as an external
 * import, so it holds wherever the graph and `node_modules` keep their relative positions. A package the app declares
 * stays a bare specifier, which the output file resolves as the source did.
 */
function createImportMetaResolvePlugin(): RolldownPlugin {
	return {
		name: 'ecopages-server-graph-import-meta-resolve',
		transform: {
			filter: { code: IMPORT_META_RESOLVE_PATTERN },
			async handler(code, id, meta) {
				if (id.startsWith('\0')) return null;
				const program = parseModuleSource(id, code, {
					sourceType: 'module',
					lang: parserLanguage(meta.moduleType),
				}).program;
				const calls: { start: number; end: number; specifier: string }[] = [];
				walk(program, (node) => {
					const specifier = readImportMetaResolveSpecifier(node);
					if (specifier && typeof node.start === 'number' && typeof node.end === 'number')
						calls.push({ start: node.start, end: node.end, specifier });
				});
				let source: MagicString | undefined;
				for (const call of calls) {
					const resolved = await this.resolve(call.specifier, id, { skipSelf: true });
					if (!resolved?.external || !/^(?:\.{1,2}\/|file:)/u.test(resolved.id)) continue;
					source ??= new MagicString(code);
					source.overwrite(
						call.start,
						call.end,
						resolved.id.startsWith('file:')
							? JSON.stringify(resolved.id)
							: `new URL(${JSON.stringify(resolved.id)}, import.meta.url).href`,
					);
				}
				return source ? { code: source.toString(), map: source.generateMap({ hires: true }) } : null;
			},
		},
	};
}

/** The plugins that make one build the server graph. */
export function createServerGraphPlugins(options: ServerGraphBuildOptions): RolldownPlugin[] {
	if (options.scanEntryGraph) {
		return [createViewReferencePlugin(options), createEntryGraphCollectorPlugin(options.scanEntryGraph)];
	}
	return [
		createViewReferencePlugin(options),
		createServerGraphMetadataPlugin(options),
		createServerWorkerEntriesPlugin(),
		createImportMetaResolvePlugin(),
		createModuleSignaturePlugin(),
	];
}
