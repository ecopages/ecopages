import { createRequire } from 'node:module';
import MagicString from 'magic-string';
import type { PluginContext, RolldownPlugin } from 'rolldown';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import {
	collectViewIntegrations,
	findViewOwner,
	isExemptFromViewReference,
	viewReferenceModuleSource,
} from '../server/view-reference.ts';
import { isViewModule } from '../server/view-module.ts';
import { isScriptModule } from '../../plugins/eco-factory-calls.ts';
import { WORKER_CONSTRUCTOR_PATTERN, findWorkerUrls, isUnbundledWorkerUrl } from '../worker-urls.ts';
import { parserLanguage } from './parser-language.ts';
import { fromRolldownModuleId } from './rolldown-module-id.ts';
import { isPackageSourceKey, toSourceKey } from '../../utils/source-key.ts';
import { publishedEcopagesPackageOf } from '../../utils/ecopages-packages.ts';
import { createModuleFilesPlugin, type ModuleFilesOptions } from './module-files-plugin.ts';
import { createBuildOnlyImportGuardPlugin } from './build-only-import-guard-plugin.ts';
import { SERVE_CONFIG_FILENAME } from '../../deployment/serve-config.ts';

/** How one build emits the server graph that `ecopages start` runs. */
export type ServerGraphBuildOptions = {
	/** The server entry (`app.ts`). */
	entryPath: string;
	/**
	 * Endpoint route entries (`pages/**\/*.api.*`) that join the server entry's import graph scan so views they import
	 * become View References without being treated as page routes that mark themselves shared.
	 */
	endpointEntries?: readonly string[];
	/**
	 * The modules of the server entry and Endpoint import graphs, found by a scan that stops at views. A view any of
	 * them imports becomes a View Reference, unless the module is in `sharedModules`.
	 */
	entryGraph?: ReadonlySet<string>;
	/**
	 * The modules of `entryGraph` a route or a View Reference's view reaches too, each with one such entry that reaches
	 * it. They import real views, since one ESM module cannot import both a reference and the view.
	 */
	sharedModules?: ReadonlyMap<string, string>;
	/** Every entry but the server entry, read once the build has loaded its modules: routes, views, `ssr: true` scripts. */
	routeEntries?: () => readonly string[];
	/**
	 * Called at the end of loading when a route or a View Reference's view reaches a module of `entryGraph` that
	 * `sharedModules` does not list.
	 * The build then stops before it emits anything, with {@link SHARED_ENTRY_MODULES_MESSAGE}, and is run again
	 * with those modules shared; the caller fails when that build finds more.
	 */
	onSharedModules?: (modules: ReadonlyMap<string, string>) => void;
	/**
	 * Scan mode: called with each module of the server entry's graph, and the build is only that scan. The plugins
	 * are then the View Reference plugin, which keeps the scan from entering views, and the collector.
	 */
	scanEntryGraph?: (file: string) => void;
	appRoot: string;
	/**
	 * The build's working directory, relative to the graph's directory (`ServerGraph.cwd`), which the graph records so
	 * a start resolves a relative `configFile` and `rootDir` as the build did, wherever the graph runs.
	 */
	cwd: string;
	/**
	 * The source config the graph is built from, relative to the graph's directory, which the graph records so a
	 * `createApp({ configFile })` naming another file fails instead of being ignored.
	 */
	sourceConfig?: string;
	/** Other paths of the source config, relative to the graph's directory (`ServerGraph.sourceConfigAliases`). */
	sourceConfigAliases?: readonly string[];
	/**
	 * The source of the serve config the graph emits as `eco.serve.mjs` ({@link SERVE_CONFIG_MODULE_ID}), for a graph
	 * that `ecopages start` runs. Such a graph also fails when app code reaches a build-only package through the config
	 * or an Ecopages build entry ({@link createBuildOnlyImportGuardPlugin}).
	 */
	serveConfigSource?: string;
	/** Copies the files the modules name beside themselves ({@link createModuleFilesPlugin}); not for a dev graph. */
	moduleFiles?: ModuleFilesOptions;
	/** The source config, an absolute path, which app code must not reach build-only packages through. */
	configModule?: string;
	integrations: readonly { name: string; extensions: readonly string[]; compilesPageModules: boolean }[];
	/**
	 * Called with each view a module of the entry's graph imports, as a reference or not, so the build records every
	 * view `ctx.render` or `app.static` may receive. A scan reports each view the entry's graph imports.
	 */
	onEntryGraphView?: (file: string) => void;
	/** Called with each module of the entry's graph that imports a view, as a View Reference or as the real view. */
	onEntryGraphViewImporter?: (file: string) => void;
	/**
	 * Modules a graph already emitted, by real source path, with their file relative to the output: an import of one
	 * becomes an external import of that file, so a build that adds entries to the graph emits only new modules.
	 */
	reuseModules?: ReadonlyMap<string, string>;
	/** The files of `reuseModules` the graph made from CommonJS, whose names an import of the file does not give. */
	commonJsFiles?: ReadonlySet<string>;
	/** Called with the real source path of each module of `reuseModules` the build imports from its emitted file. */
	onReusedModule?: (file: string) => void;
	/**
	 * Called with each `ssr: true` script emitted as an entry. Every module of the graph is an entry chunk, so the
	 * build cannot tell these from the build output.
	 */
	onSsrScriptEntry?: (file: string) => void;
	/**
	 * Called with each import of an installed package the graph leaves for the runtime to load, so a standalone build
	 * can copy the package into the graph's `node_modules` and point the import there ({@link ServerGraphPackageImport}).
	 */
	onPackageImport?: (packageImport: ServerGraphPackageImport) => void;
};

