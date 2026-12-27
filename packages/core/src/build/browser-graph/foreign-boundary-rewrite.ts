/**
 * Source rewrite that gives a browser module the boundary of every Eco Component another Integration owns.
 */

import { fileSystem } from '@ecopages/file-system';
import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import type { EcoBuildOnTransformResult } from '../contracts/build-types.ts';
import { createMappedSourceTransformResult } from '../mapped-source-transform.ts';
import { withModuleVariant } from '../module-variant.ts';
import { foreignBoundaryVariant, foreignStubScheme, type ForeignBoundary } from './foreign-boundary.ts';
import { exportSpecifierName, toForeignStubSpecifier, type ForeignModule } from './foreign-module.ts';
import { resolveLocalModulePath } from './local-module-path.ts';
import { collectLexicalDeclarations, walkScopedReferences } from './scope-walk.ts';
import { applySourceEdits, type SourceEdit } from './source-edits.ts';

const HELPER_BINDING = '__ecoForeignBoundary';
const NAMESPACE_HELPER_BINDING = '__ecoForeignBoundaryNamespace';

export type ForeignBoundaryRewriteOptions = {
	boundary: ForeignBoundary;
	projectRoot: string;
	/** Whether `filePath` belongs to another Integration than the boundary's. */
	isForeignFile: (filePath: string) => boolean;
	/**
	 * Whether another module graph also uses `filePath`, so this one needs its own compiled form of it.
	 *
	 * @remarks
	 * A module has one compiled form per id. A shared module that imports a foreign Component would otherwise give
	 * the other graph a boundary of this Integration, so this graph imports it under a variant id and the other one
	 * keeps the plain id.
	 */
	isSharedFile?: (filePath: string) => boolean;
	/**
	 * The exports of the foreign file `filePath`, split into static Components and other values.
	 *
	 * @remarks
	 * With it, the graph never loads a foreign file for its static Components: an import or re-export of them
	 * points at the file's stub module, which holds one boundary per Component and imports nothing of the app, so
	 * the module and everything it imports stay out of the graph whatever path reaches it. Other values still come
	 * from the module itself, behind the runtime boundary. Without it, every binding keeps its import and is
	 * wrapped at runtime.
	 */
	foreignModuleOf?: (filePath: string) => ForeignModule | undefined;
	/** Receives each file whose exports a rewrite read, so a change to it transforms the importer again. */
	watchFile?: (filePath: string) => void;
	/** What the rewrites of one build learn of the files they follow, so each is read once; without it, a rewrite starts anew. */
	followed?: FollowedFiles;
};

/** What following the imports and re-exports of a file found, by its path. */
export type FollowedFiles = {
	reexports: Map<string, any[]>;
	imports: Map<string, any[]>;
	/** Whether the file imports a foreign Component, directly or through a module that does. */
	importing: Map<string, boolean>;
	declared: Map<string, { names: Set<string>; stars: string[] } | undefined>;
};

export function createFollowedFiles(): FollowedFiles {
	return { reexports: new Map(), imports: new Map(), importing: new Map(), declared: new Map() };
}

function moduleName(node: any): string {
	return node.type === 'Identifier' ? node.name : String(node.value);
}

const RE_EXPORT = /\bexport\s*(?:\*|\{[^}]*\})\s*(?:as\s+\w+\s*)?from\b/;
const SOURCE_FILE = /\.(?:[cm]?[jt]sx?)$/;

/** What a walk of imports returns when it found a foreign Component. */
const REACHES_FOREIGN = -1;

/** The modules of a walk that have no answer yet, in the order they were met, and the place of each in that order. */
type OpenModules = { files: string[]; places: Map<string, number> };

/**
 * Follows the `export { a as b } from` and `export * from` chains of project modules to the file that declares
 * an export, so a barrel that re-exports a foreign Component counts as foreign for that name.
 *
 * @remarks
 * A file without a re-export is not parsed.
 */
class ForeignExports {
	private readonly options: ForeignBoundaryRewriteOptions;
	private readonly followed: FollowedFiles;

