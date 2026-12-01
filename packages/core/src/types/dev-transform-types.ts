import type { EcoBuildPlugin } from './build-types.ts';

export type DevTransformBundleResult = {
	code: string;
	/** Files whose edit invalidates the module: its imports and the files its plugins inlined. */
	dependencies?: string[];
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
 * `getModulePlugins`), say which Pages the browser loads as modules (`isBrowserPage`), declare packages its
 * generated modules import (`getVendorEntries`), or add plugins to the vendor prebundles (`getVendorBundlePlugins`).
 * One registration point carries all of them, so an Integration that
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
	/** Integration-owned plugins for one dev-transform module (boundary, MDX, etc.). */
	getModulePlugins?(sourcePath: string, variant?: string): Promise<readonly EcoBuildPlugin[]>;
	/**
	 * Returns whether the browser loads the Page at `pagePath` as a module, as a hydrated Page does.
	 *
	 * @remarks
	 * The dev browser graph scan starts from the Pages a contributor claims and from every Browser Script. A Page no
	 * contributor claims renders on the server only, so its imports, server-only ones included, are not browser
	 * imports.
	 */
	isBrowserPage?(pagePath: string): boolean;
	/**
	 * Bare specifiers the contributor's generated browser modules import, such as a hydration bootstrap's
	 * framework packages.
	 *
	 * @remarks
	 * They join the vendor graph before its first build, so the build that serves the first page already holds
	 * them and later builds do not move a module the page loaded into a new chunk.
	 */
	getVendorEntries?(): DevTransformVendorEntries;
	/** Plugins applied to lazy vendor prebundles, such as the client-graph boundary. */
	getVendorBundlePlugins?(): Promise<readonly EcoBuildPlugin[]>;
};
