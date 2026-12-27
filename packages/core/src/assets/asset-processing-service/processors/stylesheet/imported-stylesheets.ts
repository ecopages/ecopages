import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import {
	resolvePackageStylesheetPath,
	resolveProjectImportPath,
} from '../../../../plugins/tsconfig-import-resolver.ts';
import { isImportableStylesheet } from '../../../../plugins/stylesheet-kinds.ts';
import { isExternalReference, listCssReferences, splitReference } from './css-scanner.ts';

/**
 * The file an `@import` or `@reference` of `importer` names: a sibling, a `tsconfig` alias or a stylesheet a package
 * exports, or `undefined` when it names no stylesheet or one that is installed.
 */
function resolveImport(rootDir: string, importer: string, specifier: string): string | undefined {
	const { decoded } = splitReference(specifier);
	const sibling = path.resolve(path.dirname(importer), decoded);
	const file = fileSystem.exists(sibling) ? sibling : resolveBareImport(rootDir, importer, decoded);
	if (!file || !fileSystem.exists(file) || !isImportableStylesheet(fileSystem.realpath(file))) return undefined;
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

/** Tailwind's `@reference`, which reads a stylesheet without inlining it. One in a comment is found too. */
const TAILWIND_REFERENCE = /@reference\s+(["'])(?<specifier>[^"'\n]+)\1/giu;

/**
 * Lists the stylesheets the `@import`s and `@reference`s of `css`, the source of `stylesheet`, reach, directly or
 * through another one.
 *
 * @remarks
 * Read from the sources, so it holds for any Processor. A name that resolves to nothing is left out, since the
 * Processor reports it, and so is an installed package's stylesheet, which no edit changes. A linked package's is
 * named by its real path, the one the Project Watcher reports. Only the files an `@import` may inline are read
 * (`isImportableStylesheet`): another syntax can hold comments the scanner does not know, and its Processor reports
 * what it reads.
 *
 * @param statements - `'imports'` leaves the `@reference`s out, for the stylesheets whose rules end up in the output.
 */
export function listImportedStylesheets(
	rootDir: string,
	css: string,
	stylesheet: string,
	statements: 'all' | 'imports' = 'all',
): string[] {
	const reached = new Set<string>();
	const follow = (specifier: string, importer: string): void => {
		const file = isExternalReference(specifier) ? undefined : resolveImport(rootDir, importer, specifier);
		if (!file || file === stylesheet || reached.has(file)) return;
		reached.add(file);
		visit(fileSystem.readFileSync(file), file);
	};
	const visit = (source: string, importer: string): void => {
		if (!isImportableStylesheet(importer)) return;
		if (/@import/iu.test(source)) {
			for (const { specifier } of listCssReferences(source).imports) follow(specifier, importer);
		}
		if (statements === 'imports') return;
		for (const { groups } of source.matchAll(TAILWIND_REFERENCE)) follow(groups!.specifier!, importer);
	};
	visit(css, stylesheet);
	return [...reached];
}