	constructor(options: ForeignBoundaryRewriteOptions) {
		this.options = options;
		this.followed = options.followed ?? createFollowedFiles();
	}

	/** The specifier of the stub module of the foreign file `target`, as source text. */
	stubSourceOf(target: string): string {
		const { boundary, projectRoot } = this.options;
		return JSON.stringify(toForeignStubSpecifier(boundary.integration, projectRoot, target));
	}

	/** `specifier` with the query of this graph's variant. */
	toVariant(specifier: string): string {
		return withModuleVariant(specifier, foreignBoundaryVariant(this.options.boundary.integration));
	}

	/**
	 * @remarks
	 * An absolute path counts too: the MDX loader's attribution imports the Components of plain modules by
	 * absolute path before this rewrite runs.
	 */
	resolve(importer: string, specifier: string): string | undefined {
		return resolveLocalModulePath(this.options.projectRoot, importer, specifier);
	}

	private getReexports(filePath: string): any[] {
		let nodes = this.followed.reexports.get(filePath);
		if (!nodes) {
			nodes = [];
			this.followed.reexports.set(filePath, nodes);
			if (SOURCE_FILE.test(filePath) && fileSystem.exists(filePath)) {
				const source = fileSystem.readFileSync(filePath);
				if (RE_EXPORT.test(source)) {
					const { program } = parseModuleSource(filePath, source);
					nodes.push(
						...(program.body as any[]).filter(
							(node) =>
								(node.type === 'ExportNamedDeclaration' || node.type === 'ExportAllDeclaration') &&
								node.source &&
								node.exportKind !== 'type',
						),
					);
				}
			}
		}
		return nodes;
	}

	private getImports(filePath: string): any[] {
		let nodes = this.followed.imports.get(filePath);
		if (!nodes) {
			nodes = [];
			this.followed.imports.set(filePath, nodes);
			if (SOURCE_FILE.test(filePath) && fileSystem.exists(filePath)) {
				const source = fileSystem.readFileSync(filePath);
				if (/\b(?:import|export)\b/.test(source)) {
					const { program } = parseModuleSource(filePath, source);
					nodes.push(
						...(program.body as any[]).filter(
							(node) =>
								(node.type === 'ImportDeclaration' ||
									node.type === 'ExportNamedDeclaration' ||
									node.type === 'ExportAllDeclaration') &&
								node.source &&
								(node.importKind ?? node.exportKind) !== 'type',
						),
					);
				}
			}
		}
		return nodes;
	}

	/** Whether `filePath` imports a foreign Component, directly or through a module that does. */
	importsForeign(filePath: string): boolean {
		if (!this.followed.importing.has(filePath)) {
			const open: OpenModules = { files: [], places: new Map() };
			if (this.walkImports(filePath, open) === REACHES_FOREIGN) {
				for (const file of open.files) this.followed.importing.set(file, true);
			}
		}
		return this.followed.importing.get(filePath) === true;
	}

	/**
	 * Follows the imports of `filePath` until one is a foreign Component, and records `false` for each module that
	 * reaches none.
	 *
	 * @remarks
	 * A module of an import cycle has no answer before the whole cycle has one. Each module in `open` reaches
	 * the module being walked, so all of them reach what it finds.
	 *
	 * @returns The lowest place in `open` that `filePath` leads back to, its own when it closes its cycle, or
	 * {@link REACHES_FOREIGN}.
	 */
	private walkImports(filePath: string, open: OpenModules): number {
		const own = open.files.push(filePath) - 1;
		open.places.set(filePath, own);
		let lowest = own;
		for (const node of this.getImports(filePath)) {
			const target = this.resolve(filePath, node.source.value as string);
			if (!target) continue;
			const reached = this.importReaches(node, target, open);
			if (reached === REACHES_FOREIGN) return REACHES_FOREIGN;
			lowest = Math.min(lowest, reached);
		}
		if (lowest === own) {
			for (const file of open.files.splice(own)) {
				open.places.delete(file);
				this.followed.importing.set(file, false);
			}
		}
		return lowest;
	}

