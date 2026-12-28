import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import {
	findDefaultPageCall,
	hasDeclaredIslandExport,
	isScriptModule,
	mayCallEcoFactory,
	type AstNode,
} from '../../plugins/eco-factory-calls.ts';

/**
 * Whether the default export of `contents` is a literal `eco.page(...)` call, directly or through a top-level
 * `const`: what makes a module a view.
 *
 * @remarks
 * The same literal call the identity transform finds, so a module is a view exactly when the build attributes a Page
 * to it. A default it re-exports from another module is not one, as a route file must hold its Page's call, and
 * neither is a module that does not parse.
 */
export function exportsEcoPageAsDefault(contents: string, filePath: string): boolean {
	if (!mayCallEcoFactory(contents)) return false;
	let program: AstNode;
	try {
		const parsed = parseModuleSource(filePath, contents, { sourceType: 'module' });
		if (parsed.errors.length > 0) return false;
		program = parsed.program as unknown as AstNode;
	} catch {
		return false;
	}
	return findDefaultPageCall(program) !== undefined;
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

/**
 * True when a script module locally exports at least one declared `eco.component({ island })` call, so `ecopages build`
 * includes its browser module and CSS when `app.ts` or an Endpoint reaches it.
 */
export function declaresIslandComponent(filePath: string, source: string): boolean {
	if (!isScriptModule(filePath) || !mayCallEcoFactory(source)) return false;
	let program: AstNode;
	try {
		const parsed = parseModuleSource(filePath, source, { sourceType: 'module' });
		if (parsed.errors.length > 0) return false;
		program = parsed.program as unknown as AstNode;
	} catch {
		return false;
	}
	return hasDeclaredIslandExport(program);
}
