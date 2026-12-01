import MagicString from 'magic-string';
import type { ModuleType, PluginContext, RolldownPlugin } from 'rolldown';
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
	 * them imports becomes a View Reference, unless the module is in `sharedModules`.
	 */
	entryGraph?: ReadonlySet<string>;
	/**
	 * The modules of `entryGraph` a route reaches too, each with one route that reaches it. They import real views,
	 * since one ESM module cannot import both a reference and the view.
	 */
	sharedModules?: ReadonlyMap<string, string>;
	/** Every entry but the server entry, read once the build has loaded its modules: routes, views, `ssr: true` scripts. */
	routeEntries?: () => readonly string[];
	/**
	 * Called at the end of loading when a route reaches a module of `entryGraph` that `sharedModules` does not list.
	 * The build then stops before it emits anything, with {@link SHARED_ENTRY_MODULES_MESSAGE}, and is run again
	 * with those modules shared.
	 */
	onSharedModules?: (modules: ReadonlyMap<string, string>) => void;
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
	/**
	 * Called with each view a module of the entry's graph imports, as a reference or not, so the build records every
	 * view `ctx.render` or `app.static` may receive.
	 */
	onEntryGraphView?: (file: string) => void;
	/**
	 * Called with each `ssr: true` script emitted as an entry. Every module of the graph is an entry chunk, so the
	 * build cannot tell these from the build output.
	 */
	onSsrScriptEntry?: (file: string) => void;
};

const VIEW_REFERENCE_PREFIX = '\0ecopages:view-ref:';

/** The error a build stops with when it found shared modules, so the caller runs it again with them shared. */
export const SHARED_ENTRY_MODULES_MESSAGE =
	'ecopages: a route reaches modules of the server entry graph; building again with them shared.';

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
 * Walks the module graph from every route entry and returns each module of `importsView` it reaches, with the
 * route that reached it first; `referenceFile` turns a View Reference id into the view it stands for.
 *
 * @remarks
 * Rolldown names modules by their real path, so module ids are compared as they are; only the route entries, which
 * come from configuration, are resolved through symlinks.
 */
function findRouteReachedModules(
	context: Pick<PluginContext, 'getModuleIds' | 'getModuleInfo'>,
	routes: readonly string[],
	importsView: ReadonlySet<string>,
	referenceFile: (id: string) => string | undefined,
): Map<string, string> {
	const idByFile = new Map<string, string>();
	for (const id of context.getModuleIds()) {
		if (!id.startsWith('\0')) idByFile.set(path.resolve(fromRolldownModuleId(id)), id);
	}
	const toFile = (id: string) => referenceFile(id) ?? path.resolve(fromRolldownModuleId(id));
	const found = new Map<string, string>();
	const visited = new Set<string>();
	for (const route of routes.map(realpathOf)) {
		const pending = [route];
		for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
			if (visited.has(file)) continue;
			visited.add(file);
			if (importsView.has(file)) found.set(file, route);
			const id = idByFile.get(file);
			const info = id ? context.getModuleInfo(id) : null;
			if (info) pending.push(...[...info.importedIds, ...info.dynamicallyImportedIds].map(toFile));
		}
	}
	return found;
}

/**
 * Turns the views `app.ts`'s own modules import into View References.
 *
 * @remarks
 * A module of `entryGraph`, the server entry's graph that a scan found by stopping at views, imports its views as
 * references, so `app.ts` and its handlers keep view code out of their own modules, as on 0.10.3. The reference is a
 * virtual module of its own, `\0ecopages:view-ref:<root-relative path>`, never the same module as the view; the view
 * is emitted once, as its own chunk, which the module loader finds.
 *
 * A route may reach a module of `entryGraph` too, such as a barrel a Page and a handler both import. One ESM module
 * cannot import both a reference and the view, so such a module imports the real view, which `ctx.render` accepts.
 * Which modules those are is known only once every module is loaded: at `buildEnd` the plugin walks the module graph
 * from every route entry, reading a reference as an edge to its view, since that is the import a shared module will
 * have. It names each module of `entryGraph` that imports a view, is reached, and is not in `sharedModules` (a
 * module that imports no view behaves the same either way), and stops the build before anything is emitted; the caller builds once more with those modules shared, and that second walk must find nothing
 * new. A view whose Integration compiles Pages itself (HTML Pages) has no module: a shared module or a route that
 * imports one fails the build, naming the files.
 */