	/** {@link walkImports} for one import: `Infinity` when `target` leads to nothing that is still open. */
	private importReaches(node: any, target: string, open: OpenModules): number {
		if (node.type === 'ImportDeclaration' ? this.valueImportOf(node, target) : this.staticModule(target)) {
			return REACHES_FOREIGN;
		}
		if (this.options.isForeignFile(target)) return Infinity;
		const known = this.followed.importing.get(target);
		if (known !== undefined) return known ? REACHES_FOREIGN : Infinity;
		return open.places.get(target) ?? this.walkImports(target, open);
	}

	/** Whether an import declaration binds at least one value that `target` declares as foreign. */
	valueImportOf(node: any, target: string): boolean {
		return (node.specifiers ?? []).some((specifier: any) => {
			if (specifier.importKind === 'type') return false;
			if (specifier.type === 'ImportNamespaceSpecifier') return this.isForeign(target, undefined);
			const imported = specifier.type === 'ImportDefaultSpecifier' ? 'default' : moduleName(specifier.imported);
			return this.isForeign(target, imported) || this.isForeignNamespace(target, imported);
		});
	}

	/** Whether the graph imports `target` under the variant id: another graph shares it and it imports a foreign Component. */
	needsVariant(target: string): boolean {
		return (
			!this.options.isForeignFile(target) &&
			this.options.isSharedFile?.(target) === true &&
			this.importsForeign(target)
		);
	}

	private getDeclaredExports(filePath: string): { names: Set<string>; stars: string[] } | undefined {
		if (this.followed.declared.has(filePath)) return this.followed.declared.get(filePath);
		this.followed.declared.set(filePath, undefined);
		if (!SOURCE_FILE.test(filePath) || !fileSystem.exists(filePath)) return undefined;
		const { program } = parseModuleSource(filePath, fileSystem.readFileSync(filePath));
		const names = new Set<string>();
		const stars: string[] = [];
		for (const node of program.body as any[]) {
			if (node.type === 'ExportDefaultDeclaration') {
				names.add('default');
			} else if (node.type === 'ExportNamedDeclaration' && node.exportKind !== 'type') {
				collectLexicalDeclarations(node, names);
				for (const specifier of node.specifiers ?? []) names.add(moduleName(specifier.exported));
			} else if (node.type === 'ExportAllDeclaration' && node.exportKind !== 'type') {
				if (node.exported) names.add(moduleName(node.exported));
				else stars.push(node.source.value as string);
			}
		}
		const result = { names, stars };
		this.followed.declared.set(filePath, result);
		return result;
	}

	/**
	 * Whether the module `filePath` exports `name` itself or through an `export *`.
	 *
	 * @remarks
	 * A file that cannot be read as source answers `true`, so an unknown export keeps counting as foreign.
	 */
	private declaresExport(filePath: string, name: string, seen = new Set<string>()): boolean {
		if (seen.has(filePath)) return false;
		seen.add(filePath);
		const declared = this.getDeclaredExports(filePath);
		if (!declared) return true;
		if (declared.names.has(name)) return true;
		if (name === 'default') return false;
		return declared.stars.some((star) => {
			const target = this.resolve(filePath, star);
			return target === undefined || this.declaresExport(target, name, seen);
		});
	}

	/** Whether `export * from target` brings in the foreign export `name`: a foreign target must declare it, and `export *` never carries `default`. */
	private starExportIsForeign(target: string, name: string | undefined, seen: Set<string>): boolean {
		if (name === 'default') return false;
		if (name !== undefined && this.options.isForeignFile(target)) return this.declaresExport(target, name);
		return this.isForeign(target, name, seen);
	}

	private reexportIsForeignNamespace(
		node: any,
		target: string,
		name: string,
		explicit: boolean,
		seen: Set<string>,
	): boolean {
		if (node.type === 'ExportAllDeclaration') {
			if (node.exported) return moduleName(node.exported) === name && this.isForeign(target, undefined);
			return !explicit && name !== 'default' && this.isForeignNamespace(target, name, seen);
		}
		return node.specifiers.some(
			(specifier: any) =>
				specifier.exportKind !== 'type' &&
				moduleName(specifier.exported) === name &&
				this.isForeignNamespace(target, moduleName(specifier.local), seen),
		);
	}

