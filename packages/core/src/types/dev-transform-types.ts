import type { EcoBuildPlugin } from './build-types.ts';

/** The version that the URL of one imported project module, in one variant, was written with, if it had one. */
export type ModuleVersionUse = { path: string; variant?: string; version: string | undefined };

/**
 * The state of the vendor graph a URL or a document is taken at: the version a document names and the reset
 * generation of the builds.
 */
export type VendorSnapshot = { readonly version: string; readonly reset: number };

export type DevTransformBundleResult = {
	code: string;
	/** Files whose edit invalidates the module: its imports and the files its plugins inlined. */
	dependencies?: string[];
	/** The version each project module the code imports was given in its URL. */
	moduleVersions?: readonly ModuleVersionUse[];
};

/**
 * The dev server's access policy, as a dev-transform plugin reads files through it.
 *
 * @remarks
 * `authorize` answers a reader of the file when the dev server may read it, and `undefined` when it may not or the
 * file does not exist; the reader answers `undefined` for a file deleted since.
 */
export type DevTransformFileAccess = {
	authorize(filePath: string): { readonly realPath: string; read(): string | undefined } | undefined;
};

/** Bare specifiers a contributor's generated browser modules import, and where they resolve from. */
export type DevTransformVendorEntries = {
	/**
	 * A directory inside the contributing package, such as the folder of the contributor's own module.
	 *
	 * @remarks
	 * The specifiers resolve from it, as an import in the package would, so a dependency only that package declares
	 * resolves under a strict install.
	 */
	resolveFrom: string;
	specifiers: readonly string[];
};

/**
 * What an Integration contributes to the dev transform server, one optional member per capability.
 *
 * @remarks
 * A contributor declares only the capabilities it has: it can compile modules (`ownsModule` and
 * `getModulePlugins`), declare packages its generated modules import (`getVendorEntries`), or add plugins to the
 * vendor prebundles (`getVendorBundlePlugins`). One registration point carries all four, so an Integration that
 * only declares vendor entries, such as MDX, leaves the module members out instead of stubbing them. A contributor
 * that owns no module contributes no module plugins; `getModulePlugins` is read only for a module `ownsModule` claimed.
 */
export type DevTransformBundleContributor = {
	/**
	 * Returns whether this contributor owns the source module path.
	 *
	 * @remarks
	 * `variant` is the `eco-variant` query of the requested URL: one file can be served in more than one compiled
	 * form, each requested under its own variant, when a contributor needs a form of a shared module that the
	 * others do not get.
	 */
	ownsModule?(sourcePath: string, variant?: string): boolean;
	/**
	 * Integration-owned plugins for one dev-transform module (boundary, MDX, etc.).
	 *
	 * @param access - The dev server's access policy. A plugin that reads a file other than the module it is given,
	 * such as one it inlines, reads it through `access.authorize`, so it never opens a file the server may not read.
	 */
	getModulePlugins?(
		sourcePath: string,
		variant: string | undefined,
		access: DevTransformFileAccess,
	): Promise<readonly EcoBuildPlugin[]>;
	/**
	 * Bare specifiers the contributor's generated browser modules import, such as a hydration bootstrap's
	 * framework packages.
	 *
	 * @remarks
	 * They join the vendor graph before its first build, so the build that serves the first page already holds
	 * them and later builds do not move a module the page loaded into a new chunk.
	 */
	getVendorEntries?(): DevTransformVendorEntries;
	/**
	 * Plugins applied to lazy vendor prebundles, such as the client-graph boundary.
	 *
	 * @param access - The dev server's access policy, the one {@link getModulePlugins} receives. A plugin that reads a
	 * file other than the module it is given reads it through `access.authorize`, so a vendor bundle never serves a file
	 * a module could not.
	 */
	getVendorBundlePlugins?(access: DevTransformFileAccess): Promise<readonly EcoBuildPlugin[]>;
};
