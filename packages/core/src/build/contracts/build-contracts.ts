import type { JsonValue } from '../../types/generated-file.ts';
import type { EcoBuildPlugin } from './build-types.ts';

/** A single artifact emitted by the build backend. */
export interface BuildOutput {
	path: string;
	/** Output bytes returned by a memory-only build request. */
	content?: string | Uint8Array;
	/** Whether the emitted filename is content-addressed according to the output naming policy. */
	contentHashed?: boolean;
}

/** Per-entrypoint dependency metadata surfaced alongside a build. */
export interface BuildDependencyGraph {
	/**
	 * Each entry's resolved absolute path, mapped to its static and dynamic source
	 * module closure, including inlined and tree-shaken imports and the entry itself,
	 * plus the files a plugin declared with `addWatchFile` for a module in it.
	 *
	 * @remarks
	 * Production caches hash these files to decide reuse, so an omitted module leaves stale output after it
	 * changes.
	 */
	entrypoints: Record<string, string[]>;
	/**
	 * Each module the build holds that a plugin provides, with the plugin's name: a `\0` virtual module it declared with
	 * `module()`, or an id one of its `onResolve` callbacks resolved, an external one included.
	 */
	pluginModules?: Record<string, string>;
	/**
	 * Resolved paths of the entries whose own module the bundler detected as CommonJS.
	 *
	 * @remarks
	 * Such an entry's output has a default export, `module.exports`, and no named exports. The development vendor
	 * graph reads it so importers can take named bindings from the default export.
	 */
	commonJsEntrypoints?: string[];
}

/**
 * One error or warning of a build.
 *
 * @remarks
 * `plugin` names the `EcoBuildPlugin` that threw, not the bridge plugin that hosts it. Terminal colour codes
 * are stripped from `message` and `frame`.
 */
export interface BuildLog {
	message: string;
	code?: string;
	plugin?: string;
	hook?: string;
	id?: string;
	loc?: { file?: string; line: number; column: number };
	frame?: string;
	stack?: string;
}

/** The result of a build that produced its outputs. */
export interface BuildSuccess {
	success: true;
	outputs: BuildOutput[];
	/** Warnings reported by the bundler. */
	warnings: BuildLog[];
	dependencyGraph: BuildDependencyGraph;
	/**
	 * Emitted absolute output paths keyed by the entry path or name the caller
	 * passed, plus the bundler's facade path when that spelling differs.
	 */
	entryOutputs: Record<string, string>;
	/** All emitted chunks keyed by absolute output path; local external edges remain leaves. */
	outputGraph: Record<string, BuildChunk>;
	/** Each import a plugin exposed, with the output of the module it loads; see {@link BuildOptions.exposedImports}. */
	exposedImports?: ExposedImportOutput[];
}

/** An `import(specifier)` in the module `importer`, and the absolute path of the file it loads. */
export interface ExposedImportOutput {
	importer: string;
	specifier: string;
	output: string;
}

/** The result of a build that failed: it emitted nothing and says why. */
export interface BuildFailure {
	success: false;
	/** The errors of the build. */
	logs: BuildLog[];
	/**
	 * The files outside `node_modules` it read before it failed, and those its plugins declared with `addWatchFile`; a
	 * fix may be in any of them.
	 */
	watchFiles?: string[];
}

/** The full result of one `BuildAdapter.build` call. */
export type BuildResult = BuildSuccess | BuildFailure;

export interface BuildChunk {
	fileName: string;
	imports: string[];
	dynamicImports: string[];
	isEntry: boolean;
	facadeModuleId: string | null;
	/** Absolute source paths of the modules bundled into this chunk; virtual modules are left out. */
	modules: string[];
}

/** Targets supported by the Ecopages build adapter. */
export type BuildTarget =
	| 'browser'
	| 'node'
	| 'es3'
	| 'es5'
	| 'esnext'
	| `es${number}`
	| `chrome${string}`
	| `edge${string}`
	| `firefox${string}`
	| `safari${string}`
	| `hermes${string}`
	| `deno${string}`
	| `ios${string}`;

/** Output formats normalized by the Ecopages build adapter. */
export type BuildFormat = 'esm' | 'cjs' | 'iife';

/** Source map modes accepted by the Ecopages build adapter. */
export type BuildSourcemap = 'none' | 'inline' | 'external' | 'linked' | 'hidden';