	/**
	 * Whether the export `name` of `filePath` is a namespace of a foreign file, through `export * as name from`.
	 *
	 * @remarks
	 * The binding is a module namespace object, so the rewrite wraps it in the namespace proxy: a member that is a foreign
	 * Eco Component gets its boundary, and any other member comes back unchanged.
	 */
	isForeignNamespace(filePath: string, name: string, seen = new Set<string>()): boolean {
		const question = `${filePath}\n${name}`;
		if (this.options.isForeignFile(filePath) || seen.has(question)) return false;
		seen.add(question);
		const explicit = this.getDeclaredExports(filePath)?.names.has(name) === true;
		for (const node of this.getReexports(filePath)) {
			const target = this.resolve(filePath, node.source.value as string);
			if (target && this.reexportIsForeignNamespace(node, target, name, explicit, seen)) return true;
		}
		return false;
	}

	private reexportIsForeign(
		node: any,
		target: string,
		name: string | undefined,
		explicit: boolean,
		seen: Set<string>,
	): boolean {
		if (node.type === 'ExportAllDeclaration') {
			const isStar = node.exported === null || node.exported === undefined;
			return isStar && !explicit && this.starExportIsForeign(target, name, seen);
		}
		return node.specifiers.some(
			(specifier: any) =>
				specifier.exportKind !== 'type' &&
				(name === undefined || moduleName(specifier.exported) === name) &&
				this.isForeign(target, moduleName(specifier.local), seen),
		);
	}

	/** The exports of `filePath` when it is a foreign file with static Components, whose stub the graph can load. */
	private staticModule(filePath: string): ForeignModule | undefined {
		if (!this.options.foreignModuleOf || !this.options.isForeignFile(filePath)) return undefined;
		const module = this.options.foreignModuleOf(filePath);
		return module && module.identities.size > 0 ? module : undefined;
	}

	/**
	 * {@link staticModule} for a rewrite that uses it: the file is reported to `watchFile`, since a change to its
	 * exports changes the rewrite.
	 */
	stubbedModule(filePath: string): ForeignModule | undefined {
		const module = this.staticModule(filePath);
		if (module) this.options.watchFile?.(filePath);
		return module;
	}

	/**
	 * Whether the export `name` of `filePath` is declared by a foreign file; `undefined` asks about any export.
	 *
	 * @param seen - The questions asked so far, each a file and a name: a file can answer differently for another name.
	 */
	isForeign(filePath: string, name: string | undefined, seen = new Set<string>()): boolean {
		if (this.options.isForeignFile(filePath)) return true;
		const question = `${filePath}\n${name ?? ''}`;
		if (seen.has(question)) return false;
		seen.add(question);
		const explicit = name !== undefined && this.getDeclaredExports(filePath)?.names.has(name) === true;
		for (const node of this.getReexports(filePath)) {
			const target = this.resolve(filePath, node.source.value as string);
			if (target && this.reexportIsForeign(node, target, name, explicit, seen)) return true;
		}
		return false;
	}
}

/** The specifier an import is written with: the variant id when `target` needs one. */
function importSourceOf(node: any, target: string, foreignExports: ForeignExports): string {
	const specifier = node.source.value as string;
	return foreignExports.needsVariant(target) && !specifier.includes('?')
		? foreignExports.toVariant(specifier)
		: specifier;
}

/**
 * The helper that wraps the export `imported` of `target`, or `undefined` when it is not foreign.
 *
 * @remarks
 * A static Component a barrel re-exports from a stub module is already a boundary; wrapping it again returns it
 * unchanged, since a boundary carries no identity.
 */
function boundaryHelperOf(foreignExports: ForeignExports, target: string, imported: string): string | undefined {
	if (foreignExports.isForeign(target, imported)) return HELPER_BINDING;
	return foreignExports.isForeignNamespace(target, imported) ? NAMESPACE_HELPER_BINDING : undefined;
}

