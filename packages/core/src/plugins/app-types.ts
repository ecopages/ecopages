/** What core gives {@link AppTypes} providers, so none of them needs to know where the types entry is. */
export interface AppTypesContext {
	/**
	 * The specifier that names an app file in {@link AppTypes.declarations}.
	 *
	 * @remarks
	 * Use it in an import type, `import('<specifier>').Name`. TypeScript ignores a relative `import` statement inside
	 * `declare module`, and the type it names becomes `any`.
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
	 * Modules of ambient declarations, such as `@ecopages/react/declarations`.
	 *
	 * @remarks
	 * They resolve from the app, so name a module of a package the app installs itself.
	 */
	references?: readonly string[];
	/**
	 * Ambient declarations generated from the app's own files, such as `declare module 'ecopages:images' { … }`.
	 *
	 * @remarks
	 * The text goes into a file without imports or exports. A top-level one would turn every `declare module` of the
	 * app into an augmentation.
	 */
	declarations?: string;
}
