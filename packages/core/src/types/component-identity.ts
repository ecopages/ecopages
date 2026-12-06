/** Stable attribution for a Component created by an Integration-owned module. */
export type ComponentIdentity = {
	id: string;
	/**
	 * Source key of the declaring module (`src/components/x.tsx`, or `package:<name>@<version>/<path>` outside the
	 * app root), as the component meta transform writes it.
	 *
	 * @remarks
	 * Consumers resolve it through the app runtime's `SourceKeys`, so an emitted module names no path of the machine
	 * that built it. An identity created at runtime without a key may hold an absolute path, which is keyed from
	 * disk.
	 */
	file: string;
	integration: string;
	/**
	 * Set on the identity of the `eco.page(...)` call its module default-exports, directly or through a top-level
	 * `const`.
	 *
	 * @remarks
	 * A script route file or a View Reference must default-export a Page its file declares this way, so a Page that a
	 * wrapper function returns, a Component, or a Page that only shares the file is not the file's Page. Only
	 * `eco.page` makes a view (`isViewModule`), and this carries the same reading of the source to the checks that
	 * run on the built module.
	 */
	defaultPage?: boolean;
};