/**
 * An import of an installed package that a server graph module leaves for the runtime to load, or the location of an
 * installed file whose module the graph compiled.
 *
 * @remarks
 * No module imports a location: it is a string in the module that gives the compiled code its `import.meta.url`. Its
 * `emittedAs` ends in `#location`, and a standalone build points it at the copied file.
 */
export type ServerGraphPackageImport = {
	/** The specifier the source module wrote, such as `react/jsx-runtime`, or the absolute path of an installed file. */
	specifier: string;
	/**
	 * The file the import resolved from: the module it is in, or core for a dependency of core that module does not
	 * reach; `undefined` for an import the build resolves from the app root.
	 */
	importer: string | undefined;
	/**
	 * The id the emitted module imports: `specifier` itself, or, for a package the app does not declare, a path to the
	 * installed file, relative to the graph's folder, that resolves where the app's `node_modules` does not reach.
	 */
	emittedAs: string;
};

const VIEW_REFERENCE_PREFIX = '\0ecopages:view-ref:';

/** The error a build stops with when it found shared modules, so the caller runs it again with them shared. */
export const SHARED_ENTRY_MODULES_MESSAGE =
	'ecopages: a route reaches modules of the server entry graph; building again with them shared.';

/** Entry names whose output files keep a fixed name, so launchers and the deploy manifest can find them. */
export const FIXED_SERVER_GRAPH_ENTRY_FILES: Readonly<Record<string, string>> = {
	app: 'app.mjs',
	'eco.serve': SERVE_CONFIG_FILENAME,
};

/** The id of the module the graph emits as `eco.serve.mjs`, whose source the build generates from the config. */
export const SERVE_CONFIG_MODULE_ID = '\0ecopages:serve-config';

/**
 * The core functions that read the graph an app runs from, by the core export that holds them: each import of that
 * export in the graph resolves to a graph-local module that binds the function to the graph.
 *
 * @remarks
 * `from` is the core export the bound function and the re-exports come from, and `reexport` what the module
 * re-exports beside the bound function. `@ecopages/core/create-app` and `@ecopages/core/config` are build entries, so
 * the graph takes both functions from `@ecopages/core/serve` and re-exports only `EcopagesApp`: in a graph,
 * `loadEcoPagesConfig()` returns the serve config `eco.serve.mjs` recorded, and app code imports nothing else from
 * `@ecopages/core/config`.
 */
