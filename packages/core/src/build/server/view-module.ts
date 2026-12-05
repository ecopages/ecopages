import { exportsEcoPageAsDefault } from '../../plugins/eco-component-meta-plugin.ts';

const SCRIPT_MODULE_EXTENSION = /\.[cm]?[jt]sx?$/;

/** Whether `filePath` is a JavaScript or TypeScript module, which declares its view with `eco.page`. */
export function isScriptModule(filePath: string): boolean {
	return SCRIPT_MODULE_EXTENSION.test(filePath);
}

/**
 * True when an Integration-owned file imported from the server entry is a view, so its import becomes a view
 * reference.
 *
 * @remarks
 * Only `eco.page` makes a view: a script module is one when its default export is a literal `eco.page(...)` call in
 * that file ({@link exportsEcoPageAsDefault}), wherever the file lives. Any other module, such as a default-exported
 * plain component, a file of components or a barrel that re-exports a default, loads as itself. A script module that
 * does not parse is not a view, so the runtime or bundler loading it reports the syntax error. Files that are not
 * script modules (`.html`, `.mdx`) are views: each is one Page, declared by the file itself.
 */
export function isViewModule(filePath: string, source: string): boolean {
	if (!isScriptModule(filePath)) {
		return true;
	}

	return exportsEcoPageAsDefault(source, filePath);
}
