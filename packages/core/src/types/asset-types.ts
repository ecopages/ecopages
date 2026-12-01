import type { EcoBuildPlugin } from './build-types.ts';

export type AssetSource = 'content' | 'file' | 'node-module';
export type AssetKind = 'script' | 'stylesheet';
export type AssetPosition = 'head' | 'body';
export type AssetPackageRole = 'page-script' | 'page-style' | 'page-module' | 'keep-separate' | 'dynamic-chunk';

export type GroupedScriptBundle = {
	id: string;
	entryName: string;
};

export interface BaseAsset {
	kind: AssetKind;
	source: AssetSource;
	attributes?: Record<string, string>;
	position?: AssetPosition;
	packageRole?: AssetPackageRole;
	/**
	 * The source files this asset was built or generated from.
	 *
	 * @remarks
	 * On a content script it marks a generated script, which imports these files by absolute path: its dependency
	 * key hashes its text with these files written relative to the app root, and its `name`, so a moved build
	 * still finds it.
	 */
	bundledSourceFilepaths?: string[];
}

export interface ScriptAsset extends BaseAsset {
	kind: 'script';
	inline?: boolean;
	bundle?: boolean;
	/**
	 * Compiles the file on its own as a classic script instead of bundling it: types are stripped
	 * in script mode, and production output is minified without renaming top-level names, so its
	 * globals survive. Implies no bundling.
	 *
	 * @remarks
	 * For HTML Page classic scripts. The script is recompiled when its page renders again, not
	 * hot-replaced.
	 */
	classic?: boolean;
	groupedBundle?: GroupedScriptBundle;
	bundleOptions?: {
		/** Drops unused code. `true` by default; turn it off for a script whose globals other scripts use. */
		treeshaking?: boolean;
		define?: Record<string, string>;
		minify?: boolean;
		external?: string[];
		splitting?: boolean;
		excludeAppBuildPlugins?: string[];
		naming?: string;
		plugins?: EcoBuildPlugin[];
	};
	/**
	 * Whether to exclude this asset from the HTML output.
	 * @default false
	 */
	excludeFromHtml?: boolean;
	/**
	 * Preloads the output with `<link rel="modulepreload">` instead of a `<script>` tag, when it is excluded from the HTML.
	 *
	 * @remarks
	 * For a module another script imports by URL, such as a Page module a bootstrap loads. The fetch then starts
	 * with the document instead of after the importer has run. In production the link also covers the static chunks
	 * the app-wide build recorded for the entry.
	 */
	preload?: boolean;
}

export interface StylesheetAsset extends BaseAsset {
	kind: 'stylesheet';
	inline?: boolean;
}

/**
 * A script written into the document as authored: a classic script, or a data script such as `application/json`.
 *
 * @remarks
 * No processor reads it, and neither a cache nor the production asset ledger records it: it is a function of the
 * declaration that holds it, so `ecopages start` writes it from the declaration it reads. It is never bundled or
 * rewritten, so it cannot import. Build one with `AssetFactory.createInlineScript`.
 */
export interface ContentScriptAsset extends ScriptAsset {
	source: 'content';
	content: string;
	name?: string;
}

export interface ContentStylesheetAsset extends StylesheetAsset {
	source: 'content';
	content: string;
	/**
	 * Path processors receive as the stylesheet's location, for example to resolve relative imports.
	 *
	 * @remarks
	 * Use a `.css` path: processors select stylesheets by extension. It also joins the cache
	 * identity, so identical CSS from two origins is processed separately. Defaults to a shared
	 * virtual `styles/page-bundle.css` in the dist directory.
	 */
	processingOrigin?: string;
}

export interface InlineContentStylesheetAsset extends ContentStylesheetAsset {
	inline: true;
}

export interface FileScriptAsset extends ScriptAsset {
	source: 'file';
	filepath: string;
	name?: string;
}

export interface InlineFileScriptAsset extends FileScriptAsset {
	inline: true;
}

export interface FileStylesheetAsset extends StylesheetAsset {
	source: 'file';
	filepath: string;
	name?: string;
	/**
	 * The package path, such as `some-lib/css/style.css`, of a stylesheet a package import named.
	 *
	 * @remarks
	 * Processors do not transform it, a Page stylesheet bundle never merges it, and each file its relative
	 * `url()` references is emitted under a content hash with the reference rewritten to it. Its dependency key
	 * is this path, not `filepath`, so a reinstalled package, such as a pnpm store path after a version bump,
	 * keeps the key.
	 */
	fromPackage?: string;
}

export interface InlineFileStylesheetAsset extends FileStylesheetAsset {
	inline: true;
}

export interface NodeModuleScriptAsset extends ScriptAsset {
	kind: 'script';
	source: 'node-module';
	importPath: string;
	name?: string;
}

export interface InlineNodeModuleScriptAsset extends NodeModuleScriptAsset {
	inline: true;
}

/** A data script: a content script whose `type` attribute names a data type, such as `application/json`. */
export type JsonScriptAsset = ContentScriptAsset;

export type ProcessedAsset = {
	filepath?: string;
	sourceFilepath?: string;
	srcUrl?: string;
	content?: string;
	kind: AssetKind;
	position?: AssetPosition;
	attributes?: Record<string, string>;
	inline?: boolean;
	excludeFromHtml?: boolean;
	/** See {@link ScriptAsset.preload}. */
	preload?: boolean;
	/** The public URLs of the static chunks the app-wide build recorded for a preloaded entry. */
	preloadImports?: string[];
	packageRole?: AssetPackageRole;
	groupedBundle?: GroupedScriptBundle;
	bundledSourceFilepaths?: string[];
	/**
	 * Whether the asset is a URL the dev server resolves, such as a package's vendor URL, which the asset cache never
	 * keeps.
	 *
	 * @remarks
	 * An install can move the file a package resolves to while no source of the app changes, so a cached URL could
	 * name a file no build holds. The dev server keeps its own resolutions, so resolving again on each render costs
	 * no build.
	 */
	resolvedByDevServer?: boolean;
};

export type AssetDefinition =
	| ContentScriptAsset
	| FileScriptAsset
	| NodeModuleScriptAsset
	| JsonScriptAsset
	| ContentStylesheetAsset
	| FileStylesheetAsset;