/**
 * Options accepted by every `BuildAdapter.build` call.
 *
 * @remarks
 * Fields that the adapter can forward are honored. `splitting: false` disables
 * Rolldown code splitting for single-entrypoint builds.
 */
export interface BuildOptions {
	environment: BuildEnvironment;
	entrypoints: string[] | Record<string, string>;
	outdir?: string;
	naming?: string;
	conditions?: string[];
	define?: Record<string, string>;
	minify?: boolean;
	treeshaking?: boolean;
	target?: BuildTarget;
	format?: BuildFormat;
	sourcemap?: BuildSourcemap;
	/** When `false` with a single entrypoint, inlines dynamic imports into one output file. */
	splitting?: boolean;
	/** Emits one output module per source module so separate server emits can share module identity. */
	preserveModules?: boolean;
	preserveModulesRoot?: string;
	root?: string;
	externalPackages?: boolean;
	/**
	 * Receives one warning per build that leaves packages resolving outside `root` external, keyed by its output,
	 * the entry files in `runtimeOutdir` (or `outdir`).
	 *
	 * @remarks
	 * Set by the production server graph only, which records the warning for the deploy step to log: module builds
	 * that the running server makes on the deploy target stay silent.
	 */
	reportPackagesOutsideRoot?: (report: { output: string; warning: string }) => void;
	/** Directory the output runs from when it is written to a staging `outdir` first. Defaults to `outdir`. */
	runtimeOutdir?: string;
	/** Keep generated outputs in the returned result instead of writing files to disk. */
	writeToDisk?: boolean;
	external?: string[];
	jsx?: {
		development?: boolean;
		factory?: string;
		fragment?: string;
		importSource?: string;
		runtime?: 'classic' | 'automatic';
		sideEffects?: boolean;
	};
	plugins?: EcoBuildPlugin[];
	/**
	 * How the build compiles the stylesheets its modules import; defaults to `.css` files exported as written.
	 *
	 * @remarks
	 * Server and browser requests set it from the app: the extensions of the registered stylesheet Processor (see
	 * `StylesheetKinds`) and core's `compileStylesheetModule`, so both environments give an import the same CSS.
	 */
	stylesheets?: BuildStylesheets;
	/**
	 * How the build loads the asset files its modules import, such as images; without it, importing one fails.
	 *
	 * @remarks
	 * Server and browser requests set it from the Processors of the app that implement `loadAsset`, so both environments
	 * give an import the same value.
	 */
	assets?: BuildAssets;
	/**
	 * Builds each `new Worker(new URL('./x.ts', import.meta.url), { type: 'module' })`, and the same with
	 * `SharedWorker`, as its own entry and points the URL at the emitted file. Browser builds only; defaults to `true`.
	 *
	 * @remarks
	 * The dev transform server sets `false`: it compiles one module at a time and points the URL at its own module URL.
	 */
	workerEntries?: boolean;
	/**
	 * Fails the build when its code reads an export that needs a server-only import. Browser builds only; defaults to
	 * `true`.
	 *
	 * @remarks
	 * The dev transform server sets `false`: it compiles one module at a time, so it never sees another module use the
	 * export, only the code React Refresh adds beside it.
	 */
	serverOnlyExportGuard?: boolean;
	/** Lets resolve hooks read and replace import attributes. */
	importAttributes?: boolean;
	/**
	 * Builds each `ssr: true` script a declaration lists as an entry of the same build. Server builds only; defaults to `false`.
	 */
	ssrScriptEntries?: boolean;
	/**
	 * The stylesheets the Pages a browser build serves deliver: each of their Components' declared and discovered
	 * CSS. With it, a CSS Module a script imports counts as reaching a Page only when it is listed.
	 *
	 * @remarks
	 * The production browser build passes what planning collected from the Pages it builds for. Without it, the check
	 * reads the discovery records the component meta transform made in this process, which a build that transforms
	 * the declarations itself, or development, has.
	 */
	deliveredStylesheets?: readonly string[];
	/**
	 * The stylesheets every Page that loads an entry delivers, by the entry's file.
	 *
	 * @remarks
	 * With it, a CSS Module must be delivered by every Page of every entry that reaches its importer, so one Page's
	 * stylesheet never stands in for another's. An entry it does not list takes `deliveredStylesheets`.
	 */
	deliveredStylesheetsByEntry?: Readonly<Record<string, readonly string[]>>;
	/**
	 * Makes this build the server graph `ecopages start` runs: View References keyed on the server entry, one core
	 * kept external, `createApp` and `loadEcoPagesConfig` bound to the graph, server Worker entries, and every module
	 * emitted with its whole export signature.
	 * Server builds with `preserveModules` only.
	 */
	serverGraph?: import('../rolldown/server-graph-plugins.ts').ServerGraphBuildOptions;
	/**
	 * Enables package grouping for the production app-wide browser build. Also checks that each published
	 * Ecopages package in that browser graph comes from one package root.
	 *
	 * @remarks
	 * With code splitting, each published Ecopages package gets a `vendor-ecopages-<name>-[hash].js` chunk for
	 * its non-entry native JavaScript and TypeScript modules, with no minimum size. A Page that imports any of
	 * those modules evaluates all the captured modules of that package. Keep their top-level work to defining
	 * functions, classes and state.
	 *
	 * Other installed package modules use the `vendor-<package>-[hash].js` grouping when the package reaches
	 * `minSize` source bytes. Development vendor builds leave this option unset.
	 */
	packageChunks?: { minSize: number };
	/**
	 * Lets the plugins give the module of an `import()` an output of its own with `build.exposeImport`. Browser builds
	 * with code splitting only; defaults to `false`.
	 *
	 * @remarks
	 * Such a module still loads on demand: it does not count as an entry for `packageChunks` or for the stylesheets an
	 * entry must deliver.
	 */
	exposedImports?: boolean;
}

