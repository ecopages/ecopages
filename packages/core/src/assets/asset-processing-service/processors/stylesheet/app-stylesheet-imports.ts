import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import { appLogger } from '../../../../global/app-logger.ts';
import { isExternalReference, scanCss, splitReference, wrapInConditions, type CssImport } from './css-scanner.ts';
import { ImportOrder } from './import-order.ts';
import { formatRefusedImport, isImportableStylesheet } from '../../../../plugins/stylesheet-kinds.ts';
import { warnStylesheetOnce } from './stylesheet-warnings.ts';

/** The real path of `file`, or `file` itself when it does not exist (yet). */
export function realPath(file: string): string {
	return fileSystem.exists(file) ? fileSystem.realpath(file) : file;
}

/** The real directory of `file`. */
export function realDirectory(file: string): string {
	return realPath(path.dirname(file));
}

/** Rewrites a relative reference written in a file of `sourceDir` to name the same file from `entryDir`. */
function rebaseReference(reference: string, sourceDir: string, entryDir: string): string {
	const { filePart, suffix } = splitReference(reference);
	return `${path.relative(entryDir, path.resolve(sourceDir, filePart))}${suffix}`;
}

/**
 * Rebases the relative `url()` and `image-set()` string references of CSS inlined from `sourceFile` onto
 * `entryFile`, so they name the same files from the importing stylesheet.
 *
 * @remarks
 * Uses the core CSS scanner, so strings, comments and escapes are honoured. Both ends are real directories.
 * A target on another Windows drive has no relative form and is written as its absolute path, which
 * `emitStylesheetReferences` reads as a file.
 */
export function rebaseStylesheetReferences(css: string, sourceFile: string, entryFile: string): string {
	const entryDir = realDirectory(entryFile);
	const sourceDir = realDirectory(sourceFile);
	return scanCss(css, { reference: (reference) => rebaseReference(reference, sourceDir, entryDir) });
}

/**
 * Writes an `@import` of `sourceFile` that is not inlined as `entryFile` has to, to name the same file once its CSS is
 * there.
 *
 * @remarks
 * A specifier that is no path from `sourceFile`, such as a package name, stays as written. Both ends are the paths as
 * written, symlinks included, since an `@import` resolves from them.
 */
export function rebaseImport(
	{ statement, specifier, conditions }: CssImport,
	sourceFile: string,
	entryFile: string,
): string {
	const sourceDir = path.dirname(sourceFile);
	const entryDir = path.dirname(entryFile);
	if (sourceDir === entryDir || isExternalReference(specifier)) return statement;
	const { decoded } = splitReference(specifier);
	if (!decoded.startsWith('.') && !fileSystem.exists(path.resolve(sourceDir, decoded))) return statement;
	const rebased = rebaseReference(specifier, sourceDir, entryDir);
	const reference = rebased.startsWith('.') || path.isAbsolute(rebased) ? rebased : `./${rebased}`;
	return `@import ${JSON.stringify(reference)}${conditions && ` ${conditions}`};`;
}

/** The state of inlining the `@import`s of one app stylesheet. */
type InlineContext = {
	stylesheet: string;
	/** The stylesheet's CSS before inlining, which a warning is shown once for. */
	source: string;
	entryDir: string;
	/** The real paths of the stylesheet and of the partials being inlined, so an `@import` cycle is cut. */
	ancestors: string[];
	/** The inlined partials, ordered so a partial imported twice keeps its last instance. */
	order: ImportOrder;
	charset?: string;
	/** The partials inlined, and the stylesheets an `@import` named that do not exist yet. */
	dependencies: Set<string>;
};

function warn(context: InlineContext, message: string): void {
	warnStylesheetOnce(context.stylesheet, context.source, `${context.stylesheet}: ${message}`, (text) =>
		appLogger.warn(text),
	);
}

