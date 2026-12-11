import type { ModuleType, RolldownPlugin } from 'rolldown';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import { fromRolldownModuleId } from './rolldown-module-id.ts';
import { isScriptPackageSpecifier } from '../../utils/script-specifier.ts';
import { resolveScriptPackageSpecifier } from '../resolve-script-package-specifier.ts';

const SSR_SCRIPT_PATTERN = /\bssr\s*:\s*(?:true|!0)/u;

const PARSER_LANGUAGES = ['js', 'jsx', 'ts', 'tsx'] as const;

type AstNode = Record<string, unknown>;

function isNode(value: unknown): value is AstNode {
	return typeof value === 'object' && value !== null;
}

function propertyValue(object: AstNode, name: string): unknown {
	for (const property of Array.isArray(object.properties) ? object.properties : []) {
		if (!isNode(property) || (property.type !== 'ObjectProperty' && property.type !== 'Property')) continue;
		const key = property.key;
		if (isNode(key) && (key.name === name || key.value === name)) return property.value;
	}
	return undefined;
}

/**
 * A script a module declares with a literal `src`.
 *
 * @remarks
 * `listed` is true for an entry of a literal `dependencies: { scripts: [...] }`. A `{ src, ssr: true }` object found
 * anywhere else, such as one bound to a variable the array names later, may also be an unrelated object with those two
 * fields.
 */
export type DeclaredScript = { src: string; ssr: boolean; listed: boolean };

function declaredScriptOf(value: unknown, listed: boolean): DeclaredScript | undefined {
	if (isNode(value) && typeof value.value === 'string') return { src: value.value, ssr: false, listed };
	if (!isNode(value) || value.type !== 'ObjectExpression') return undefined;
	const src = propertyValue(value, 'src');
	const ssr = propertyValue(value, 'ssr');
	if (!isNode(src) || typeof src.value !== 'string') return undefined;
	return { src: src.value, ssr: isNode(ssr) && ssr.value === true, listed };
}

/** The elements of an object's literal `dependencies: { scripts: [...] }`, or none. */
function listedScripts(object: AstNode): unknown[] {
	const dependencies = propertyValue(object, 'dependencies');
	const listed = isNode(dependencies) ? propertyValue(dependencies, 'scripts') : undefined;
	return isNode(listed) && listed.type === 'ArrayExpression' && Array.isArray(listed.elements) ? listed.elements : [];
}

function collectDeclaredScripts(value: unknown, scripts: DeclaredScript[]): void {
	if (Array.isArray(value)) {
		for (const child of value) collectDeclaredScripts(child, scripts);
		return;
	}
	if (!isNode(value)) return;
	if (value.type === 'ObjectExpression') {
		for (const element of listedScripts(value)) {
			const script = declaredScriptOf(element, true);
			if (script) scripts.push(script);
		}
		const own = declaredScriptOf(value, false);
		if (own?.ssr) scripts.push(own);
	}
	for (const [key, child] of Object.entries(value)) {
		if (key !== 'type' && typeof child === 'object') collectDeclaredScripts(child, scripts);
	}
}

/**
 * Lists the scripts a module's declarations name with a literal `src`, a path relative to that module or a package
 * specifier.
 *
 * @remarks
 * Finds each string or `{ src }` entry of a literal `dependencies: { scripts: [...] }`, and any `{ src, ssr: true }`
 * object. A `src` that is computed at runtime is not found.
 */
function findDeclaredScripts(file: string, code: string, lang: (typeof PARSER_LANGUAGES)[number]): DeclaredScript[] {
	const scripts: DeclaredScript[] = [];
	collectDeclaredScripts(parseModuleSource(file, code, { sourceType: 'module', lang }).program, scripts);
	return scripts;
}

/**
 * The parser language for a file name, or `undefined` when it is not a script module.
 */
function scriptModuleLanguage(file: string): (typeof PARSER_LANGUAGES)[number] | undefined {
	return PARSER_LANGUAGES.find((language) => file.endsWith(`.${language}`));
}

/** The start of the id of the module that stands for an `ssr: true` script declared as a package specifier. */
const SSR_SCRIPT_MODULE_PREFIX = '\0ecopages:ssr-script:';

/**
 * The file an `ssr: true` script entry stands for, when `facadeModuleId` is the entry an `ssr: true` package
 * specifier emitted, and `undefined` for any other module.
 *
 * @remarks
 * Rolldown reports an entry's facade as a path under the build root, so a virtual id comes back with that root in
 * front of its `\0` prefix, and the file is what follows the prefix.
 */
