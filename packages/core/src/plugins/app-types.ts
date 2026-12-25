/** What core gives {@link AppTypes} providers, so none of them needs to know where the types entry is. */
export interface AppTypesContext {
	/**
	 * The specifier that names an app file in {@link AppTypes.declarations}.
	 *
	 * @remarks
	 * Use it in an import type, `import('<specifier>').Name`. TypeScript ignores a relative `import` statement inside
	 * `declare module`, and the type it names becomes `any`. Write it with `JSON.stringify`, since a path may hold a
	 * quote.
	 *
	 * @param file - An absolute path, or one relative to the app's `rootDir`.
	 */
	specifierOf(file: string): string;
}

/**
 * The types an Integration or a Processor gives the app that configures it.
 *
 * @remarks
 * Core writes them all into one file, `<rootDir>/.eco/types.d.ts`, which the app's `tsconfig.json` includes.
 */
export interface AppTypes {
	/**
	 * Modules of ambient declarations, such as `@ecopages/image-processor/types`.
	 *
	 * @remarks
	 * They resolve from the app, so name a module of a package the app installs itself.
	 */
	references?: readonly string[];
	/**
	 * What a file of each extension exports, as the body of its `declare module`: `{ '.mdx': 'export default …;' }`.
	 *
	 * @remarks
	 * List the extensions the Integration or Processor owns. When two match one file, as `.mdx` and `.docs.mdx` do, the
	 * longest types it, the rule by which core picks the Integration that owns a file.
	 */
	fileTypes?: Readonly<Record<string, string>>;
	/**
	 * Ambient declarations generated from the app's own files, such as `declare module 'ecopages:content/posts' { … }`.
	 *
	 * @remarks
	 * The text goes into a file without imports or exports. A top-level one would turn every `declare module` of the
	 * app into an augmentation.
	 */
	declarations?: string;
}
