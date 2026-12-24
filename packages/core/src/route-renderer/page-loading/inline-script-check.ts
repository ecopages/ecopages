import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import { inlineScriptError } from './declared-asset-collection.ts';

/**
 * Fails an authored inline script that is not a valid classic script, or that imports.
 *
 * @remarks
 * The script is written as authored and never bundled, so an import cannot resolve, and a module could not run
 * before first paint. Oxc reports `import` and `export` statements as syntax errors of a classic script and lists them
 * in its module record, so they are looked up there first, for a message that names them. It reports `import.meta` and
 * a top-level `await` as syntax errors, and a dynamic `import()` only in the module record. It is build code: the build
 * runtime supplies it as `BuildRuntime.checkInlineScript`.
 */
export function assertClassicInlineScript(componentFile: string, content: string): void {
	const { errors, module } = parseModuleSource(`${componentFile}.inline-script.js`, content, {
		lang: 'js',
		sourceType: 'script',
	});
	if (module.staticImports.length > 0 || module.staticExports.length > 0) {
		throw inlineScriptError(componentFile, 'uses `import` or `export`');
	}
	const [syntaxError] = errors;
	if (syntaxError) throw inlineScriptError(componentFile, `is not a valid classic script (${syntaxError.message})`);
	if (module.dynamicImports.length > 0) throw inlineScriptError(componentFile, 'calls `import()`');
}