export function ssrScriptEntryFile(facadeModuleId: string): string | undefined {
	const start = facadeModuleId.indexOf(SSR_SCRIPT_MODULE_PREFIX);
	return start === -1 ? undefined : facadeModuleId.slice(start + SSR_SCRIPT_MODULE_PREFIX.length);
}

/**
 * The source file a module id stands for: the file of an `ssr: true` script entry, or the path of any other module.
 *
 * @remarks
 * A virtual id (`\0...`) that is not an `ssr: true` script entry comes back unchanged.
 */
export function moduleSourceFile(moduleId: string): string {
	return ssrScriptEntryFile(moduleId) ?? fromRolldownModuleId(moduleId);
}

/** Where a package specifier an `ssr: true` script declares is imported from. */
type SsrScriptSpecifier = { specifier: string; declaringFile: string };

/**
 * Emits each `ssr: true` script a declaration lists as an entry of the server build that bundles the declaration.
 *
 * @remarks
 * A custom element script that the server also evaluates is not imported by the component that lists it, so only
 * the declaration names it: `dependencies.scripts: [{ src: './x.script.ts', ssr: true }]`, with `src` relative to the
 * declaring module. The script then shares chunks with the rest of the build and keeps its exports like any
 * entry, so no second build is needed to add it. Only a literal `src` beside a literal `ssr: true` is found; a
 * script path computed at runtime is not. A script `isEmitted` reports, one a graph already emitted for a build that
 * adds entries to it, is left to that graph, so the process keeps one instance of it.
 *
 * A `src` that is a package specifier, such as `@acme/ui/elements`, is not emitted as the file it resolves to
 * (`resolveScriptPackageSpecifier`): a package the build leaves external, as it does a published Ecopages package, must
 * load from the one installed copy, and an entry cannot be external. The entry is a module that re-exports the
 * specifier, imported as the declaring module would import it, so the build bundles or externalizes the package by the
 * rules of any other import, `onEntry` still reports the file the specifier resolves to, and the entry's facade maps
 * back to that file ({@link ssrScriptEntryFile}). Only a literal `dependencies: { scripts: [...] }` declares a specifier,
 * and one no package provides fails the build; a `{ src, ssr: true }` object outside it may be any object with those
 * fields, so its `src` counts only as a relative path whose file exists.
 */
export function createSsrScriptEntriesPlugin(
	rootDir: string,
	onEntry?: (script: string) => void,
	isEmitted?: (script: string) => boolean,
): RolldownPlugin {
	const specifiers = new Map<string, SsrScriptSpecifier>();
	return {
		name: 'ecopages:ssr-script-entries',
		resolveId: {
			filter: { id: /^(?:\0ecopages:ssr-script:|[^./\\\0])/u },
			handler(source, importer) {
				if (specifiers.has(source)) return source;
				const declared = importer === undefined ? undefined : specifiers.get(importer);
				return declared ? this.resolve(source, declared.declaringFile, { skipSelf: true }) : null;
			},
		},
		load: {
			filter: { id: /^\0ecopages:ssr-script:/u },
			handler(id) {
				const declared = specifiers.get(id);
				return declared ? { code: `export * from ${JSON.stringify(declared.specifier)};\n` } : null;
			},
		},
		transform: {
			filter: { code: SSR_SCRIPT_PATTERN },
			handler(code, id, meta) {
				const file = fromRolldownModuleId(id);
				const lang = PARSER_LANGUAGES.find((language) => language === (meta.moduleType as ModuleType)) ?? 'js';
				for (const { src, ssr, listed } of findDeclaredScripts(file, code, lang)) {
					if (!ssr) continue;
					const isSpecifier = isScriptPackageSpecifier(src);
					if (isSpecifier && !listed) continue;
					const script = isSpecifier
						? resolveScriptPackageSpecifier(rootDir, path.dirname(file), src, file)
						: path.resolve(path.dirname(file), src);
					if (!fileSystem.exists(script) || isEmitted?.(fileSystem.realpath(script))) continue;
					if (isSpecifier) {
						const entryId = `${SSR_SCRIPT_MODULE_PREFIX}${script}`;
						if (!specifiers.has(entryId)) {
							specifiers.set(entryId, { specifier: src, declaringFile: file });
							this.emitFile({ type: 'chunk', id: entryId });
						}
					} else {
						this.emitFile({ type: 'chunk', id: script });
					}
					onEntry?.(script);
				}
				return null;
			},
		},
	};
}