type ImportRewrite = {
	imports: string[];
	extra: string[];
	bindings: string[];
	foreign: boolean;
};

/** Adds one named or default specifier of a rewritten import: wrapped when it needs the boundary, kept otherwise. */
function rewriteNamedSpecifier(
	specifier: any,
	target: string,
	foreignExports: ForeignExports,
	uid: () => string,
	valueReads: ReadonlySet<string>,
	rewrite: ImportRewrite,
): void {
	const local = specifier.local.name as string;
	const imported = specifier.type === 'ImportDefaultSpecifier' ? 'default' : moduleName(specifier.imported);
	const wrapper = valueReads.has(local) ? boundaryHelperOf(foreignExports, target, imported) : undefined;
	if (!wrapper) {
		rewrite.imports.push(`${exportSpecifierName(imported)} as ${local}`);
		return;
	}
	rewrite.foreign = true;
	const temporary = `__eco_foreign_${uid()}`;
	rewrite.imports.push(`${exportSpecifierName(imported)} as ${temporary}`);
	rewrite.bindings.push(`const ${local} = ${wrapper}(${temporary});`);
}

/** Adds a namespace specifier of a rewritten import: wrapped in the proxy when read, kept otherwise. */
function rewriteNamespaceSpecifier(
	local: string,
	target: string,
	from: string,
	foreignExports: ForeignExports,
	uid: () => string,
	valueReads: ReadonlySet<string>,
	rewrite: ImportRewrite,
): void {
	if (!valueReads.has(local) || !foreignExports.isForeign(target, undefined)) {
		rewrite.extra.push(`import * as ${local} from ${from};`);
		return;
	}
	rewrite.foreign = true;
	const temporary = `__eco_foreign_${uid()}`;
	rewrite.extra.push(`import * as ${temporary} from ${from};`);
	rewrite.bindings.push(`const ${local} = ${NAMESPACE_HELPER_BINDING}(${temporary});`);
}

/** Whether a module's namespace is all static Components, so the stub module can stand for it whole. */
function isAllStatic(module: ForeignModule): boolean {
	return module.values.size === 0 && !module.star;
}

/**
 * Rewrites an import of a foreign file with static Components: those come from its stub module, every other value
 * from the file behind the runtime boundary.
 *
 * @remarks
 * A binding that is not a static Component and that the module never reads as a value is dropped with its type
 * specifiers, so an import of Components alone never loads the file. A namespace import takes the stub when the
 * file exports only static Components, and the file with the namespace proxy otherwise.
 */
function rewriteForeignFileImport(
	node: any,
	module: ForeignModule,
	stubFrom: string,
	uid: () => string,
	valueReads: ReadonlySet<string>,
): string {
	const realFrom = JSON.stringify(node.source.value);
	const stubbed: string[] = [];
	const real: string[] = [];
	const lines: string[] = [];
	const bindings: string[] = [];
	for (const specifier of node.specifiers) {
		if (specifier.importKind === 'type') continue;
		const local = specifier.local.name as string;
		if (specifier.type === 'ImportNamespaceSpecifier') {
			if (isAllStatic(module)) {
				lines.push(`import * as ${local} from ${stubFrom};`);
			} else if (valueReads.has(local)) {
				const temporary = `__eco_foreign_${uid()}`;
				lines.push(`import * as ${temporary} from ${realFrom};`);
				bindings.push(`const ${local} = ${NAMESPACE_HELPER_BINDING}(${temporary});`);
			}
			continue;
		}
		const imported = specifier.type === 'ImportDefaultSpecifier' ? 'default' : moduleName(specifier.imported);
		if (module.identities.has(imported)) {
			stubbed.push(`${exportSpecifierName(imported)} as ${local}`);
		} else if (valueReads.has(local)) {
			const temporary = `__eco_foreign_${uid()}`;
			real.push(`${exportSpecifierName(imported)} as ${temporary}`);
			bindings.push(`const ${local} = ${HELPER_BINDING}(${temporary});`);
		}
	}
	if (stubbed.length > 0) lines.unshift(`import { ${stubbed.join(', ')} } from ${stubFrom};`);
	if (real.length > 0) lines.push(`import { ${real.join(', ')} } from ${realFrom};`);
	return [...lines, ...bindings].join(' ');
}

