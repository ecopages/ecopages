import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import { resolveProjectModulePath } from '../../plugins/tsconfig-import-resolver.ts';

const SCRIPT_FILE = /\.[cm]?[jt]sx?$/;

/** The specifiers `file` imports or re-exports, with those of literal `import()` calls, or `undefined` if it does not parse. */
function readSpecifiers(file: string): string[] | undefined {
	const source = fileSystem.readFileSync(file);
	const { errors, module } = parseModuleSource(file, source, { sourceType: 'module' });
	if (errors.length > 0) return undefined;
	return [
		...module.staticImports.map(({ moduleRequest }) => moduleRequest.value),
		...module.staticExports.flatMap(({ entries }) => entries.flatMap((entry) => entry.moduleRequest?.value ?? [])),
		...module.dynamicImports.map(({ moduleRequest }) =>
			source.slice(moduleRequest.start, moduleRequest.end).replace(/^['"`]|['"`]$/g, ''),
		),
	];
}

/**
 * Whether the module at `from` is `target`, or can reach it through the imports of the app's own modules.
 *
 * @param options.isTemplate - Whether a file holds a Component, such as an MDX file.
 *
 * @remarks
 * It follows relative and alias imports in the sources as they are now, so it needs no build of `from`. The answer is
 * yes when a source on the way cannot be read as a script: a template of another format, or one that does not parse.
 * Files of packages in `node_modules`, files that are gone and other assets, such as a stylesheet, end a path.
 */
export function importsFile(
	from: string,
	target: string,
	options: { projectRoot: string; isTemplate: (file: string) => boolean },
): boolean {
	const wanted = path.resolve(target);
	const seen = new Set([path.resolve(from)]);
	for (const file of seen) {
		if (file === wanted) return true;
		if (file.includes('/node_modules/') || !fileSystem.exists(file)) continue;
		if (!SCRIPT_FILE.test(file)) {
			if (options.isTemplate(file)) return true;
			continue;
		}
		const specifiers = readSpecifiers(file);
		if (specifiers === undefined) return true;
		for (const specifier of specifiers) {
			const resolved = resolveProjectModulePath(options.projectRoot, file, specifier);
			if (resolved) seen.add(path.resolve(resolved));
		}
	}
	return false;
}
