/**
 * Codemod: migrate-image-imports
 *
 * `@ecopages/image-processor` loads an image where a module imports its file, so `ecopages:images` is gone. `EcoImage`
 * takes the image as `src` and writes no styles.
 *
 * Before:
 *   import { plantJpg } from 'ecopages:images';
 *   <EcoImage {...plantJpg} alt="A plant" layout="constrained" width={600} />
 *
 * After:
 *   import plantJpg from '../images/plant.jpg';
 *   <EcoImage src={plantJpg} alt="A plant" width={600} />
 *
 * It also turns an image name in front matter into a path, and reduces the options of `imageProcessorPlugin()`. A name
 * that could mean two files, and every use it cannot be sure of, is reported and left as it is.
 */

import type { API, FileInfo, JSCodeshift } from 'jscodeshift';
import {
	findPluginCalls,
	propertyValue,
	readImageCatalog,
	relativeSpecifier,
	type ImageCatalog,
} from './image-catalog.ts';
import {
	applyEdits,
	isNode,
	keyName,
	lineOf,
	offsetsOf,
	parseOptions,
	removeNode,
	stringValue,
	type Edit,
	type NodeLike,
	type Offsets,
} from './source-edits.ts';

export const parser = 'tsx';

const IMAGES_MODULE = 'ecopages:images';
const COMPONENT_MODULE = /^@ecopages\/image-processor\/component\//;
const REMOVED_PROPS = ['layout', 'aspectRatio', 'unstyled', 'staticVariant'];
const SOURCE_FIELDS = new Set(['src', 'width', 'height', 'srcset']);
const REMOVED_TYPES = [
	'ImageSpecifications',
	'ImageAttributes',
	'ImageVariant',
	'ImageSize',
	'ImageMap',
	'ImageProcessorConfig',
];

/** The options this transform takes on the command line. */
export interface ImageImportOptions {
	/** The folder of the images, when the config does not show it. */
	images?: string;
	/** `modules` leaves the config alone, since the other files are read by it; `config` changes nothing else. */
	phase?: 'modules' | 'config';
}

type Report = (message: string, line?: number) => void;

/** The images a file has under a local name, and where the edits and reports about them go. */
type Images = {
	/** Local names that hold one image. */
	names: Set<string>;
	/** The local names of `import * as images`, each with the name every member gets. */
	namespaces: Map<string, Map<string, string>>;
	/** The local names of `EcoImage`. */
	components: Set<string>;
};

type Code = {
	j: JSCodeshift;
	root: ReturnType<JSCodeshift>;
	pos: Offsets;
	source: string;
	edits: Edit[];
	report: Report;
};

export default function transformer(file: FileInfo, api: API, options: ImageImportOptions = {}): string | null {
	const { source, path: filePath } = file;
	const reported = new Set<string>();
	const report: Report = (message, line) => {
		const text = line === undefined ? message : `line ${line}: ${message}`;
		if (!reported.has(text)) api.report(text);
		reported.add(text);
	};
	const isMarkdown = /\.mdx?$/.test(filePath);
	const j = api.j.withParser(/\.[cm]?ts$/.test(filePath) ? 'ts' : 'tsx');
	let result = source;

	if (options.phase !== 'config') {
		const catalog = () => readImageCatalog(j, filePath, options.images);
		result = isMarkdown
			? migrateMarkdown(j, result, filePath, catalog, report)
			: migrateModule(j, result, filePath, catalog, report);
	}
	if (options.phase !== 'modules' && !isMarkdown) result = migrateConfig(j, result, report);
	if (options.phase !== 'config') reportLeftovers(result, report);
	return result === source ? null : result;
}

function readCode(j: JSCodeshift, source: string, report: Report): Code {
	return { j, root: j(source, parseOptions()), pos: offsetsOf(source), source, edits: [], report };
}

