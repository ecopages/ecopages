import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import { inlineScriptError } from './declared-asset-collection.ts';

/**
 * Fails an authored inline script that is not a valid classic script, or that imports.
 *
 * @remarks
 * The script is written as authored and never bundled, so an import cannot resolve, and a module could not run
 * before first paint. Oxc reports `import.meta` and a top-level `await` as syntax errors of a classic script, and
 * reports the other module syntax and a dynamic `import()` in its module record. It is build code: the build runtime
 * supplies it as `BuildRuntime.checkInlineScript`.
 */
export function assertClassicInlineScript(componentFile: string, content: string): void {
	const { errors, module } = parseModuleSource(`${componentFile}.inline-script.js`, content, {
		lang: 'js',
		sourceType: 'script',
	});
	const [syntaxError] = errors;
	if (syntaxError) throw inlineScriptError(componentFile, `is not a valid classic script (${syntaxError.message})`);
	if (module.hasModuleSyntax) throw inlineScriptError(componentFile, 'uses `import` or `export`');
	if (module.dynamicImports.length > 0) throw inlineScriptError(componentFile, 'calls `import()`');
}
