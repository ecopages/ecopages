import { isCssModuleExportName } from '../assets/asset-processing-service/processors/stylesheet/stylesheet-module.ts';

/** `[virtualStart, virtualLength, originalStart, originalLength, kind, features]`, as TypeScript's span maps take it. */
export type SpanMapping = [number, number, number, number, number, number];

/** The TypeScript source a stylesheet stands for, and where its names are in the stylesheet. */
export interface MappedStylesheet {
	text: string;
	mappings: SpanMapping[];
}

/** What a CSS Module exports when its class names are unknown: any name on the default map. */
export const LOOSE_CSS_MODULE: MappedStylesheet = {
	text: 'declare const classes: { readonly [key: string]: string };\nexport default classes;\n',
	mappings: [],
};

/** TypeScript's `SpanMapKind.Alias`: the two texts name the same thing, and may be spelled differently. */
const ALIAS = 2;

/**
 * Hover, Definition, TypeDefinition, Implementation and References of TypeScript's `SpanMapFeature`.
 *
 * @remarks
 * Rename is left out: it would rewrite only the first selector of the class.
 */
const NAVIGATION_FEATURES = 1 + 8 + 16 + 32 + 64;

const CLASS_SELECTORS =
	/\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\.((?:[-\w\u0080-\uffff]|\\[0-9a-f]{1,6}\s?|\\[^\n0-9a-f])+)/giu;

function unescapeCssName(name: string): string {
	return name.replace(/\\(?:([0-9a-f]{1,6})\s?|([\s\S]))/giu, (_match, hex?: string, char?: string) =>
		hex ? String.fromCodePoint(Number.parseInt(hex, 16)) : (char ?? ''),
	);
}

/** Where each class name is first written in `css`, outside comments and strings. */
function findClassNames(css: string): Map<string, { start: number; length: number }> {
	const found = new Map<string, { start: number; length: number }>();
	for (const match of css.matchAll(CLASS_SELECTORS)) {
		const written = match[1];
		if (!written) continue;
		const name = unescapeCssName(written);
		if (!found.has(name)) found.set(name, { start: match.index + 1, length: written.length });
	}
	return found;
}

/**
 * The module `css` stands for when its class map is `exports`: the default export, typed with each class name as a
 * literal key, and a named export for each name that is a valid identifier (see {@link isCssModuleExportName}).
 *
 * @remarks
 * The default export is bound to a local name that no class takes, so a class named `styles` stays a named export. A
 * name a plugin of the Processor makes is typed but has no mapping, since `css` does not spell it.
 */
export function toCssModuleSource(css: string, exports: Readonly<Record<string, string>>): MappedStylesheet {
	const names = Object.keys(exports);
	const written = findClassNames(css);
	const mappings: SpanMapping[] = [];
	let text = '';
	const addName = (name: string, spelled: string) => {
		const original = written.get(name);
		if (original) {
			mappings.push([text.length, spelled.length, original.start, original.length, ALIAS, NAVIGATION_FEATURES]);
		}
		text += spelled;
	};

	let binding = 'styles';
	while (names.includes(binding)) binding = `_${binding}`;
	text += `declare const ${binding}: {\n`;
	for (const name of names) {
		text += '\treadonly ';
		addName(name, JSON.stringify(name));
		text += ': string;\n';
	}
	text += `};\nexport default ${binding};\n`;
	for (const name of names.filter(isCssModuleExportName)) {
		text += 'export declare const ';
		addName(name, name);
		text += ': string;\n';
	}
	return { text, mappings };
}
