/** Which stylesheets a production build writes in a `<style>` element instead of linking (`build.inlineStylesheets`). */
export type InlineStylesheetsMode = 'auto' | 'always' | 'never';

export type AssetSource = 'content' | 'file' | 'node-module';
export type AssetKind = 'script' | 'stylesheet';
export type AssetPosition = 'head' | 'body';
export type AssetPackageRole = 'page-script' | 'page-style' | 'page-module' | 'keep-separate' | 'dynamic-chunk';

export type GroupedScriptBundle = {
	id: string;
	entryName: string;
};

/**
 * Names the build plugins a script is bundled with, by the Integration that owns them.
 *
 * @remarks
 * The dependency key hashes the profile, so a sealed start keys a script without constructing any plugin. The build
 * asks the Integration named `integration` for the plugins of the profile (`IntegrationPlugin.bundleProfiles`). `input`
 * must be JSON and hold no absolute path, or the key of a moved build misses the ledger.
 */
export type BundleProfile = {
	integration: string;
	id: string;
	input?: unknown;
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
		profile?: BundleProfile;
	};
	/**
	 * Whether to exclude this asset from the HTML output.
	 * @default false
	 */
	excludeFromHtml?: boolean;
	/** Emit this script or its preload only if the rendered document has an element with this attribute. */
	requiredElementAttribute?: string;
	/**
	 * Whether the value of {@link requiredElementAttribute} must be the public URL of this script, for a module that
	 * elements name by its URL, such as the module of an Island Host.
	 *
	 * @internal
	 */
	requiredElementNamesUrl?: boolean;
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
	/**
	 * The source key of `processingOrigin`, which the cache identity takes in its place.
	 *
	 * @remarks
	 * Keying a path reads the disk for its real path, so a caller that emits the same origin on every render records
	 * the key once, as an HTML Page does when it loads.
	 */
	processingOriginKey?: string;
}

export interface InlineContentStylesheetAsset extends ContentStylesheetAsset {
	inline: true;
}

/**
 * Where the source of a file asset is: its path, its source key, or both.
 *
 * @remarks
 * The source key is the identity: the dependency key, the asset ledger and every lookup use it, and a file named
 * by its path alone is keyed from that path. A declaration resolved from a Component's identity carries only the
 * key, so `ecopages start`, which reads no source and may not hold the package a key names, never needs the file.
 * Asset processing resolves the key to its file before a Processor reads it.
 */
export type FileAssetSource = { filepath: string; sourceKey?: string } | { filepath?: undefined; sourceKey: string };

export type FileScriptAsset = ScriptAsset & {
	source: 'file';
	name?: string;
	/**
	 * What the file is to development HMR: `page` for a module an Integration renders, such as a Page or an island,
	 * whose edits that Integration's strategy applies. A Browser Script, the default, is `script`.
	 *
	 * @remarks
	 * An Integration that registers the file with the HMR manager itself declares the role it registers, so the file has
	 * one role whether or not its processed asset is cached.
	 */
	hmrRole?: 'page' | 'script';
} & FileAssetSource;

export type InlineFileScriptAsset = FileScriptAsset & { inline: true };

export type FileStylesheetAsset = StylesheetAsset & {
	source: 'file';
	name?: string;
	/**
	 * The package path, such as `some-lib@1.2.0/css/style.css`, of a stylesheet a package import named.
	 *
	 * @remarks
	 * Processors do not transform it, a Page stylesheet bundle never merges it, and each file its relative
	 * `url()` references is emitted under a content hash with the reference rewritten to it. It is keyed by its
	 * source key like any file, so two versions of a package are two stylesheets.
	 */
	fromPackage?: string;
} & FileAssetSource;

export type InlineFileStylesheetAsset = FileStylesheetAsset & { inline: true };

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

/** `Omit` applied to each member of a union, so a {@link FileAssetSource} keeps its alternatives. */
export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** A file asset as a Processor receives it: asset processing has resolved its file and its source key. */
export type ResolvedFileAsset<T extends FileScriptAsset | FileStylesheetAsset> = DistributiveOmit<
	T,
	'filepath' | 'sourceKey'
> & { filepath: string; sourceKey: string };

export type ResolvedFileScriptAsset = ResolvedFileAsset<FileScriptAsset>;

export type ResolvedFileStylesheetAsset = ResolvedFileAsset<FileStylesheetAsset>;

/** An {@link AssetDefinition} whose file, if it has one, asset processing has resolved. */
export type ResolvedAssetDefinition =
	| Exclude<AssetDefinition, FileScriptAsset | FileStylesheetAsset>
	| ResolvedFileScriptAsset
	| ResolvedFileStylesheetAsset;

export type ProcessedAsset = {
	filepath?: string;
	/** The source key of the file the asset was built from. */
	sourceKey?: string;
	srcUrl?: string;
	content?: string;
	kind: AssetKind;
	position?: AssetPosition;
	attributes?: Record<string, string>;
	inline?: boolean;
	excludeFromHtml?: boolean;
	/** See {@link ScriptAsset.requiredElementAttribute}. */
	requiredElementAttribute?: string;
	/** See {@link ScriptAsset.requiredElementNamesUrl}. */
	requiredElementNamesUrl?: boolean;
	/** See {@link ScriptAsset.preload}. */
	preload?: boolean;
	/** The public URLs of the static chunks the app-wide build recorded for a preloaded entry. */
	preloadImports?: string[];
	packageRole?: AssetPackageRole;
	groupedBundle?: GroupedScriptBundle;
	/** The source keys of the files bundled into the asset, which an edit to any of them invalidates. */
	bundledSourceKeys?: string[];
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