const SERVER_GRAPH_BINDINGS = {
	'create-app': {
		exported: 'createApp',
		bound: 'createAppFromServerGraph',
		from: '@ecopages/core/serve',
		reexport: ['EcopagesApp'],
	},
	config: {
		exported: 'loadEcoPagesConfig',
		bound: 'loadServeConfigFromServerGraph',
		from: '@ecopages/core/serve',
		reexport: [],
	},
} as const;

type BindingName = keyof typeof SERVER_GRAPH_BINDINGS;

const BINDING_NAMES = Object.keys(SERVER_GRAPH_BINDINGS) as BindingName[];

const SERVER_GRAPH_MODULE_PREFIX = '\0ecopages:server-graph:';

const CORE_PACKAGE = '@ecopages/core';

/** The specifier the graph-local module imports the real export by. */
function canonicalSpecifier(name: BindingName): string {
	return `${CORE_PACKAGE}/${name}`;
}

function exportTarget(value: unknown): string | undefined {
	if (typeof value === 'string') return value;
	if (!value || typeof value !== 'object') return undefined;
	const conditions = value as Record<string, unknown>;
	return exportTarget(conditions.import ?? conditions.default ?? conditions.node);
}

const boundSpecifiersByRoot = new Map<string, ReadonlyMap<string, BindingName>>();

/**
 * Every specifier of the installed core that names one of the bound exports, from core's own exports map, with the
 * export each names.
 *
 * @remarks
 * A package may publish one export under several keys, as the npm build publishes `./create-app.ts` beside
 * `./create-app`; every key whose target is the bound export's file is bound, so no spelling bypasses the graph.
 * Answered once per app root.
 */
export function serverGraphBoundSpecifiers(appRoot: string): ReadonlyMap<string, BindingName> {
	const cached = boundSpecifiersByRoot.get(appRoot);
	if (cached) return cached;
	const bound = new Map<string, BindingName>(BINDING_NAMES.map((name) => [canonicalSpecifier(name), name]));
	const manifestPath = coreManifestPath(appRoot);
	if (manifestPath) {
		const exportsMap = (JSON.parse(fileSystem.readFileSync(manifestPath).toString()) as { exports?: unknown })
			.exports;
		if (exportsMap && typeof exportsMap === 'object') {
			const entries = Object.entries(exportsMap as Record<string, unknown>);
			for (const name of BINDING_NAMES) {
				const target = exportTarget((exportsMap as Record<string, unknown>)[`./${name}`]);
				if (!target) continue;
				for (const [key, value] of entries) {
					if (key.startsWith('./') && exportTarget(value) === target)
						bound.set(`${CORE_PACKAGE}${key.slice(1)}`, name);
				}
			}
		}
	}
	boundSpecifiersByRoot.set(appRoot, bound);
	return bound;
}

/** The `package.json` of the core the app at `appRoot` resolves, or `undefined` when it resolves none. */
function coreManifestPath(appRoot: string): string | undefined {
	let resolved: string;
	try {
		resolved = path.fromNative(
			createRequire(path.join(appRoot, 'package.json')).resolve(canonicalSpecifier('create-app')),
		);
	} catch {
		return undefined;
	}
	for (let dir = path.dirname(resolved); ; dir = path.dirname(dir)) {
		const manifest = path.join(dir, 'package.json');
		if (fileSystem.exists(manifest)) {
			const name = (JSON.parse(fileSystem.readFileSync(manifest).toString()) as { name?: unknown }).name;
			if (name === CORE_PACKAGE) return manifest;
		}
		if (path.dirname(dir) === dir) return undefined;
	}
}