/**
 * Rewrites an import declaration so each binding that resolves to a foreign Component goes through the boundary.
 *
 * @remarks
 * The declaration keeps its line: the replacement holds no newline, so positions after it stay valid. An import of
 * a foreign file with static Components takes them from its stub module (see {@link rewriteForeignFileImport}).
 * Otherwise only a binding the module reads as a value, and that is not a static Component a barrel already
 * re-exports as a boundary, is wrapped; a type or an unused binding keeps its plain import, so the bundler drops
 * it as it would without the rewrite.
 */
function rewriteImport(
	node: any,
	source: string,
	filePath: string,
	foreignExports: ForeignExports,
	uid: () => string,
	valueReads: ReadonlySet<string>,
): string | undefined {
	if (node.importKind === 'type' || !node.specifiers?.length) return undefined;
	const specifier = node.source.value as string;
	const target = foreignExports.resolve(filePath, specifier);
	if (!target) return undefined;
	const module = specifier.includes('?') ? undefined : foreignExports.stubbedModule(target);
	if (module) {
		const stubFrom = foreignExports.stubSourceOf(target);
		return rewriteForeignFileImport(node, module, stubFrom, uid, valueReads);
	}
	const from = JSON.stringify(importSourceOf(node, target, foreignExports));
	const rewrite: ImportRewrite = { imports: [], extra: [], bindings: [], foreign: false };
	for (const specifier of node.specifiers) {
		if (specifier.importKind === 'type') {
			rewrite.imports.push(source.slice(specifier.start, specifier.end));
		} else if (specifier.type === 'ImportNamespaceSpecifier') {
			rewriteNamespaceSpecifier(specifier.local.name, target, from, foreignExports, uid, valueReads, rewrite);
		} else {
			rewriteNamedSpecifier(specifier, target, foreignExports, uid, valueReads, rewrite);
		}
	}
	if (!rewrite.foreign) return undefined;
	const named = rewrite.imports.length > 0 ? `import { ${rewrite.imports.join(', ')} } from ${from};` : '';
	return [named, ...rewrite.extra, ...rewrite.bindings].filter(Boolean).join(' ');
}

/** {@link rewriteReexport} for `export * from` and `export * as ns from`. */
function rewriteStarReexport(node: any, module: ForeignModule, stubFrom: string, realFrom: string): string | undefined {
	if (node.exported) {
		return isAllStatic(module)
			? `export * as ${exportSpecifierName(moduleName(node.exported))} from ${stubFrom};`
			: undefined;
	}
	const components = [...module.identities.keys()].filter((name) => name !== 'default');
	if (components.length === 0) return undefined;
	const values = [...module.values].filter((name) => name !== 'default');
	return [
		`export { ${components.map(exportSpecifierName).join(', ')} } from ${stubFrom};`,
		...(values.length > 0 ? [`export { ${values.map(exportSpecifierName).join(', ')} } from ${realFrom};`] : []),
		...(module.star ? [`export * from ${realFrom};`] : []),
	].join(' ');
}

/**
 * Rewrites a re-export of a foreign file with static Components, so a barrel never loads the file for them: the
 * Components come from its stub module, every other value from the file.
 *
 * @remarks
 * `export * from` re-exports the stub's Components by name, plus the file's other value names, and the file's own
 * `export *` when it has one, whose names are unknown here: an explicit name wins over a star-exported one, so the
 * file's star does not clash with the stub. `default` is never part of `export *`. `export * as ns from` takes the
 * stub only when the file exports static Components alone. Type-only names are dropped, since the build erases
 * them. A re-export of no static Component, or of a specifier with a query, is left as written.
 */
