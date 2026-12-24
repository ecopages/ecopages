import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import {
	resolvePackageStylesheetPath,
	resolveProjectImportPath,
} from '../../../../plugins/tsconfig-import-resolver.ts';
import { isExternalReference, scanCss, splitReference } from './css-scanner.ts';

/**
 * The file an `@import` of `importer` names: a sibling, a `tsconfig` alias or a stylesheet a package exports, or
 * `undefined` when it names no `.css` file or one that is installed.
 */
function resolveImport(rootDir: string, importer: string, specifier: string): string | undefined {
	const { decoded } = splitReference(specifier);
	const sibling = path.resolve(path.dirname(importer), decoded);
	const file = fileSystem.exists(sibling) ? sibling : resolveBareImport(rootDir, importer, decoded);
	if (!file || path.extname(file).toLowerCase() !== '.css' || !fileSystem.exists(file)) return undefined;
	if (!file.split('/').includes('node_modules')) return file;
	const linked = fileSystem.realpath(file);
	return linked.split('/').includes('node_modules') ? undefined : linked;
}

function resolveBareImport(rootDir: string, importer: string, specifier: string): string | undefined {
	if (specifier.startsWith('.')) return undefined;
	try {
		return (
			resolveProjectImportPath(rootDir, importer, specifier) ?? resolvePackageStylesheetPath(importer, specifier)
		);
	} catch {
		return undefined;
	}
}

/**
 * Lists the stylesheets the `@import`s of `css`, the source of `stylesheet`, reach, directly or through another one.
 *
 * @remarks
 * Read from the sources, so it holds for any Processor. An `@import` that resolves to nothing is left out, since the
 * Processor reports it, and so is an installed package's stylesheet, which no edit changes. A linked package's is
 * named by its real path, the one the Project Watcher reports. Only `.css` files are read: another syntax can hold
 * comments the scanner does not know, and its Processor reports what it reads.
 */
export function listImportedStylesheets(rootDir: string, css: string, stylesheet: string): string[] {
	const reached = new Set<string>();
	const visit = (source: string, importer: string): void => {
		if (path.extname(importer).toLowerCase() !== '.css' || !/@import/i.test(source)) return;
		scanCss(source, {
			import: ({ statement, specifier }) => {
				const file = isExternalReference(specifier) ? undefined : resolveImport(rootDir, importer, specifier);
				if (file && file !== stylesheet && !reached.has(file)) {
					reached.add(file);
					visit(fileSystem.readFileSync(file), file);
				}
				return statement;
			},
		});
	};
	visit(css, stylesheet);
	return [...reached];
}