function createViewReferencePlugin(options: ServerGraphBuildOptions): RolldownPlugin {
	const entryPath = realpathOf(options.entryPath);
	const scanning = options.scanEntryGraph !== undefined;
	const entryGraph = new Set([entryPath, ...[...(options.entryGraph ?? [])].map(realpathOf)]);
	const shared = new Map([...(options.sharedModules ?? [])].map(([module, route]) => [realpathOf(module), route]));
	const integrations = collectViewIntegrations(options.integrations);
	const compilesPageModules = new Set(
		options.integrations
			.filter((integration) => integration.compilesPageModules)
			.map((integration) => integration.name),
	);
	const compiledViewExtensions = options.integrations
		.filter((integration) => integration.compilesPageModules)
		.flatMap((integration) => integration.extensions);
	const importsView = new Set<string>();
	/**
	 * Whether an import needs the view check: every import of a module of the entry's graph, and elsewhere only an
	 * import naming a view whose Integration compiles Pages itself, which can only fail. Skipping the rest avoids
	 * resolving every import of the graph twice.
	 */
	const needsViewCheck = (importerPath: string, source: string) =>
		scanning ||
		entryGraph.has(importerPath) ||
		compiledViewExtensions.some((extension) => source.endsWith(extension));
	const relative = (file: string) => path.relative(options.appRoot, file);
	const realAppRoot = realpathOf(options.appRoot);
	const referenceFile = (id: string) =>
		id.startsWith(VIEW_REFERENCE_PREFIX)
			? path.resolve(realAppRoot, id.slice(VIEW_REFERENCE_PREFIX.length))
			: undefined;
	const viewOwnerOf = (file: string) => {
		if (isExemptFromViewReference(file, { entryPath, appRoot: options.appRoot })) return undefined;
		const owner = findViewOwner(integrations, file);
		return owner && isViewModule(file, fileSystem.readFileSync(file)) ? owner : undefined;
	};
	return {
		name: 'ecopages-server-graph-view-references',
		resolveId: {
			order: 'pre',
			async handler(source, importer, extra) {
				if (!importer || importer.startsWith('\0')) return null;
				const importerPath = path.resolve(fromRolldownModuleId(importer));
				if (!needsViewCheck(importerPath, source)) return null;
				const inEntryGraph = scanning || entryGraph.has(importerPath);
				const resolved = await this.resolve(source, importer, { ...extra, skipSelf: true });
				if (!resolved || resolved.external) return null;
				const file = path.resolve(fromRolldownModuleId(resolved.id).split('?')[0]!);
				const owner = viewOwnerOf(file);
				if (!owner) return null;
				if (inEntryGraph) importsView.add(importerPath);
				const route = shared.get(importerPath);
				if (inEntryGraph && !route) return `${VIEW_REFERENCE_PREFIX}${relative(file)}`;
				if (inEntryGraph) options.onEntryGraphView?.(file);
				if (!compilesPageModules.has(owner.name)) return null;
				this.error(
					route
						? `${relative(importerPath)} imports ${relative(file)}, a view its Integration compiles itself, but both ${relative(entryPath)} and the route ${relative(route)} reach ${relative(importerPath)}, so it cannot be a View Reference. Import the view from a module only ${relative(entryPath)} reaches.`
						: `${relative(importerPath)} imports ${relative(file)}, a view its Integration compiles itself, which only the server entry and the modules it imports can import. Import it from ${relative(entryPath)} or a module it imports, where it becomes a View Reference.`,
				);
			},
		},
		load(id) {
			const file = referenceFile(id);
			if (!file) return null;
			const owner = findViewOwner(integrations, file);
			if (!scanning) {
				options.onEntryGraphView?.(file);
				if (!owner || !compilesPageModules.has(owner.name)) this.emitFile({ type: 'chunk', id: file });
			}
			return { code: viewReferenceModuleSource(file, owner?.name, options.appRoot), moduleSideEffects: false };
		},
		buildEnd(error) {
			if (scanning || error || !options.routeEntries) return;
			const found = findRouteReachedModules(this, options.routeEntries(), importsView, referenceFile);
			found.delete(entryPath);
			for (const module of shared.keys()) found.delete(module);
			if (found.size === 0) return;
			if (options.sharedModules) {
				this.error(
					`ecopages: building with the shared modules found ${[...found.keys()].map(relative).join(', ')} shared as well; the server graph build is not deterministic.`,
				);
			}
			options.onSharedModules?.(found);
			this.error(SHARED_ENTRY_MODULES_MESSAGE);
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