function migrateModule(
	j: JSCodeshift,
	source: string,
	file: string,
	catalog: () => ImageCatalog,
	report: Report,
): string {
	const mentionsImages = source.includes(IMAGES_MODULE) || source.includes('@ecopages/image-processor/component/');
	if (!mentionsImages) {
		if (/['"`][a-z][\w]*(?:Jpe?g|Png|Webp|Avif|Gif|Tiff)['"`]/.test(source)) {
			reportNamesInStrings(readCode(j, source, report), catalog());
		}
		return source;
	}
	const code = readCode(j, source, report);
	const images: Images = { names: new Set(), namespaces: new Map(), components: readComponents(code) };
	if (source.includes(IMAGES_MODULE)) migrateImports(code, file, catalog(), images);
	migrateUses(code, images);
	return applyEdits(source, code.edits);
}

/** The local names of `EcoImage` in a program. */
function readComponents({ j, root }: Code): Set<string> {
	const components = new Set<string>();
	root.find(j.ImportDeclaration).forEach(({ node }) => {
		if (!COMPONENT_MODULE.test(String(node.source.value))) return;
		for (const specifier of node.specifiers ?? []) {
			if (specifier.type === 'ImportSpecifier' && specifier.imported.name === 'EcoImage') {
				components.add(String(specifier.local?.name ?? 'EcoImage'));
			}
		}
	});
	return components;
}

/**
 * Replaces each import of `ecopages:images` by one import per file, and records the local names in `images`.
 *
 * @param uses - The tree that uses the imports, when it is not the one that has them.
 */
function migrateImports(code: Code, file: string, catalog: ImageCatalog, images: Images, uses = code.root): void {
	const { j, root, pos, source, edits, report } = code;
	root.find(j.ImportDeclaration, { source: { value: IMAGES_MODULE } }).forEach(({ node }) => {
		const declaration = node as unknown as NodeLike;
		const quote = source.slice(pos.start(declaration), pos.end(declaration)).includes('"') ? '"' : "'";
		const imports: string[] = [];
		const left: string[] = [];
		const add = (name: string, local: string): boolean => {
			const found = catalog.lookup(name);
			if ('problem' in found) {
				report(`${name} is left: ${found.problem}.`, lineOf(declaration));
				return false;
			}
			imports.push(`import ${local} from ${quote}${relativeSpecifier(file, found.file)}${quote};`);
			images.names.add(local);
			return true;
		};
		for (const specifier of node.specifiers ?? []) {
			const local = String(specifier.local?.name);
			if (specifier.type === 'ImportSpecifier') {
				const name = String(specifier.imported.name);
				if (!add(name, local)) left.push(name === local ? name : `${name} as ${local}`);
				continue;
			}
			const members = migrateNamespace({ ...code, root: uses }, local, add);
			if (members) images.namespaces.set(local, members);
			else left.push(`* as ${local}`);
		}
		const namespaceLeft = left.filter((name) => name.startsWith('*'));
		const namedLeft = left.filter((name) => !name.startsWith('*'));
		const kept = [
			...namespaceLeft.map((name) => `import ${name} from ${quote}${IMAGES_MODULE}${quote};`),
			...(namedLeft.length > 0
				? [`import { ${namedLeft.join(', ')} } from ${quote}${IMAGES_MODULE}${quote};`]
				: []),
		];
		const newline = source.includes('\r\n') ? '\r\n' : '\n';
		const text = [...imports, ...kept].join(newline);
		edits.push(
			text === ''
				? removeNode(source, pos, declaration)
				: { start: pos.start(declaration), end: pos.end(declaration), text },
		);
	});
}

/**
 * Gives each member read of a namespace import a name of its own, and returns the names by member; `undefined` when the
 * namespace is used in a way that does not show which images it needs.
 */
function migrateNamespace(
	{ j, root, report }: Code,
	namespace: string,
	add: (name: string, local: string) => boolean,
): Map<string, string> | undefined {
	const members = new Set<string>();
	let isClear = true;
	root.find(j.Identifier, { name: namespace }).forEach(({ node, parent }) => {
		const user = parent.node as NodeLike;
		if (user.type === 'ImportNamespaceSpecifier') return;
		const isMember =
			(user.type === 'MemberExpression' || user.type === 'OptionalMemberExpression') && user.object === node;
		if (user.type === 'MemberExpression' && user.property === node && !user.computed) return;
		if (isMember && !user.computed && isNode(user.property)) {
			members.add(user.property.name as string);
			return;
		}
		isClear = false;
		report(`${namespace} is left: import each image this needs by its file.`, lineOf(node));
	});
	if (!isClear) return undefined;
	const taken = readNames(j, root);
	const locals = new Map<string, string>();
	for (const member of members) {
		let local = member;
		for (let suffix = 2; taken.has(local); suffix += 1) local = `${member}${suffix}`;
		if (!add(member, local)) return undefined;
		taken.add(local);
		locals.set(member, local);
	}
	return locals;
}

/** Every name a program declares or reads, without those of the properties it reads. */
function readNames(j: JSCodeshift, root: ReturnType<JSCodeshift>): Set<string> {
	const isProperty = (node: unknown, user: NodeLike) =>
		user.type === 'MemberExpression' && user.property === node && !user.computed;
	const names = root.find(j.Identifier).paths();
	return new Set(names.filter(({ node, parent }) => !isProperty(node, parent.node)).map(({ node }) => node.name));
}

/** The local name of the image an expression reads, or `undefined` for any other expression. */
function imageOf(node: unknown, images: Images): string | undefined {
	if (!isNode(node)) return undefined;
	if (node.type === 'Identifier') return images.names.has(node.name as string) ? (node.name as string) : undefined;
	if (node.type !== 'MemberExpression' || node.computed || !isNode(node.object) || !isNode(node.property))
		return undefined;
	return node.object.type === 'Identifier'
		? images.namespaces.get(node.object.name as string)?.get(node.property.name as string)
		: undefined;
}

/** Rewrites what a program does with its images: `EcoImage` elements and calls, and reads of the old shape. */
function migrateUses(code: Code, images: Images): void {
	const { j, root, pos, edits, report } = code;
	const handled = new Set<unknown>();

	root.find(j.JSXOpeningElement).forEach(({ node }) => {
		const name = node.name.type === 'JSXIdentifier' ? node.name.name : undefined;
		if (!name || !images.components.has(name)) return;
		const attributes = (node.attributes ?? []) as unknown as NodeLike[];
		const nameOf = (attribute: NodeLike) =>
			isNode(attribute.name) && typeof attribute.name.name === 'string' ? attribute.name.name : undefined;
		const spreads = attributes.filter((attribute) => attribute.type === 'JSXSpreadAttribute');
		const spread = spreads.find((attribute) => imageOf(attribute.argument, images));
		if (spread) {
			const image = imageOf(spread.argument, images);
			handled.add(spread.argument);
			edits.push({ start: pos.start(spread), end: pos.end(spread), text: `src={${image}}` });
		} else if (!attributes.some((attribute) => nameOf(attribute) === 'src')) {
			report('pass the image to EcoImage as src={...} in place of the spread.', lineOf(node));
		}
		const values = new Map<string, unknown>();
		for (const attribute of attributes) {
			const attributeName = nameOf(attribute);
			if (attributeName === undefined) continue;
			const value = attribute.value;
			values.set(
				attributeName,
				isNode(value) && value.type === 'JSXExpressionContainer' ? value.expression : (value ?? true),
			);
			if (REMOVED_PROPS.includes(attributeName)) edits.push(removeWithSpace(code.source, pos, attribute));
		}
		if (!values.has('alt'))
			report('EcoImage needs alt; write alt="" for an image that is only decoration.', lineOf(node));
		reportStyles(values, report, lineOf(node));
	});

	root.find(j.CallExpression).forEach(({ node }) => {
		const callee = node.callee;
		if (callee.type !== 'Identifier' || !images.components.has(callee.name)) return;
		const props = node.arguments[0] as unknown;
		if (!isNode(props) || props.type !== 'ObjectExpression') return;
		const values = new Map<string, unknown>();
		for (const property of props.properties as NodeLike[]) {
			const image = property.type.startsWith('Spread') ? imageOf(property.argument, images) : undefined;
			if (image) {
				handled.add(property.argument);
				edits.push({ start: pos.start(property), end: pos.end(property), text: `src: ${image}` });
			}
			const propertyName = keyName(property);
			if (propertyName === undefined) continue;
			values.set(propertyName, property.value);
			if (REMOVED_PROPS.includes(propertyName)) edits.push(removeProperty(code.source, pos, property));
		}
		reportStyles(values, report, lineOf(node));
	});

	migrateReads(code, images, handled);
}

type VisitedPath = { node: unknown; parent: { node: NodeLike; parent?: { node: NodeLike } } };

/** The name of the property a member expression reads, unless it is computed. */
function memberNameOf(node: NodeLike | undefined): string | undefined {
	return node?.type === 'MemberExpression' && !node.computed && isNode(node.property)
		? (node.property.name as string)
		: undefined;
}

/** Rewrites `image.attributes.src` to `image.src`, and reports every use of an image whose shape has changed. */
function migrateReads(code: Code, images: Images, handled: ReadonlySet<unknown>): void {
	const { j, root, pos, edits, report } = code;
	const visit = (nodePath: VisitedPath) => {
		const node = nodePath.node as NodeLike;
		const image = imageOf(node, images);
		if (!image || handled.has(node)) return;
		const parent = nodePath.parent.node;
		if (/^Import|^Export/.test(parent.type) || (parent.type === 'MemberExpression' && parent.property === node))
			return;
		const field = parent.type === 'MemberExpression' ? memberNameOf(parent) : undefined;
		if (field === 'attributes') {
			edits.push({ start: pos.start(parent), end: pos.end(parent), text: image });
			reportAttributesRead(image, parent, nodePath.parent.parent?.node, report);
			return;
		}
		if (node.type === 'MemberExpression') edits.push({ start: pos.start(node), end: pos.end(node), text: image });
		if (field === undefined) {
			report(
				`${image} is passed on here. It is now { src, width, height, srcset }; give it to EcoImage as src.`,
				lineOf(node),
			);
			return;
		}
		reportGoneField(image, field, report, lineOf(node));
	};
	root.find(j.Identifier).forEach((nodePath) => visit(nodePath as never));
	root.find(j.MemberExpression).forEach((nodePath) => visit(nodePath as never));
}

/** Reports what `reader` does with the old `image.attributes`, when the image has no such field or is spread. */
function reportAttributesRead(image: string, attributes: NodeLike, reader: NodeLike | undefined, report: Report): void {
	const line = lineOf(attributes);
	if (reader?.type === 'MemberExpression' && reader.object === attributes) {
		reportGoneField(image, memberNameOf(reader), report, line);
	} else if (reader && /^(?:JSX)?Spread/.test(reader.type)) {
		report(
			`{...${image}} gives src, width, height and srcset. For lazy loading and sizes, use EcoImage, or imageAttributes(${image}, { alt }) from @ecopages/image-processor/attributes.`,
			line,
		);
	}
}

function reportGoneField(image: string, field: string | undefined, report: Report, line: number | undefined): void {
	if (field === undefined || SOURCE_FIELDS.has(field)) return;
	report(`${image}.${field} is gone: an image has src, width, height and srcset.`, line);
}

/** Says which CSS stands for the props an `EcoImage` had. */
function reportStyles(values: ReadonlyMap<string, unknown>, report: Report, line: number | undefined): void {
	const variant = values.get('staticVariant');
	if (variant !== undefined) {
		report(
			`staticVariant${describe(variant)} is gone: set width, or sizes, to the size the image has on the page.`,
			line,
		);
	}
	if (values.has('unstyled')) return;
	const rules: string[] = [];
	const layout = stringValue(values.get('layout'));
	if (layout === 'full-width') rules.push('width: 100%');
	if (layout === 'fixed') rules.push('max-width: none');
	const height = numberValue(values.get('height'));
	if (layout === 'full-width' && height !== undefined) rules.push(`height: ${height}px`, 'object-fit: cover');
	const ratio = stringValue(values.get('aspectRatio'));
	if (ratio) rules.push(`aspect-ratio: ${ratio}`, 'object-fit: cover');
	if (rules.length > 0) report(`EcoImage writes no styles: give this image the CSS { ${rules.join('; ')} }.`, line);
	else if (values.has('layout') && layout === undefined) {
		report('EcoImage writes no styles: write CSS for the layouts this image had.', line);
	}
}

function describe(value: unknown): string {
	const text = stringValue(value);
	return text === undefined ? '' : `="${text}"`;
}

function numberValue(node: unknown): number | undefined {
	return isNode(node) && node.type === 'NumericLiteral' ? (node.value as number) : undefined;
}

/** Removes an attribute with the space before it. */
function removeWithSpace(source: string, pos: Offsets, node: NodeLike): Edit {
	const end = pos.end(node);
	const start = pos.start(node);
	const space = /\s*$/.exec(source.slice(0, start))?.[0].length ?? 0;
	return { start: start - space, end, text: '' };
}

/** Removes a property of an object with the comma after it. */
function removeProperty(source: string, pos: Offsets, node: NodeLike): Edit {
	const { start, end } = removeWithSpace(source, pos, node);
	const comma = /^\s*,/.exec(source.slice(end))?.[0].length ?? 0;
	return { start, end: end + comma, text: '' };
}

/**
 * Migrates the front matter, the imports and the elements of a Markdown or MDX file.
 *
 * @remarks
 * Only the imports and the opening tags are code this transform reads, so each is parsed on its own. A code block is
 * text: one that shows `ecopages:images` is reported with the leftovers.
 */
function migrateMarkdown(
	j: JSCodeshift,
	source: string,
	file: string,
	catalog: () => ImageCatalog,
	report: Report,
): string {
	const edits = migrateFrontMatter(source, file, catalog, report);
	const blank = (text: string) => text.replace(/[^\n]/g, ' ');
	const code = source
		.replace(/^---\r?\n[\s\S]*?\r?\n---/, blank)
		.replace(/^([ \t]*)(`{3,}|~{3,})[\s\S]*?^[ \t]*\2[^\n]*$/gm, blank)
		.replace(/`[^`\n]*`/g, blank);
	const imports = [...code.matchAll(/^import\s[^;]*?from\s*(['"])[^'"\n]+\1;?/gm)];
	const tags = findOpeningTags(code);
	const program = [...imports.map((match) => match[0]), ...tags.map(({ text }) => `(${text});`)].join('\n');
	if (!program.includes(IMAGES_MODULE) && !/\/component\/(?:html|jsx|react)/.test(program)) {
		return applyEdits(source, edits);
	}

	const whole = readCode(j, program, () => {});
	const images: Images = { names: new Set(), namespaces: new Map(), components: readComponents(whole) };
	const lineAt = (offset: number) => source.slice(0, offset).split('\n').length;
	const migratePart = (text: string, offset: number, migrate: (part: Code) => void) => {
		const part = readCode(j, text, (message, line = 1) => report(message, lineAt(offset) + line - 1));
		migrate(part);
		edits.push(...part.edits.map((edit) => ({ ...edit, start: edit.start + offset, end: edit.end + offset })));
	};
	for (const match of imports) {
		if (!match[0].includes(IMAGES_MODULE)) continue;
		migratePart(match[0], match.index, (part) => migrateImports(part, file, catalog(), images, whole.root));
	}
	for (const tag of tags) migratePart(tag.text, tag.offset, (part) => migrateUses(part, images));
	return applyEdits(source, edits);
}

/** Each opening tag of an element, closed, with where it starts. */
function findOpeningTags(code: string): Array<{ text: string; offset: number }> {
	const tags: Array<{ text: string; offset: number }> = [];
	for (const match of code.matchAll(/<([A-Za-z][\w.]*)(?=[\s/>])/g)) {
		let depth = 0;
		let quote = '';
		for (let index = match.index + match[0].length; index < code.length; index += 1) {
			const character = code[index]!;
			if (quote) {
				if (character === quote) quote = '';
			} else if (/['"`]/.test(character)) {
				quote = character;
			} else if (character === '{') {
				depth += 1;
			} else if (character === '}') {
				depth -= 1;
			} else if (character === '>' && depth === 0) {
				const text = code.slice(match.index, index + 1);
				tags.push({ text: text.endsWith('/>') ? text : `${text}</${match[1]}>`, offset: match.index });
				break;
			}
		}
	}
	return tags.filter(({ text }) => /\{\s*\.\.\.|EcoImage|\.attributes/.test(text));
}

/** Turns each front matter value that is the old name of an image into the path of its file. */
function migrateFrontMatter(source: string, file: string, catalog: () => ImageCatalog, report: Report): Edit[] {
	const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(source);
	if (!block) return [];
	const edits: Edit[] = [];
	const field =
		/^([ \t]*(?:-[ \t]+)?)([\w-]+):[ \t]*(['"]?)([a-z][A-Za-z0-9]*(?:Jpe?g|Png|Webp|Avif|Gif|Tiff))\3[ \t]*\r?$/gm;
	const start = block[0].indexOf(block[1]!);
	for (const match of block[1]!.matchAll(field)) {
		const [, indent, key, , name] = match as unknown as [string, string, string, string, string];
		const line = source.slice(0, start + match.index).split('\n').length;
		const found = catalog().lookup(name);
		if ('problem' in found) {
			report(`${name} is left: ${found.problem}.`, line);
			continue;
		}
		const valueStart = start + match.index + match[0].indexOf(name, indent.length + key.length + 1);
		edits.push({ start: valueStart, end: valueStart + name.length, text: relativeSpecifier(file, found.file) });
		report(
			`"${key}" is now a path: add images: ['${key}'] to the collection, and let its schema take a string.`,
			line,
		);
	}
	return edits;
}

/** Reduces the options of `imageProcessorPlugin()` to `widths`, `quality` and `format`. */
function migrateConfig(j: JSCodeshift, source: string, report: Report): string {
	if (!source.includes('imageProcessorPlugin(')) return source;
	const code = readCode(j, source, report);
	const removed = new Set<string>();
	for (const call of findPluginCalls(j, code.root)) {
		const argument = (call.arguments as NodeLike[])[0];
		if (!argument) continue;
		const options = propertyValue(argument, 'options');
		if (!options || options.type !== 'ObjectExpression') {
			const isCurrent =
				argument.type === 'ObjectExpression' &&
				(argument.properties as NodeLike[]).every((property) =>
					['widths', 'quality', 'format'].includes(keyName(property) ?? ''),
				);
			if (!isCurrent)
				report('imageProcessorPlugin() takes { widths, quality, format }: write them here.', lineOf(argument));
			continue;
		}
		const text = renderOptions(code, options);
		if (text === undefined) continue;
		code.edits.push({ start: code.pos.start(argument), end: code.pos.end(argument), text });
		j(argument as never)
			.find(j.Identifier)
			.forEach(({ node }) => removed.add(node.name));
	}
	const result = applyEdits(source, code.edits);
	return result === source ? source : removeUnused(j, result, removed);
}

/** The new options as source text, `''` for the defaults, or `undefined` when the old ones do not show in the source. */
function renderOptions({ pos, source, report }: Code, options: NodeLike): string | undefined {
	const line = lineOf(options);
	if ((options.properties as NodeLike[]).some((property) => property.type.startsWith('Spread'))) {
		report(
			'the options of imageProcessorPlugin() are left: they come from a spread. Keep widths, quality and format.',
			line,
		);
		return undefined;
	}
	const textOf = (node: NodeLike) => source.slice(pos.start(node), pos.end(node));
	const kept: string[] = [];
	const sizes = propertyValue(options, 'sizes');
	if (sizes) {
		const elements = sizes.type === 'ArrayExpression' ? (sizes.elements as unknown[]) : [undefined];
		const widths = elements.map((size) => numberValue(propertyValue(size, 'width')));
		if (widths.includes(undefined)) {
			report(
				'the options of imageProcessorPlugin() are left: write the widths of sizes as widths: [...].',
				lineOf(sizes),
			);
			return undefined;
		}
		if (widths.length > 0) kept.push(`widths: [${widths.join(', ')}]`);
	}
	const quality = propertyValue(options, 'quality');
	if (quality && numberValue(quality) !== 80) kept.push(`quality: ${textOf(quality)}`);
	const format = propertyValue(options, 'format');
	if (format && stringValue(format) !== 'webp') kept.push(`format: ${textOf(format)}`);
	const publicPath = propertyValue(options, 'publicPath');
	if (publicPath && !stringValue(publicPath)?.match(/^\/(?!\/)/)) {
		report(
			`publicPath ${textOf(publicPath)} is gone: images are served by the app, at /assets/images under its base path. For another host, rewrite src and srcset of the image before you pass it to EcoImage.`,
			lineOf(publicPath),
		);
	}
	return kept.length > 0 ? `{ ${kept.join(', ')} }` : '';
}

/** Removes the imports and constants among `names` that nothing reads any more. */
function removeUnused(j: JSCodeshift, source: string, names: ReadonlySet<string>): string {
	let result = source;
	for (let hasChanged = true; hasChanged;) {
		hasChanged = false;
		const code = readCode(j, result, () => {});
		const uses = (name: string) => code.root.find(j.Identifier, { name }).length;
		const unused: NodeLike[] = [];
		code.root.find(j.ImportDeclaration).forEach(({ node }) => {
			const locals = (node.specifiers ?? []).map((specifier) => String(specifier.local?.name));
			if (locals.length > 0 && locals.every((name) => names.has(name) && uses(name) === 1))
				unused.push(node as never);
		});
		code.root.find(j.VariableDeclaration).forEach(({ node }) => {
			const [declarator] = node.declarations;
			if (node.declarations.length !== 1 || declarator?.type !== 'VariableDeclarator') return;
			const { id } = declarator;
			if (id.type === 'Identifier' && names.has(id.name) && uses(id.name) === 1) unused.push(node as never);
		});
		if (unused.length === 0) break;
		result = applyEdits(
			result,
			unused.map((node) => removeNode(result, code.pos, node)),
		).replace(/\n{3,}/g, '\n\n');
		hasChanged = true;
	}
	return result;
}

/** Reports strings that hold the old name of an image, such as the values a front matter schema allows. */
function reportNamesInStrings({ j, root, report }: Code, catalog: ImageCatalog): void {
	const lines = new Set<number>();
	root.find(j.StringLiteral).forEach(({ node }) => {
		const line = lineOf(node);
		if (line !== undefined && catalog.has(node.value)) lines.add(line);
	});
	if (lines.size > 0) {
		report(
			`line ${[...lines].join(', ')}: these are old names of images. An image is now imported by its file, and front matter gives its path.`,
		);
	}
}

function reportLeftovers(source: string, report: Report): void {
	const linesOf = (pattern: RegExp) =>
		source.split('\n').flatMap((text, index) => (pattern.test(text) ? [index + 1] : []));
	const module = linesOf(/ecopages:images/);
	if (module.length > 0) report(`line ${module.join(', ')}: ecopages:images is gone; import the file of each image.`);
	if (!source.includes('@ecopages/image-processor')) return;
	const types = linesOf(new RegExp(`\\b(?:${REMOVED_TYPES.join('|')})\\b|@ecopages/image-processor/types`));
	if (types.length > 0) {
		report(
			`line ${types.join(', ')}: these types are gone; an imported image is an ImageSource of @ecopages/image-processor.`,
		);
	}
}