/** Placeholder a graph-local module carries until its chunk renders, so no transform rewrites the URL. */
const GRAPH_ROOT_URL_PLACEHOLDER = '__ECOPAGES_SERVER_GRAPH_ROOT_URL__';

/** Rolldown names modules by their real path, so the entry is compared the same way. */
function realpathOf(file: string): string {
	const resolved = path.resolve(file);
	return fileSystem.exists(resolved) ? fileSystem.realpath(resolved) : resolved;
}

/**
 * Walks the module graph from every route entry and returns each module of `importsView` it reaches, with the
 * route that reached it first; `referenceFile` turns a View Reference id into the view it stands for.
 *
 * @remarks
 * The walk follows module ids, virtual ones included, so a route that reaches a module through a plugin's virtual
 * module, such as one that re-exports a barrel, is found too. A View Reference is read as an edge to its view, since
 * that is the import a shared module will have. Rolldown names modules by their real path, so module ids are compared
 * as they are; only the route entries, which come from configuration, are resolved through symlinks.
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
	const edgeTarget = (id: string) => {
		const view = referenceFile(id);
		return view === undefined ? id : (idByFile.get(view) ?? id);
	};
	const found = new Map<string, string>();
	const visited = new Set<string>();
	for (const route of routes.map(realpathOf)) {
		const start = idByFile.get(route);
		const pending = start ? [start] : [];
		for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
			if (visited.has(id)) continue;
			visited.add(id);
			if (!id.startsWith('\0')) {
				const file = path.resolve(fromRolldownModuleId(id));
				if (importsView.has(file)) found.set(file, route);
			}
			const info = context.getModuleInfo(id);
			if (info) pending.push(...[...info.importedIds, ...info.dynamicallyImportedIds].map(edgeTarget));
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
 * from every route entry and every view it emits for a reference, reading a reference as an edge to its view, since
 * that is the import a shared module will have. A view a start loads from `ctx.render` is a start like a route: one
 * that imports a module of `entryGraph`, such as a barrel `app.ts` imports too, must receive the real views that
 * module exports, not their references. It names each module of `entryGraph` that imports a view, is reached, and is not in `sharedModules` (a
 * module that imports no view behaves the same either way), and stops the build before anything is emitted; the caller
 * builds once more with those modules shared, and that second walk must find nothing new. A view whose Integration compiles Pages itself (HTML Pages) has no module: a shared module or a route that
 * imports one fails the build, naming the files.
 *
 * To tell a view, the hook resolves the import with every other plugin (`this.resolve`), and an import that is not a
 * reference keeps that result, external or not, so no import it checks is resolved twice.
 *
 * Each view the plugin emits as a chunk of its own is added to `emittedViews`: a start loads it from
 * `ctx.render`, yet no module imports it, so the shared-module walk and the build-only import guard both start from
 * it.
 */
