import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import { resolveProjectModulePath } from '../../plugins/tsconfig-import-resolver.ts';

const SCRIPT_FILE = /\.[cm]?[jt]sx?$/;

/** The specifiers `file` imports or re-exports, with those of literal `import()` calls. */
function readSpecifiers(file: string): string[] {
	const source = fileSystem.readFileSync(file);
	const { staticImports, staticExports, dynamicImports } = parseModuleSource(file, source, {
		sourceType: 'module',
	}).module;
	return [
		...staticImports.map(({ moduleRequest }) => moduleRequest.value),
		...staticExports.flatMap(({ entries }) => entries.flatMap(({ moduleRequest }) => moduleRequest?.value ?? [])),
		...dynamicImports.map(({ moduleRequest }) =>
			source.slice(moduleRequest.start, moduleRequest.end).replace(/^['"`]|['"`]$/g, ''),
		),
	];
}

/**
 * Whether the module at `from` is `target`, or reaches it through the imports of the app's own modules.
 *
 * @remarks
 * It follows relative and alias imports in the sources as they are now, so it needs no build of `from`. Files of
 * packages in `node_modules` and files that are gone end a path.
 */
export function importsFile(projectRoot: string, from: string, target: string): boolean {
	const wanted = path.resolve(target);
	const seen = new Set([path.resolve(from)]);
	for (const file of seen) {
		if (file === wanted) return true;
		if (!SCRIPT_FILE.test(file) || file.includes('/node_modules/') || !fileSystem.exists(file)) continue;
		for (const specifier of readSpecifiers(file)) {
			const resolved = resolveProjectModulePath(projectRoot, file, specifier);
			if (resolved) seen.add(path.resolve(resolved));
		}
	}
	return false;
}