function rewriteReexport(node: any, filePath: string, foreignExports: ForeignExports): string | undefined {
	const specifier = node.source.value as string;
	const target = specifier.includes('?') ? undefined : foreignExports.resolve(filePath, specifier);
	const module = target ? foreignExports.stubbedModule(target) : undefined;
	if (!target || !module) return undefined;
	const stubFrom = foreignExports.stubSourceOf(target);
	const realFrom = JSON.stringify(specifier);
	if (node.type === 'ExportAllDeclaration') return rewriteStarReexport(node, module, stubFrom, realFrom);
	const stubbed: string[] = [];
	const real: string[] = [];
	for (const exported of node.specifiers) {
		if (exported.exportKind === 'type') continue;
		const local = moduleName(exported.local);
		const text = `${exportSpecifierName(local)} as ${exportSpecifierName(moduleName(exported.exported))}`;
		(module.identities.has(local) ? stubbed : real).push(text);
	}
	if (stubbed.length === 0) return undefined;
	return [
		`export { ${stubbed.join(', ')} } from ${stubFrom};`,
		...(real.length > 0 ? [`export { ${real.join(', ')} } from ${realFrom};`] : []),
	].join(' ');
}

/**
 * The edit one top-level node needs: a rewritten import or re-export, or the variant id for a shared module that
 * reaches a foreign Component.
 */
function planEdit(
	node: any,
	code: string,
	filePath: string,
	foreignExports: ForeignExports,
	uid: () => string,
	valueReads: ReadonlySet<string>,
): SourceEdit | undefined {
	if (!node.source || (node.importKind ?? node.exportKind) === 'type') return undefined;
	const replacement =
		node.type === 'ImportDeclaration'
			? rewriteImport(node, code, filePath, foreignExports, uid, valueReads)
			: rewriteReexport(node, filePath, foreignExports);
	if (replacement !== undefined) return { start: node.start, end: node.end, replacement };
	const specifier = node.source.value as string;
	if (specifier.includes('?')) return undefined;
	const target = foreignExports.resolve(filePath, specifier);
	if (!target || !foreignExports.needsVariant(target)) return undefined;
	return {
		start: node.source.start,
		end: node.source.end,
		replacement: JSON.stringify(foreignExports.toVariant(specifier)),
	};
}

/**
 * Rewrites the static imports of foreign-owned Components in `code`, barrels that re-export them included, or
 * returns `undefined`.
 *
 * @remarks
 * A module without such an import is not touched: the caller gets `undefined`, so a module that uses one Integration
 * alone compiles to the same output as before and ships no boundary code. A module already rewritten, one that imports the
 * boundary module or a stub module, is returned as `undefined` too, since a build can hold more than one
 * instance of the plugin and a second pass would duplicate re-exports. Dynamic `import()` of a foreign module is
 * left as it is.
 */
export function rewriteForeignImports(
	code: string,
	filePath: string,
	options: ForeignBoundaryRewriteOptions,
): EcoBuildOnTransformResult | undefined {
	const { boundary } = options;
	if (!/\bimport\b|\bexport\b/.test(code) || code.includes(boundary.module)) return undefined;
	if (code.includes(foreignStubScheme(boundary.integration))) return undefined;
	const lang = /\.(?:mdx?)$/.test(filePath) ? 'jsx' : undefined;
	const { program } = parseModuleSource(filePath, code, lang ? { lang } : {});
	let counter = 0;
	const uid = () => String(counter++);
	const foreignExports = new ForeignExports(options);
	const valueReads = new Set<string>();
	walkScopedReferences(program.body, { onReference: (name) => valueReads.add(name) });
	const edits: SourceEdit[] = [];
	for (const node of program.body as any[]) {
		const edit = planEdit(node, code, filePath, foreignExports, uid, valueReads);
		if (edit) edits.push(edit);
	}
	if (edits.length === 0) return undefined;

	const helpers = edits.some(({ replacement }) => replacement.includes(HELPER_BINDING))
		? `import { foreignBoundary as ${HELPER_BINDING}, foreignBoundaryNamespace as ${NAMESPACE_HELPER_BINDING} } ` +
			`from ${JSON.stringify(boundary.module)};`
		: '';
	return createMappedSourceTransformResult(code, filePath, (source) => {
		applySourceEdits(source, edits);
		source.prepend(helpers);
	});
}