function createViewReferencePlugin(
	options: ServerGraphBuildOptions,
	emittedViews: Set<string> = new Set(),
): RolldownPlugin {
	const entryPath = realpathOf(options.entryPath);
	const endpointEntries = new Set((options.endpointEntries ?? []).map(realpathOf));
	const scanning = options.scanEntryGraph !== undefined;
	const entryGraph = new Set([entryPath, ...endpointEntries, ...[...(options.entryGraph ?? [])].map(realpathOf)]);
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
	/**
	 * The file of each View Reference module, by its id. The id names the view by its source key, so the module's
	 * output file names no folder outside the app root, as a view of a linked package would by a relative path.
	 */
	const referenceFiles = new Map<string, string>();
	const referenceId = (file: string) => {
		const id = `${VIEW_REFERENCE_PREFIX}${toSourceKey(options.appRoot, file)}`;
		referenceFiles.set(id, file);
		return id;
	};
	const referenceFile = (id: string) => referenceFiles.get(id);
	const recordViewImporter = (importerPath: string) => {
		if (importsView.has(importerPath)) return;
		importsView.add(importerPath);
		if (!scanning) options.onEntryGraphViewImporter?.(importerPath);
	};
	/**
	 * Records that a module of the entry's graph imports a view, and fails the build for a view of a package that is
	 * not a script module.
	 *
	 * @remarks
	 * Only `eco.page` makes a view of a package: the Integrations that compile HTML and MDX Pages compile them from the
	 * app, and a start would revive the emitted module from a source it cannot locate.
	 */
	const recordEntryGraphView = (context: PluginContext, importerPath: string, file: string) => {
		if (!isScriptModule(file) && isPackageSourceKey(toSourceKey(options.appRoot, file))) {
			context.error(
				`${relative(importerPath)} imports ${relative(file)}, a ${path.extname(file)} view of a package. Only eco.page makes a view of a package: its Integration compiles an HTML or MDX view from the app. Move the view into the app, or declare it with eco.page in a script module of the package.`,
			);
		}
		recordViewImporter(importerPath);
	};
	const viewOwnerOf = (file: string) => {
		if (isExemptFromViewReference(file, { entryPath })) return undefined;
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
				if (!resolved || resolved.external) return resolved;
				const file = path.resolve(fromRolldownModuleId(resolved.id).split('?')[0]!);
				const owner = viewOwnerOf(file);
				if (!owner) return resolved;
				if (inEntryGraph) recordEntryGraphView(this, importerPath, file);
				const route = shared.get(importerPath);
				if (inEntryGraph && !route) return referenceId(file);
				if (inEntryGraph) options.onEntryGraphView?.(file);
				if (!compilesPageModules.has(owner.name)) return resolved;
				this.error(
					route
						? `${relative(importerPath)} imports ${relative(file)}, a view its Integration compiles itself, but both ${relative(entryPath)} (or an Endpoint) and ${relative(route)} reach ${relative(importerPath)}, so it cannot be a View Reference. Import the view from a module only ${relative(entryPath)} or an Endpoint reaches.`
						: `${relative(importerPath)} imports ${relative(file)}, a view its Integration compiles itself, which only the server entry, Endpoint files and the modules they import can import. Import it from ${relative(entryPath)}, an Endpoint or a module they import, where it becomes a View Reference.`,
				);
			},
		},
		load(id) {
			const file = referenceFile(id);
			if (!file) return null;
			const owner = findViewOwner(integrations, file);
			options.onEntryGraphView?.(file);
			if (!scanning && (!owner || !compilesPageModules.has(owner.name))) {
				this.emitFile({ type: 'chunk', id: file });
				emittedViews.add(file);
			}
			return { code: viewReferenceModuleSource(file, owner?.name, options.appRoot), moduleSideEffects: false };
		},
		buildEnd(error) {
			if (scanning || error || !options.routeEntries) return;
			const nonEndpointRouteEntries = options
				.routeEntries()
				.filter((route) => !endpointEntries.has(realpathOf(route)));
			const found = findRouteReachedModules(
				this,
				[...nonEndpointRouteEntries, ...emittedViews],
				importsView,
				referenceFile,
			);
			found.delete(entryPath);
			for (const module of shared.keys()) found.delete(module);
			if (found.size === 0) return;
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
 * Binds every `createApp` and `loadEcoPagesConfig` the graph's modules import to the graph itself.
 *
 * @remarks
 * Each import of `@ecopages/core/create-app` or `@ecopages/core/config`, under any key core publishes for them
 * ({@link serverGraphBoundSpecifiers}), resolves to a graph-local module that re-exports it ({@link SERVER_GRAPH_BINDINGS}), with the function replaced by one that hands the graph to its bound form
 * (`createAppFromServerGraph`, `loadEcoPagesConfigFromServerGraph`): the `file:` URL of its directory, read from the
 * module's own emitted URL, so it holds wherever the graph moves, and its source config, a path from the graph's
 * directory, so a `#` in a folder name or a config on another Windows drive survives. Core turns both into paths
 * (`serverGraphAt`), so the module names no path in native form. The URL climbs from the chunk's own file to the
 * output root, inserted when that one chunk renders, after every transform. The module's source is the same in
 * every build of the same project, so its file name is stable.
 *
 * Core stays one package that every graph shares, so a wrapper that imports `app.mjs`, or two apps in one host
 * process, each read their own graph from the module that created them, with no launcher or process state.
 */
function createServerGraphBindingPlugin(options: ServerGraphBuildOptions): RolldownPlugin {
	const cwd = `, cwd: ${JSON.stringify(options.cwd)}`;
	const sourceConfig =
		options.sourceConfig === undefined ? '' : `, sourceConfig: ${JSON.stringify(options.sourceConfig)}`;
	const aliases = options.sourceConfigAliases?.length
		? `, sourceConfigAliases: ${JSON.stringify(options.sourceConfigAliases)}`
		: '';
	const boundSpecifiers = serverGraphBoundSpecifiers(options.appRoot);
	const moduleSource = (name: BindingName) => {
		const { exported, bound, from, reexport } = SERVER_GRAPH_BINDINGS[name];
		const specifier = JSON.stringify(from);
		return [
			`import { ${bound} } from ${specifier};`,
			...(reexport.length > 0 ? [`export { ${reexport.join(', ')} } from ${specifier};`] : []),
			`const graph = { url: ${GRAPH_ROOT_URL_PLACEHOLDER}${cwd}${sourceConfig}${aliases} };`,
			`export function ${exported}(options) {`,
			`\treturn ${bound}(graph, options);`,
			'}',
			'',
		].join('\n');
	};
	return {
		name: 'ecopages-server-graph-binding',
		resolveId: {
			filter: { id: /^@ecopages\/core\// },
			handler(source, importer) {
				if (importer?.startsWith(SERVER_GRAPH_MODULE_PREFIX)) return { id: source, external: true };
				const name = boundSpecifiers.get(source);
				return name ? `${SERVER_GRAPH_MODULE_PREFIX}${name}` : null;
			},
		},
		load: {
			filter: { id: /^\0ecopages:server-graph:/u },
			handler(id) {
				const name = BINDING_NAMES.find((candidate) => id === `${SERVER_GRAPH_MODULE_PREFIX}${candidate}`);
				return name ? { code: moduleSource(name), moduleSideEffects: false } : null;
			},
		},
		renderChunk(code, chunk) {
			if (!chunk.facadeModuleId?.startsWith(SERVER_GRAPH_MODULE_PREFIX)) return null;
			const toRoot = path.relative(path.dirname(chunk.fileName), '.') || '.';
			return {
				code: code.replaceAll(
					GRAPH_ROOT_URL_PLACEHOLDER,
					`new URL(${JSON.stringify(`${toRoot}/`)}, import.meta.url).href`,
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

const NODE_WORKER_MODULES = new Set(['node:worker_threads', 'worker_threads']);

/** Whether `program` imports `Worker` from `node:worker_threads` under that name. */
function importsNodeWorker(program: unknown): boolean {
	const body = (program as { body?: unknown[] }).body ?? [];
	return body.some((statement) => {
		const node = statement as {
			type?: string;
			source?: { value?: unknown };
			specifiers?: Array<{ type?: string; imported?: { name?: string }; local?: { name?: string } }>;
		};
		return (
			node.type === 'ImportDeclaration' &&
			NODE_WORKER_MODULES.has(String(node.source?.value)) &&
			(node.specifiers ?? []).some(
				(specifier) => specifier.imported?.name === 'Worker' && specifier.local?.name === 'Worker',
			)
		);
	});
}

/**
 * Builds each server `new Worker(new URL('./x', import.meta.url))` as an entry of the graph.
 *
 * @remarks
 * Only a module that imports `Worker` from `node:worker_threads` makes server Workers: the global `Worker` is the
 * browser's, as in an `ssr: true` script that starts one only in the browser, and its module may need browser-only
 * build plugins the server graph does not have.
 *
 * Node's `worker_threads` loads the emitted file as a module from its extension, so the URL's options are not read.
 * The expression becomes a `URL` object, the argument type Node requires. It runs before the other transforms, so the
 * `import.meta.url` it reads is still the source's, before the config module's `import.meta` is rewritten.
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
				if (!importsNodeWorker(program)) return null;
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

/**
 * Fails the build when the graph would bundle a module of a published Ecopages package.
 *
 * @remarks
 * Core and the Ecopages packages stay external (`isEcopagesPackageExternal`), so the app, the config and every Worker
 * share the installed copy. An import that reaches one of their modules another way, such as a source path into a
 * linked checkout or an alias, would bundle a second copy beside it; the build names the import instead. The module
 * brings others of Ecopages along, so the error names the one that a file outside Ecopages imports. A relative id is no
 * such module: it names a file the graph imports and does not bundle.
 */
function createOneCorePlugin(options: ServerGraphBuildOptions): RolldownPlugin {
	return {
		name: 'ecopages-server-graph-one-core',
		buildEnd(error) {
			if (error) return;
			let bundled: { file: string; packageName: string; importer?: string } | undefined;
			for (const id of this.getModuleIds()) {
				if (id.startsWith('\0')) continue;
				const file = fromRolldownModuleId(id);
				if (!path.isAbsolute(file)) continue;
				const packageName = publishedEcopagesPackageOf(file);
				if (!packageName) continue;
				const info = this.getModuleInfo(id);
				const importer = [...(info?.importers ?? []), ...(info?.dynamicImporters ?? [])].find(
					(candidate) => !publishedEcopagesPackageOf(fromRolldownModuleId(candidate)),
				);
				bundled = { file, packageName, importer };
				if (importer) break;
			}
			if (!bundled) return;
			const { file, packageName, importer } = bundled;
			const from = importer ? path.relative(options.appRoot, fromRolldownModuleId(importer)) : 'the graph';
			this.error(
				`${from} imports ${file}, a module of ${packageName}, by its path. Import it as ${packageName} or one of its exports, so the app runs on the one installed ${packageName}.`,
			);
		},
	};
}

const REUSED_COMMONJS_MODULE = '\0ecopages:reused-commonjs:';

/**
 * Imports each module of `reuseModules` from the file the graph emitted it as, instead of building it again.
 *
 * @remarks
 * The emitted file of a CommonJS module has its `module.exports` as the default export and none of its names, and a
 * build cannot read names from a file it leaves external. A CommonJS module that requires the file stands in its place,
 * so Rolldown gives the names and the default as it does where it bundles the module.
 */
function createReuseModulesPlugin(
	reuseModules: ReadonlyMap<string, string>,
	commonJsFiles: ReadonlySet<string> | undefined,
	onReusedModule: ((file: string) => void) | undefined,
): RolldownPlugin {
	return {
		name: 'ecopages-server-graph-reuse-modules',
		resolveId: {
			order: 'pre',
			async handler(source, importer, extra) {
				if (importer?.startsWith(REUSED_COMMONJS_MODULE)) return { id: source, external: true };
				if (!importer || source.startsWith('\0')) return null;
				const resolved = await this.resolve(source, importer, { ...extra, skipSelf: true });
				if (!resolved || resolved.external || resolved.id.startsWith('\0')) return null;
				const file = realpathOf(fromRolldownModuleId(resolved.id));
				const emitted = reuseModules.get(file);
				if (!emitted) return null;
				onReusedModule?.(file);
				if (commonJsFiles?.has(emitted)) return `${REUSED_COMMONJS_MODULE}${emitted}`;
				return { id: `./${emitted}`, external: true };
			},
		},
		load: {
			filter: { id: new RegExp(`^${REUSED_COMMONJS_MODULE}`, 'u') },
			handler(id) {
				const emitted = JSON.stringify(`./${id.slice(REUSED_COMMONJS_MODULE.length)}`);
				return { code: `module.exports = require(${emitted}).default;`, moduleType: 'js' };
			},
		},
	};
}

const PRODUCTION_MODE_MODULE = '\0ecopages:server-graph-production-mode';

/**
 * Makes the server entry's first import set `NODE_ENV` to `production` when the environment leaves it unset.
 *
 * @remarks
 * The graph runs only in production: `ecopages build`, `preview` and `start` run it, and so does a plain
 * `node dist/server/app.mjs`. `createApp()` sets `NODE_ENV` when it is called, after the modules the entry imports
 * have run, and a package such as React picks its build from `NODE_ENV` as it is imported. ES modules run their
 * imports in order before their own code, so a first import is the one place that runs before every other module of
 * the graph. A value the environment sets is kept.
 */
function createProductionModePlugin(options: ServerGraphBuildOptions): RolldownPlugin {
	const entryPath = realpathOf(options.entryPath);
	return {
		name: 'ecopages-server-graph-production-mode',
		resolveId: {
			filter: { id: /^\0ecopages:server-graph-production-mode$/u },
			handler: (source) => source,
		},
		load: {
			filter: { id: /^\0ecopages:server-graph-production-mode$/u },
			handler: () => ({ code: "process.env.NODE_ENV ??= 'production';\n", moduleSideEffects: true }),
		},
		transform(code, id) {
			if (id.startsWith('\0') || /[?#]/u.test(id)) return null;
			const file = fromRolldownModuleId(id);
			if (path.basename(file) !== path.basename(entryPath) || realpathOf(file) !== entryPath) return null;
			const source = new MagicString(code).prepend(`import ${JSON.stringify(PRODUCTION_MODE_MODULE)};\n`);
			return { code: source.toString(), map: source.generateMap({ hires: true }) };
		},
	};
}

/** Loads the serve config the graph emits as `eco.serve.mjs` from the source the build generated. */
function createServeConfigPlugin(source: string): RolldownPlugin {
	return {
		name: 'ecopages-server-graph-serve-config',
		resolveId: {
			filter: { id: /^\0ecopages:serve-config$/u },
			handler: (id) => id,
		},
		load: {
			filter: { id: /^\0ecopages:serve-config$/u },
			handler: () => ({ code: source, moduleSideEffects: false }),
		},
	};
}

/** The plugins that make one build the server graph. */
export function createServerGraphPlugins(options: ServerGraphBuildOptions): RolldownPlugin[] {
	if (options.scanEntryGraph) {
		return [createViewReferencePlugin(options), createEntryGraphCollectorPlugin(options.scanEntryGraph)];
	}
	const emittedViews = new Set<string>();
	return [
		...(options.reuseModules
			? [createReuseModulesPlugin(options.reuseModules, options.commonJsFiles, options.onReusedModule)]
			: []),
		createProductionModePlugin(options),
		createOneCorePlugin(options),
		...(options.serveConfigSource === undefined
			? []
			: [
					createServeConfigPlugin(options.serveConfigSource),
					createBuildOnlyImportGuardPlugin({
						appRoot: options.appRoot,
						configModule: options.configModule,
						startEntries: () => [options.entryPath, ...(options.routeEntries?.() ?? []), ...emittedViews],
						boundSpecifiers: serverGraphBoundSpecifiers(options.appRoot),
					}),
				]),
		createViewReferencePlugin(options, emittedViews),
		createServerGraphBindingPlugin(options),
		createServerWorkerEntriesPlugin(),
		...(options.moduleFiles ? [createModuleFilesPlugin(options.appRoot, options.moduleFiles)] : []),
		createModuleSignaturePlugin(),
	];
}
