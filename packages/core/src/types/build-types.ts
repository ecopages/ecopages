/**
 * Arguments passed to a build plugin `onResolve` callback.
 */
export type EcoBuildOnResolveArgs = {
	path: string;
	importer?: string;
	/** Set for a `require()`, for which a package may name another file than for an `import`. */
	isRequire?: boolean;
	attributes?: Readonly<Record<string, string>>;
};

/**
 * Result returned by a build plugin `onResolve` callback.
 *
 * @remarks
 * A virtual module's `path` starts with `\0`, so no other plugin reads it as a file.
 */
export type EcoBuildOnResolveResult = {
	path?: string;
	external?: boolean;
	/** Replaces the import's attributes. An empty object removes them. */
	attributes?: Record<string, string>;
};

/**
 * Arguments passed to a build plugin `onLoad` callback.
 */
export type EcoBuildOnLoadArgs = {
	path: string;
};

/**
 * Language the bundler compiles a loaded module's `contents` as.
 */
export type EcoBuildLoader = 'js' | 'jsx' | 'ts' | 'tsx';

/**
 * Result returned by a build plugin `onLoad` callback.
 */
export type EcoBuildOnLoadResult = {
	contents?: string | Uint8Array;
	loader?: EcoBuildLoader;
	/** Source map for the loaded contents, when the loader rewrites source. */
	map?: unknown;
};

/**
 * A module id the bundler resolved a specifier to.
 */
export type EcoBuildResolvedId = {
	id: string;
	/** Whether the build leaves the module out of its output. */
	external: boolean;
};

/**
 * Module ids a build plugin handler runs for.
 *
 * @remarks
 * The bundler tests both patterns itself, so an id they rule out never reaches the callback. Ids use `/`
 * separators on every platform, so `exclude: /\/node_modules\//` skips installed packages everywhere.
 */
export type EcoBuildFilter = {
	filter: RegExp;
	exclude?: RegExp;
};

/**
 * Modules a `transform` callback runs for.
 *
 * @remarks
 * The bundler tests `code` itself, as it tests the id, so a module whose source lacks it never reaches the callback.
 * A callback that returns early unless the source holds some text should name that text here.
 */
export type EcoBuildTransformFilter = EcoBuildFilter & {
	/** Text, or a pattern, the module's source must contain. */
	code?: string | RegExp;
};

/**
 * Result returned by a build plugin `transform` callback.
 */
export type EcoBuildOnTransformResult = {
	code: string;
	map?: unknown;
};

/**
 * Plugin builder contract consumed by build adapters.
 *
 * @remarks
 * Register every handler before `setup` returns or its promise resolves. A later
 * call throws, because the bundler reads hook filters before the build starts.
 */
export interface EcoBuildPluginBuilder {
	/** Entry names and source paths passed to this build request. */
	entrypoints?: Readonly<Record<string, string>>;
	onResolve(
		options: EcoBuildFilter,
		callback: (
			args: EcoBuildOnResolveArgs,
		) => EcoBuildOnResolveResult | undefined | Promise<EcoBuildOnResolveResult | undefined>,
	): void;
	onLoad(
		options: EcoBuildFilter,
		callback: (
			args: EcoBuildOnLoadArgs,
		) => EcoBuildOnLoadResult | undefined | Promise<EcoBuildOnLoadResult | undefined>,
	): void;
	/** Serves `specifier` as a virtual module whose source `callback` returns. */
	module(specifier: string, callback: () => EcoBuildOnLoadResult | Promise<EcoBuildOnLoadResult>): void;
	/**
	 * Registers a source rewrite that runs after `load`.
	 *
	 * @remarks
	 * Prefer this over `onLoad` when the plugin only rewrites module source, so
	 * it still runs on first-wins load results and can return a source map.
	 */
	transform(
		options: EcoBuildTransformFilter,
		callback: (
			code: string,
			id: string,
		) => EcoBuildOnTransformResult | string | undefined | Promise<EcoBuildOnTransformResult | string | undefined>,
	): void;
	/**
	 * Registers a check that runs once every module of the build is transformed.
	 *
	 * @remarks
	 * It does not run when the build already failed. A thrown error fails the build.
	 */
	onEnd(callback: () => void | Promise<void>): void;
	/**
	 * Declares a file the running `onResolve`, `onLoad` or `transform` callback read, so an edit to it rebuilds that module.
	 *
	 * @remarks
	 * The file joins the dependencies of every entry whose graph holds the module, which is what caches
	 * and the development watcher invalidate on. A call outside those callbacks throws.
	 */
	addWatchFile(filePath: string): void;
	/**
	 * Resolves `specifier` from `importer` the way the build does, through the other plugins and the bundler.
	 *
	 * @remarks
	 * Returns `undefined` when nothing resolves it. An `onResolve` callback may call it too, and is not asked again for
	 * the same import. A call outside these callbacks throws.
	 */
	resolve(specifier: string, importer: string): Promise<EcoBuildResolvedId | undefined>;
	/**
	 * Gives the module that the running callback's module loads with `import(specifier)` a browser file of its own, which
	 * keeps the names of its exports, so a server render can name that file with `resolveBrowserImport`.
	 *
	 * @remarks
	 * For a framework that hydrates such a module and so has to load it before the code that imports it asks. Without
	 * this, the bundler may put the module in a shared chunk under other export names. Only the app-wide browser build
	 * does it; every other build has a URL for each module or none at all, and there the call does nothing. A call
	 * outside these callbacks throws.
	 */
	exposeImport(specifier: string): Promise<void>;
}

/**
 * Runtime-agnostic build plugin contract consumed by Ecopages processors/loaders.
 */
export type EcoBuildPlugin = {
	name: string;
	/** Omitted environments apply to both server and browser builds. */
	environments?: Array<'server' | 'browser'>;
	/**
	 * Runs the plugin's hooks before those of every other app plugin, the resolver of tsconfig paths included.
	 *
	 * @remarks
	 * For a plugin that decides which variant of a module an import gets, whatever resolves it: the first answer to a
	 * resolve wins, and such a plugin asks the others with `build.resolve()`.
	 */
	runsFirst?: boolean;
	setup: (build: EcoBuildPluginBuilder) => void | Promise<void>;
	/**
	 * Distinguishes two plugins of one name that a factory built from different options.
	 *
	 * @remarks
	 * A build request is identified by its plugins' names in order, so builds that differ only in the options
	 * a factory captured would otherwise share an identity, and with it a deduplicated build or a reused
	 * artifact. A factory that captures an option which changes its output sets this to a string of that option.
	 */
	cacheKey?: string;
};