/** Inlines the partial an `@import` of `importer` names, or returns the `@import` for the stylesheet to keep. */
function inlineImport(statement: CssImport, importer: string, context: InlineContext): string {
	if (isExternalReference(statement.specifier)) {
		return context.order.hoist(statement.statement);
	}
	const kept = rebaseImport(statement, importer, context.stylesheet);
	const { decoded } = splitReference(statement.specifier);
	const partial = path.resolve(path.dirname(importer), decoded);
	if (!fileSystem.exists(partial)) {
		if (!decoded.startsWith('.')) return kept;
		if (isImportableStylesheet(partial)) context.dependencies.add(partial);
		warn(
			context,
			`@import ${JSON.stringify(statement.specifier)} in ${importer} names ${partial}, which does not exist, so it is left as written.`,
		);
		return kept;
	}
	const real = fileSystem.realpath(partial);
	if (!isImportableStylesheet(real)) {
		warn(context, formatRefusedImport(statement.specifier, importer, real));
		return kept;
	}
	if (context.ancestors.includes(real)) return '';
	if (statement.conditions && wrapInConditions('', statement.conditions) === undefined) {
		warn(context, `cannot read the conditions of ${statement.statement} in ${importer}, so it is left as written.`);
		return kept;
	}
	context.dependencies.add(partial);
	context.ancestors.push(real);
	const inlined = inlineFile(fileSystem.readFileSync(real), partial, context, false);
	context.ancestors.pop();
	return context.order.add(real, inlined, statement.conditions);
}

/** Scans one file: inlines its `@import`s, hoists its `@charset`, and rebases a partial's references onto the entry. */
function inlineFile(css: string, file: string, context: InlineContext, isEntry: boolean): string {
	const dir = realDirectory(file);
	return scanCss(css, {
		reference: isEntry ? undefined : (reference) => rebaseReference(reference, dir, context.entryDir),
		import: (statement) => inlineImport(statement, file, context),
		charset: (statement) => {
			context.charset ??= statement;
			return '';
		},
	});
}

/** An app stylesheet after its relative `@import`s are inlined, and the partials that took part. */
export type InlinedStylesheet = {
	css: string;
	/** Absolute paths, without duplicates or the stylesheet itself. */
	dependencies: string[];
};

/**
 * Inlines the relative `@import`s of an app stylesheet, as a package stylesheet's are, so plain CSS with no Processor
 * works once it is written to another folder.
 *
 * @remarks
 * Runs on the output of the Processor, which has usually inlined them already (`postcss-import`, Lightning CSS), and
 * then finds nothing to do. A partial's references are rebased onto the stylesheet, so
 * `emitStylesheetReferences` finds the files they name. Its `layer`, `supports()` and media conditions wrap its
 * CSS, a partial imported more than once keeps only its last instance, as the cascade and Lightning CSS order it, and remote and root-relative `@import`s and the first `@charset` move to the top. Only a stylesheet
 * (`isImportableStylesheet`) is inlined. An `@import` that names no file is left as written with a warning; a bare specifier that
 * names no sibling, such as a package, is left for the Processor. The returned dependencies include a missing
 * partial, so creating it rebuilds the stylesheet.
 */
export function inlineStylesheetImports(css: string, stylesheet: string): InlinedStylesheet {
	if (!/@import/i.test(css)) return { css, dependencies: [] };
	const entry = path.resolve(stylesheet);
	const context: InlineContext = {
		stylesheet: entry,
		source: css,
		entryDir: realDirectory(entry),
		ancestors: [realPath(entry)],
		order: new ImportOrder(),
		dependencies: new Set(),
	};
	const inlinedBody = inlineFile(css, entry, context, true);
	if (context.order.isEmpty) return { css, dependencies: [...context.dependencies] };
	const { css: body, hoisted } = context.order.resolve(inlinedBody);
	const head = [...(context.charset ? [context.charset] : []), ...hoisted];
	return {
		css: head.length > 0 ? `${head.join('\n')}\n${body}` : body,
		dependencies: [...context.dependencies].filter((dependency) => dependency !== entry),
	};
}
