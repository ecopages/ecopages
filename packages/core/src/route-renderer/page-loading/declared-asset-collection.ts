import type { EcoComponentScriptEntry, EcoComponentStylesheetEntry } from '../../types/contracts.ts';
import type { AssetDefinition } from '../../assets/asset-processing-service/index.ts';
import { AssetFactory } from '../../assets/asset-processing-service/index.ts';
import { path } from '@ecopages/file-system/path';
import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import { joinSourceKey, type SourceKeys } from '../../utils/source-key.ts';

/** One declared stylesheet or eager script, with the key that dedupes it within a collection pass. */
export type DeclaredAsset = { kind: 'stylesheet' | 'script'; key: string; asset: AssetDefinition };

type DeclareAssetEntriesOptions = {
	stylesheetEntries: Array<string | EcoComponentStylesheetEntry>;
	scriptEntries: Array<string | EcoComponentScriptEntry>;
	/** The key of the declaring component's folder. */
	componentDir: string;
	/** The declaring file's key, as error messages name it. */
	componentFile: string;
	keys: SourceKeys;
	errors: { invalidStylesheetEntry: string; invalidScriptEntry: string };
};

/**
 * The source key of a path a component declares, relative to the component's folder `componentDir` (a key).
 *
 * @remarks
 * A path inside the app root or the component's package is joined to the key and touches no file, so a start that
 * does not hold the package keys it as the build did. A path that climbs out of both, or an absolute one, is keyed
 * from its file, which only a process that holds it can do.
 */
export function resolveDeclaredKey(keys: SourceKeys, componentDir: string, pathUrl: string): string {
	if (path.isAbsolute(pathUrl)) return keys.key(pathUrl);
	return joinSourceKey(componentDir, pathUrl) ?? keys.key(path.join(keys.resolve(componentDir), pathUrl));
}

/** Script attributes a declared module script gets unless it overrides them. */
export function createModuleScriptAttributes(attributes?: Record<string, string>): Record<string, string> {
	return { type: 'module', defer: '', ...attributes };
}

function isDependencyEntryObject(
	entry: string | EcoComponentScriptEntry | EcoComponentStylesheetEntry,
): entry is EcoComponentScriptEntry | EcoComponentStylesheetEntry {
	return typeof entry === 'object' && entry !== null;
}

function readEntry(entry: string | EcoComponentScriptEntry | EcoComponentStylesheetEntry): {
	src?: string;
	content?: string;
	attributes?: Record<string, string>;
} {
	return isDependencyEntryObject(entry)
		? { src: entry.src, content: entry.content, attributes: entry.attributes }
		: { src: entry };
}

function declareStylesheet(
	style: string | EcoComponentStylesheetEntry,
	componentDir: string,
	keys: SourceKeys,
	invalidEntry: string,
): DeclaredAsset {
	const { src, content, attributes } = readEntry(style);
	if (content) {
		return {
			kind: 'stylesheet',
			key: `style:content:${content}:${JSON.stringify(attributes ?? {})}`,
			asset: AssetFactory.createContentStylesheet({ content, position: 'head', attributes }),
		};
	}
	if (!src) throw new Error(invalidEntry);

	const sourceKey = resolveDeclaredKey(keys, componentDir, src);
	return {
		kind: 'stylesheet',
		key: `style:file:${sourceKey}:${JSON.stringify(attributes ?? {})}`,
		asset: AssetFactory.createFileStylesheet({
			sourceKey,
			position: 'head',
			attributes: { rel: 'stylesheet', ...attributes },
		}),
	};
}

/**
 * Fails an inline script that is not a classic script, or that imports.
 *
 * @remarks
 * The script is written as authored and never bundled, so an import cannot resolve, and a module could not run
 * before first paint. Oxc reports `import.meta` and a top-level `await` as syntax errors of a classic script, and
 * reports the other module syntax and a dynamic `import()` in its module record.
 */
function assertClassicScript(
	componentFile: string,
	content: string,
	attributes: Record<string, string> | undefined,
): void {
	const fail = (reason: string): never => {
		throw new Error(
			`[ecopages] ${componentFile}: an inline script declared with \`content\` ${reason}. It is written as a classic script as authored, so move code that imports or needs a module to a \`.script.ts\` file and declare it with \`src\`.`,
		);
	};
	if (attributes && 'type' in attributes) fail('sets a `type` attribute, but it is always a classic script');
	const { errors, module } = parseModuleSource(`${componentFile}.inline-script.js`, content, {
		lang: 'js',
		sourceType: 'script',
	});
	const [syntaxError] = errors;
	if (syntaxError) fail(`is not a valid classic script (${syntaxError.message})`);
	if (module.hasModuleSyntax) fail('uses `import` or `export`');
	if (module.dynamicImports.length > 0) fail('calls `import()`');
}

function declareScript(
	script: string | EcoComponentScriptEntry,
	componentDir: string,
	componentFile: string,
	keys: SourceKeys,
	invalidEntry: string,
): DeclaredAsset {
	const { src, content, attributes } = readEntry(script);
	if (content !== undefined) {
		if (src !== undefined) {
			throw new Error(
				`[ecopages] ${componentFile}: a script entry sets both \`src\` and \`content\`. Declare a file with \`src\`, or an authored classic script with \`content\`.`,
			);
		}
		assertClassicScript(componentFile, content, attributes);
		return {
			kind: 'script',
			key: `script:content:${content}:${JSON.stringify(attributes ?? {})}`,
			asset: AssetFactory.createInlineScript({ content, attributes }),
		};
	}
	if (!src) throw new Error(invalidEntry);

	const sourceKey = resolveDeclaredKey(keys, componentDir, src);
	return {
		kind: 'script',
		key: `script:file:${sourceKey}:${JSON.stringify(attributes ?? {})}`,
		asset: AssetFactory.createFileScript({
			sourceKey,
			position: 'head',
			attributes: createModuleScriptAttributes(attributes),
		}),
	};
}

/**
 * Normalizes a component's stylesheet and non-lazy script declarations into asset definitions, stylesheets first.
 *
 * @remarks
 * Each carries the key collection dedupes it by, so the same declaration from two components is emitted once.
 */
export function declareAssetEntries(options: DeclareAssetEntriesOptions): DeclaredAsset[] {
	const { componentDir, keys, errors } = options;
	return [
		...options.stylesheetEntries.map((style) =>
			declareStylesheet(style, componentDir, keys, errors.invalidStylesheetEntry),
		),
		...options.scriptEntries
			.filter((script) => !(isDependencyEntryObject(script) && 'lazy' in script && script.lazy))
			.map((script) =>
				declareScript(script, componentDir, options.componentFile, keys, errors.invalidScriptEntry),
			),
	];
}