/**
 * The stylesheets of one build request and the compiler of the module a binding import of one receives.
 *
 * @remarks
 * Only `extensions` is part of the request identity: `compileModule` is the app's one stylesheet compiler, the same
 * for every request of the app.
 */
export interface BuildStylesheets {
	/** The lowercase, dotted stylesheet extensions. */
	readonly extensions: readonly string[];
	/** Whether `file` names a CSS Module, by the same rule as `StylesheetKinds.isCssModule`; defaults to `.module.css`. */
	isCssModule?(file: string): boolean;
	/**
	 * Compiles the stylesheet at `file` into ES module code whose default export is its processed CSS, with the other
	 * files that CSS inlined.
	 *
	 * @remarks
	 * The build joins `dependencies` to the module closure of each entry that imports the stylesheet, so a change to an
	 * `@import` partial rebuilds the server module that embeds it.
	 */
	compileModule(file: string): Promise<{ code: string; dependencies?: readonly string[] }>;
	/**
	 * Receives each stylesheet import that no Page delivers, which then loads as a module without its CSS. Without it,
	 * the error fails the build.
	 *
	 * @remarks
	 * Development requests set it, so `ecopages dev` warns about such an import instead of stopping. Server requests of
	 * a production build set it too, and check again once every Page's stylesheets are known.
	 */
	reportUndeliverable?(error: Error, stylesheetImport: UndeliverableStylesheetImport): void;
}

/** A stylesheet import that no Page was known to deliver when its build ended. */
export interface UndeliverableStylesheetImport {
	/** The module that imports the stylesheet. */
	readonly importer: string;
	/** The stylesheet's file, or `undefined` when the import resolves to none. */
	readonly stylesheet?: string;
	/** Whether a Page delivers it by now. In development, a Page is known only once it is compiled. */
	reachesPage(): boolean;
}

/**
 * The asset files the modules of one build request may import, and how to load one.
 *
 * @remarks
 * Only `extensions` is part of the request identity: `loads` and `load` are the same for every request of the app.
 */
export interface BuildAssets {
	/** The lowercase, dotted extensions the files `load` takes have. */
	readonly extensions: readonly string[];
	/** Whether {@link load} takes `file`: a Processor may take only some files of an extension. */
	loads(file: string): boolean;
	/** Returns the default export of the module that stands for `file`. */
	load(file: string): Promise<JsonValue>;
}

/** Compilation environment, independent of the build queue's scheduling lane. */
export type BuildEnvironment = 'server' | 'browser';

/** Resolved transpile settings for a compilation environment. */
export interface BuildTranspileOptions {
	target: BuildTarget;
	format: BuildFormat;
	sourcemap: BuildSourcemap;
}

/** Low-level build backend contract. */
export interface BuildAdapter {
	build(options: BuildOptions): Promise<BuildResult>;
	resolve(importPath: string, rootDir: string): string;
}

/** Runtime-facing facade for issuing builds. */
export interface BuildExecutor {
	build(options: BuildOptions): Promise<BuildResult>;
}
