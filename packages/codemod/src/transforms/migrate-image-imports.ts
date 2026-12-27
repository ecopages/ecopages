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

import type { API, FileInfo, ImportDeclaration, JSCodeshift } from 'jscodeshift';
import {
	findPluginCalls,
	makesImagePlugin,
	propertyValue,
	readImageCatalog,
	relativeSpecifier,
	type ImageCatalog,
} from './image-catalog.ts';
import { findImagesImports, IMAGES_MODULE } from './images-imports.ts';
import { readMdxProgram } from './mdx-code.ts';
import { isShadowed } from './shadowed-names.ts';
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

const COMPONENT_MODULE = /^@ecopages\/image-processor\/component\//;
const REMOVED_PROPS = ['layout', 'aspectRatio', 'unstyled', 'staticVariant'];
const SOURCE_FIELDS = new Set(['src', 'width', 'height', 'srcset']);
const REMOVED_TYPES = new Set([
	'ImageSpecifications',
	'ImageAttributes',
	'ImageVariant',
	'ImageSize',
	'ImageMap',
	'ImageProcessorConfig',
]);
/** The modules {@link REMOVED_TYPES} came from. */
const TYPE_MODULE = /^@ecopages\/image-processor(?:\/types)?$/;
/** A use of the removed `types` entry, or of a removed type through `import()`. */
const REMOVED_TYPE_REFERENCE = new RegExp(
	`@ecopages/image-processor/types|import\\(\\s*['"]@ecopages/image-processor['"]\\s*\\)\\.(?:${[...REMOVED_TYPES].join('|')})\\b`,
);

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
	/** Identifiers that have the name of an image and mean a parameter or variable. */
	shadowed: Set<unknown>;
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
	if (options.phase !== 'config') reportLeftovers(isMarkdown ? undefined : j, result, report);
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
	const images: Images = {
		names: new Set(),
		namespaces: new Map(),
		components: readComponents(code),
		shadowed: new Set(),
	};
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
 */
function migrateImports(code: Code, file: string, catalog: ImageCatalog, images: Images): void {
	const { j, root, pos, source, edits, report } = code;
	const declarations = findImagesImports(j, root).filter(({ type }) => type === 'ImportDeclaration');
	declarations.forEach((declaration) => {
		const node = declaration as unknown as ImportDeclaration;
		const quote = source.slice(pos.start(declaration), pos.end(declaration)).includes('"') ? '"' : "'";
		const imports: string[] = [];
		const left: string[] = [];
		const find = (name: string): string | undefined => {
			const found = catalog.lookup(name);
			if ('file' in found) return found.file;
			report(`${name} is left: ${found.problem}.`, lineOf(declaration));
			return undefined;
		};
		const add = (local: string, target: string): void => {
			const specifier = relativeSpecifier(file, target).replaceAll(quote, `\\${quote}`);
			imports.push(`import ${local} from ${quote}${specifier}${quote};`);
			images.names.add(local);
		};
		for (const specifier of node.specifiers ?? []) {
			const local = String(specifier.local?.name);
			if (specifier.type === 'ImportSpecifier') {
				const name = String(specifier.imported.name);
				const target = find(name);
				if (target) add(local, target);
				else left.push(name === local ? name : `${name} as ${local}`);
				continue;
			}
			const members = migrateNamespace(code, local, find, add);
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
 * Gives each member read of a namespace import a name of its own, and returns the names by member; `undefined`, with
 * nothing added, when the namespace is used in a way that does not show which images it needs or one has no file.
 */
function migrateNamespace(
	{ j, root, report }: Code,
	namespace: string,
	find: (name: string) => string | undefined,
	add: (local: string, target: string) => void,
): Map<string, string> | undefined {
	const members = new Set<string>();
	let isClear = true;
	root.find(j.Identifier, { name: namespace }).forEach((identifier) => {
		if (isShadowed(identifier, namespace)) return;
		const { node, parent } = identifier;
		const user = parent.node as NodeLike;
		if (!isRead(node as unknown as NodeLike, user)) return;
		if (isMemberExpression(user) && !user.computed) {
			members.add((user.property as NodeLike).name as string);
			return;
		}
		isClear = false;
		report(`${namespace} is left: import each image this needs by its file.`, lineOf(node));
	});
	if (!isClear) return undefined;
	const targets = [...members].flatMap((member) => {
		const target = find(member);
		return target === undefined ? [] : [[member, target] as const];
	});
	if (targets.length < members.size) return undefined;
	const taken = readNames(j, root);
	const locals = new Map<string, string>();
	for (const [member, target] of targets) {
		let local = member;
		for (let suffix = 2; taken.has(local); suffix += 1) local = `${member}${suffix}`;
		add(local, target);
		taken.add(local);
		locals.set(member, local);
	}
	return locals;
}

/** Every name a program declares or reads, without those of the properties it reads. */
function readNames(j: JSCodeshift, root: ReturnType<JSCodeshift>): Set<string> {
	const isProperty = (node: unknown, user: NodeLike) =>
		isMemberExpression(user) && user.property === node && !user.computed;
	const names = root.find(j.Identifier).paths();
	return new Set(names.filter(({ node, parent }) => !isProperty(node, parent.node)).map(({ node }) => node.name));
}

/** Whether `node` reads a property, with or without `?.`. */
function isMemberExpression({ type }: NodeLike): boolean {
	return type === 'MemberExpression' || type === 'OptionalMemberExpression';
}

/** The local name of the image an expression reads, or `undefined` for any other expression. */
function imageOf(node: unknown, images: Images): string | undefined {
	if (!isNode(node) || images.shadowed.has(node) || images.shadowed.has(node.object)) return undefined;
	if (node.type === 'Identifier') return images.names.has(node.name as string) ? (node.name as string) : undefined;
	if (!isMemberExpression(node) || node.computed || !isNode(node.object) || !isNode(node.property)) return undefined;
	return node.object.type === 'Identifier'
		? images.namespaces.get(node.object.name as string)?.get(node.property.name as string)
		: undefined;
}

/** Rewrites what a program does with its images: `EcoImage` elements and calls, and reads of the old shape. */
function migrateUses(code: Code, images: Images): void {
	const { j, root, pos } = code;
	const handled = new Set<unknown>();
	readShadowed(code, images);

	root.find(j.JSXOpeningElement).forEach(({ node }) => {
		const name = node.name.type === 'JSXIdentifier' ? node.name.name : undefined;
		if (!name || !images.components.has(name)) return;
		const attributes = (node.attributes ?? []) as unknown as NodeLike[];
		migrateProps(code, images, handled, {
			line: lineOf(node),
			props: attributes.map((attribute) => {
				const isSpread = attribute.type === 'JSXSpreadAttribute';
				const { value, name: attributeName } = attribute;
				return {
					node: attribute,
					name: !isSpread && isNode(attributeName) ? (attributeName.name as string) : undefined,
					spread: isSpread ? attribute.argument : undefined,
					value:
						isNode(value) && value.type === 'JSXExpressionContainer' ? value.expression : (value ?? true),
				};
			}),
			writeSrc: (image) => `src={${image}}`,
			remove: (first, last) => [removeWithSpace(code.source, pos, first, pos.end(last))],
		});
	});

	root.find(j.CallExpression).forEach(({ node }) => {
		const callee = node.callee;
		if (callee.type !== 'Identifier' || !images.components.has(callee.name)) return;
		const argument = node.arguments[0] as unknown;
		if (!isNode(argument) || argument.type !== 'ObjectExpression') return;
		migrateProps(code, images, handled, {
			line: lineOf(node),
			props: (argument.properties as NodeLike[]).map((property) => ({
				node: property,
				name: keyName(property),
				spread: property.type.startsWith('Spread') ? property.argument : undefined,
				value: property.value,
			})),
			writeSrc: (image) => `src: ${image}`,
			remove: (first, last) => removeProperty(code.source, pos, first, last),
		});
	});

	migrateReads(code, images, handled);
}

/**
 * Finds the parameters and variables that have the name of an image, which stay as they are, and reports those read as
 * an image of the old shape: a caller may pass one.
 */
function readShadowed({ j, root, report }: Code, images: Images): void {
	root.find(j.Identifier).forEach((identifier) => {
		const { node, parent } = identifier;
		const { name } = node;
		if (!(images.names.has(name) || images.namespaces.has(name)) || !isShadowed(identifier, name)) return;
		images.shadowed.add(node);
		if (parent.node.object === node && memberNameOf(parent.node) === 'attributes') {
			report(
				`${name} is a parameter or variable here, not the import, and is left. If it holds an image, that is now { src, width, height, srcset }.`,
				lineOf(node),
			);
		}
	});
}

/** The props of one use of `EcoImage`, as an element or a call. */
interface ImageUse {
	line: number | undefined;
	props: ReadonlyArray<{ node: NodeLike; name?: string; spread?: unknown; value: unknown }>;
	writeSrc: (image: string) => string;
	/** Removes the attributes or properties from `first` to `last`. */
	remove: (first: NodeLike, last: NodeLike) => Edit[];
}

/** Groups nodes, given in source order, that only space and commas part, so that each group is removed as one. */
function adjacentRuns(source: string, pos: Offsets, nodes: readonly NodeLike[]): Array<[NodeLike, NodeLike]> {
	const runs: Array<[NodeLike, NodeLike]> = [];
	for (const node of nodes) {
		const run = runs.at(-1);
		if (run && /^[\s,]*$/.test(source.slice(pos.end(run[1]), pos.start(node)))) run[1] = node;
		else runs.push([node, node]);
	}
	return runs;
}

/** Gives an `EcoImage` its image as `src`, removes the props that are gone, and reports what is left to a person. */
function migrateProps(
	{ source, pos, edits, report }: Code,
	images: Images,
	handled: Set<unknown>,
	{ line, props, writeSrc, remove }: ImageUse,
): void {
	const spreads = props.filter(({ spread }) => spread !== undefined);
	const imageProp = spreads.find(({ spread }) => imageOf(spread, images));
	const sources = props.filter(({ name }) => name === 'src');
	const isOverridden =
		imageProp !== undefined && sources.some((prop) => props.indexOf(prop) > props.indexOf(imageProp));
	if (imageProp && isOverridden) {
		handled.add(imageProp.spread);
		report('src comes after the image and replaces it: keep one of the two.', line);
	} else if (imageProp) {
		handled.add(imageProp.spread);
		const text = writeSrc(imageOf(imageProp.spread, images)!);
		edits.push({ start: pos.start(imageProp.node), end: pos.end(imageProp.node), text });
	} else if (sources.length === 0) {
		report('pass the image to EcoImage as src={...} in place of the spread.', line);
	}
	if (imageProp ? spreads.length > 1 : sources.length > 0 && spreads.length > 0) {
		report(
			'another spread is left on this EcoImage: it must hold no image, layout, aspectRatio, unstyled or staticVariant.',
			line,
		);
	}
	const values = new Map(props.flatMap(({ name, value }) => (name === undefined ? [] : [[name, value] as const])));
	const isReplaced = imageProp !== undefined && !isOverridden;
	const isGone = (name = '') => REMOVED_PROPS.includes(name) || (isReplaced && name === 'src');
	const gone = props.filter(({ name }) => isGone(name)).map(({ node }) => node);
	edits.push(...adjacentRuns(source, pos, gone).flatMap(([first, last]) => remove(first, last)));
	if (!values.has('alt') && spreads.length <= 1) {
		report('EcoImage needs alt; write alt="" for an image that is only decoration.', line);
	}
	const isMigrated = spreads.length === 0 && sources.length > 0;
	reportStyles(values, isMigrated, report, line);
}

type VisitedPath = { node: unknown; parent: { node: NodeLike; parent?: { node: NodeLike } } };

/** The name of the property a member expression reads, unless it is computed. */
function memberNameOf(node: NodeLike | undefined): string | undefined {
	return node && isMemberExpression(node) && !node.computed && isNode(node.property)
		? (node.property.name as string)
		: undefined;
}

/** Whether `node` stands for a value here, not for the name of a key, a member, an attribute, an import or an export. */
function isRead(node: NodeLike, parent: NodeLike): boolean {
	if (parent.key === node && !parent.computed && !parent.shorthand) return false;
	if (isMemberExpression(parent)) return Boolean(parent.computed) || parent.property !== node;
	if (parent.type === 'JSXAttribute') return parent.name !== node;
	if (parent.type === 'ExportSpecifier') return parent.local === node;
	if (parent.type === 'ExportDefaultDeclaration') return parent.declaration === node;
	return !/^Import|^Export/.test(parent.type);
}

/** Rewrites `image.attributes.src` to `image.src`, and reports every use of an image whose shape has changed. */
function migrateReads(code: Code, images: Images, handled: ReadonlySet<unknown>): void {
	const { j, root, pos, edits, report } = code;
	const visit = (nodePath: VisitedPath) => {
		const node = nodePath.node as NodeLike;
		const image = imageOf(node, images);
		if (!image || handled.has(node)) return;
		const parent = nodePath.parent.node;
		if (!isRead(node, parent)) return;
		const field = memberNameOf(parent);
		if (field === 'attributes') {
			edits.push({ start: pos.start(parent), end: pos.end(parent), text: image });
			reportAttributesRead(image, parent, nodePath.parent.parent?.node, report);
			return;
		}
		if (isMemberExpression(node)) edits.push({ start: pos.start(node), end: pos.end(node), text: image });
		if (field === undefined) {
			report(
				`${image} is passed on here. It is now { src, width, height, srcset }; give it to EcoImage as src.`,
				lineOf(node) ?? lineOf(parent),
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
	if (reader && isMemberExpression(reader) && reader.object === attributes) {
		reportGoneField(image, memberNameOf(reader), report, line);
	} else if (reader && /^(?:JSX)?Spread/.test(reader.type)) {
		report(
			`{...${image}} gives src, width, height and srcset. For lazy loading and sizes, use EcoImage, or imageAttributes(${image}, { alt }), both from the @ecopages/image-processor/component entry of your renderer.`,
			line,
		);
	}
}

function reportGoneField(image: string, field: string | undefined, report: Report, line: number | undefined): void {
	if (field === undefined || SOURCE_FIELDS.has(field)) return;
	report(`${image}.${field} is gone: an image has src, width, height and srcset.`, line);
}

/** The CSS that stands for the props an `EcoImage` had, and which its old styles wrote. */
function stylesOf(values: ReadonlyMap<string, unknown>): Set<string> {
	const styles = new Set<string>();
	const layout = stringValue(values.get('layout'));
	const height = numberValue(values.get('height'));
	const ratio = stringValue(values.get('aspectRatio'));
	if (layout === 'full-width') styles.add('width: 100%');
	if (layout === 'fixed') styles.add('max-width: none');
	if (layout === 'full-width' && height !== undefined) styles.add(`height: ${height}px`).add('object-fit: cover');
	if (ratio) styles.add(`aspect-ratio: ${ratio}`).add('object-fit: cover');
	if (values.has('width') && values.has('height')) styles.add('object-fit: cover');
	return styles;
}

/**
 * Says which CSS stands for the props an `EcoImage` had.
 *
 * @param isMigrated - Whether it already takes its image as `src`, so a width with a height is meant as in plain HTML.
 */
function reportStyles(
	values: ReadonlyMap<string, unknown>,
	isMigrated: boolean,
	report: Report,
	line: number | undefined,
): void {
	const variant = values.get('staticVariant');
	if (variant !== undefined) {
		report(
			`staticVariant${describe(variant)} is gone: set width, or sizes, to the size the image has on the page.`,
			line,
		);
	}
	const isPlain = isMigrated && !REMOVED_PROPS.some((name) => values.has(name));
	if (values.has('unstyled') || isPlain) return;
	const styles = [...stylesOf(values)];
	if (styles.length > 0) {
		const isOnlyCropped = styles.length === 1 && styles[0] === 'object-fit: cover';
		const hint = isOnlyCropped ? ', or drop width or height to show it whole' : '';
		report(`EcoImage writes no styles: give this image the CSS { ${styles.join('; ')} }${hint}.`, line);
	} else if (values.has('layout') && stringValue(values.get('layout')) === undefined) {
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

/**
 * Removes the text from an attribute or property to `end`, with the space around it that nothing else needs.
 *
 * @param end - Where the removed text ends: past the last node of the run, and a comma that goes with it.
 * @remarks
 * A line break before it stays when code follows on its line, since that line may come after a `//` comment.
 */
function removeWithSpace(source: string, pos: Offsets, node: NodeLike, end = pos.end(node)): Edit {
	const start = pos.start(node);
	const space = /\s*$/.exec(source.slice(0, start))?.[0] ?? '';
	const after = /^[ \t]*/.exec(source.slice(end))?.[0].length ?? 0;
	const isFollowed = !/^(?:\r?\n|\/\/|$)/.test(source.slice(end + after));
	if (space.includes('\n') && isFollowed) return { start, end: end + after, text: '' };
	return { start: start - space.length, end, text: '' };
}

/** A token of the parsed source; comments are among them. */
type Token = NodeLike & { value?: unknown };

/**
 * Removes the properties of an object from `first` to `last`, with the comma after them.
 *
 * @remarks
 * A comment between them and the comma stays, so the comma is found among the tokens and removed on its own.
 */
function removeProperty(source: string, pos: Offsets, first: NodeLike, last: NodeLike): Edit[] {
	const { tokens, end } = last.loc as unknown as { tokens: Token[]; end: { token: number } };
	let index = end.token;
	while (String(tokens[index]?.type).startsWith('Comment')) index += 1;
	const comma = tokens[index]?.value === ',' ? tokens[index] : undefined;
	if (!comma) return [removeWithSpace(source, pos, first, pos.end(last))];
	if (index === end.token) return [removeWithSpace(source, pos, first, pos.end(comma))];
	return [
		removeWithSpace(source, pos, first, pos.end(last)),
		{ start: pos.start(comma), end: pos.end(comma), text: '' },
	];
}

/** Migrates the front matter and the code of a Markdown or MDX file; its code blocks are reported with the leftovers. */
function migrateMarkdown(
	j: JSCodeshift,
	source: string,
	file: string,
	catalog: () => ImageCatalog,
	report: Report,
): string {
	const edits = migrateFrontMatter(source, file, catalog, report);
	if (!source.includes(IMAGES_MODULE) && !source.includes('@ecopages/image-processor/component/')) {
		return applyEdits(source, edits);
	}
	const parses = (text: string) => {
		try {
			readCode(j, text, () => {});
			return true;
		} catch {
			return false;
		}
	};
	const program = readMdxProgram(source, parses, (text) => readImportedNames(readCode(j, text, () => {})));
	const code = readCode(j, program.source, (message, line) =>
		report(message, line === undefined ? undefined : program.toFileLine(line)),
	);
	const images: Images = {
		names: new Set(),
		namespaces: new Map(),
		components: readComponents(code),
		shadowed: new Set(),
	};
	migrateImports(code, file, catalog(), images);
	migrateUses(code, images);
	return applyEdits(source, [...edits, ...program.toFileEdits(code.edits)]);
}

/** The local names a program imports from `ecopages:images`. */
function readImportedNames({ j, root }: Code): string[] {
	return findImagesImports(j, root)
		.filter(({ type }) => type === 'ImportDeclaration')
		.flatMap((node) => (node as unknown as ImportDeclaration).specifiers ?? [])
		.map((specifier) => String(specifier.local?.name));
}

/** The pattern of the names `ecopages:images` gave. */
const OLD_NAME = '[a-z][A-Za-z0-9]*(?:Jpe?g|Png|Webp|Avif|Gif|Tiff)';

/**
 * Turns each front matter value that is the old name of an image into the path of its file, and reports the names in a
 * list or a nested field, since a collection takes images only from its own fields.
 */
function migrateFrontMatter(source: string, file: string, catalog: () => ImageCatalog, report: Report): Edit[] {
	const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(source)?.[1];
	if (block === undefined) return [];
	const edits: Edit[] = [];
	const field = new RegExp(`^([\\w-]+):[ \\t]*((['"]?)(${OLD_NAME})\\3)[ \\t]*\\r?$`);
	let start = source.indexOf(block);
	for (const [index, text] of block.split('\n').entries()) {
		const line = index + 2;
		const lineStart = start;
		start += text.length + 1;
		const [, key, value, , name] = field.exec(text) ?? [];
		if (key === undefined || value === undefined || name === undefined) {
			const names = (text.match(new RegExp(`\\b${OLD_NAME}\\b`, 'g')) ?? []).filter((word) =>
				catalog().has(word),
			);
			if (names.length > 0) {
				report(
					`${names.join(', ')} is left: a collection takes an image from a field of its own, not from a list or a nested field.`,
					line,
				);
			}
			continue;
		}
		const found = catalog().lookup(name);
		if ('problem' in found) {
			report(`${name} is left: ${found.problem}.`, line);
			continue;
		}
		const valueStart = lineStart + text.lastIndexOf(value);
		const specifier = relativeSpecifier(file, found.file);
		edits.push({
			start: valueStart,
			end: valueStart + value.length,
			text: /^[\w./@+-]+$/.test(specifier) ? specifier : JSON.stringify(specifier),
		});
		report(
			`"${key}" is now a path: add images: ['${key}'] to the collection, and let its schema take a string.`,
			line,
		);
	}
	return edits;
}

/** Reduces the options of the image Processor to `widths`, `quality` and `format`. */
function migrateConfig(j: JSCodeshift, source: string, report: Report): string {
	if (!makesImagePlugin(source)) return source;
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
		reportDroppedKeys(code, argument);
		for (const { name } of valueIdentifiers(j, j(argument as never))) removed.add(name);
	}
	const result = applyEdits(source, code.edits);
	return result === source ? source : removeUnused(j, result, removed, report);
}

/** Reports what stands beside `options` in the argument of `imageProcessorPlugin()`, which the rewrite drops. */
function reportDroppedKeys({ pos, source, report }: Code, argument: NodeLike): void {
	for (const property of argument.properties as NodeLike[]) {
		const name = keyName(property);
		if (name === 'options') continue;
		report(
			`${name ?? source.slice(pos.start(property), pos.end(property))} is gone from imageProcessorPlugin(), which takes { widths, quality, format }.`,
			lineOf(property),
		);
	}
}

/** The identifiers under `scope` that stand for a binding: all but the keys of objects and the names of members. */
function valueIdentifiers(j: JSCodeshift, scope: ReturnType<JSCodeshift>): Array<{ name: string }> {
	return scope
		.find(j.Identifier)
		.paths()
		.filter(({ node, parent }) => {
			const user = parent.node as NodeLike;
			if (user.computed) return true;
			if (/MemberExpression$/.test(user.type)) return user.property !== node;
			return user.key !== node || user.shorthand === true;
		})
		.map(({ node }) => node);
}

/** The local names a program imports from `node:path` and `node:url`, whose calls only build a path. */
function readPathHelpers({ j, root }: Code): Set<string> {
	return new Set(
		root
			.find(j.ImportDeclaration)
			.nodes()
			.filter((node) => /^(?:node:)?(?:path|url)$/.test(String(node.source.value)))
			.flatMap((node) => (node.specifiers ?? []).map((specifier) => String(specifier.local?.name))),
	);
}

/** Whether evaluating `expression` may do more than build a path: it calls something other than a path helper. */
function runsCode({ j }: Code, expression: unknown, helpers: ReadonlySet<string>): boolean {
	const isHelper = (callee: NodeLike): boolean => {
		if (callee.type === 'Identifier') return callee.name === 'URL' || helpers.has(callee.name as string);
		if (callee.type !== 'MemberExpression' || !isNode(callee.object)) return false;
		const object = String(callee.object.name);
		if (object === 'process') return isNode(callee.property) && callee.property.name === 'cwd';
		return helpers.has(object);
	};
	const scope = j(j.expressionStatement(expression as never));
	const calls = [...scope.find(j.CallExpression).nodes(), ...scope.find(j.NewExpression).nodes()];
	return (
		calls.some((call) => !isHelper(call.callee as unknown as NodeLike)) ||
		scope.find(j.TaggedTemplateExpression).size() > 0
	);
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
	reportGoneOptions(options, textOf, report);
	return kept.length > 0 ? `{ ${kept.join(', ')} }` : '';
}

/** Says what stands for each old option that has no place in the new ones. */
function reportGoneOptions(options: NodeLike, textOf: (node: NodeLike) => string, report: Report): void {
	const replacements: Record<string, string> = {
		outputDir: 'the images go to assets/images in the client output',
		acceptedFormats: 'every AVIF, GIF, JPEG, PNG, TIFF and WebP file can be imported',
		cacheEnabled: 'encoded images are always kept between builds',
	};
	for (const property of options.properties as NodeLike[]) {
		const name = keyName(property);
		const value = isNode(property.value) ? property.value : undefined;
		if (name === 'publicPath' && value && !stringValue(value)?.match(/^\/(?!\/)/)) {
			report(
				`publicPath ${textOf(value)} is gone: images are served by the app, at /assets/images under its base path. For another host, rewrite src and srcset of the image before you pass it to EcoImage.`,
				lineOf(property),
			);
		} else if (name !== undefined && Object.hasOwn(replacements, name)) {
			report(`${name} is gone: ${replacements[name]}.`, lineOf(property));
		}
	}
}

/** Removes a node as {@link removeNode} does, and one of the two blank lines its line stood between. */
function removeWithBlankLine(source: string, pos: Offsets, node: NodeLike): Edit {
	const edit = removeNode(source, pos, node);
	const before = source.slice(0, edit.start);
	const blankAfter = /^[ \t]*\r?\n/.exec(source.slice(edit.end))?.[0];
	const tookLine = source[edit.end - 1] === '\n';
	const followsBlank = before === '' || /(?:^|\n)[ \t]*\r?\n$/.test(before);
	return tookLine && followsBlank && blankAfter ? { ...edit, end: edit.end + blankAfter.length } : edit;
}

/**
 * Removes the imports and constants among `names` that nothing reads any more.
 *
 * @remarks
 * An exported constant stays: another file may import it. So does one whose value runs code, which is reported.
 */
function removeUnused(j: JSCodeshift, source: string, names: ReadonlySet<string>, report: Report): string {
	let result = source;
	for (let hasChanged = true; hasChanged;) {
		hasChanged = false;
		const code = readCode(j, result, () => {});
		const uses = (name: string) => code.root.find(j.Identifier, { name }).length;
		const unused: NodeLike[] = [];
		const helpers = readPathHelpers(code);
		code.root.find(j.ImportDeclaration).forEach(({ node }) => {
			const locals = (node.specifiers ?? []).map((specifier) => String(specifier.local?.name));
			if (locals.length > 0 && locals.every((name) => names.has(name) && uses(name) === 1))
				unused.push(node as never);
		});
		code.root.find(j.VariableDeclaration).forEach(({ node, parent }) => {
			if (parent.node.type === 'ExportNamedDeclaration') return;
			const [declarator] = node.declarations;
			if (node.declarations.length !== 1 || declarator?.type !== 'VariableDeclarator') return;
			const { id } = declarator;
			if (id.type !== 'Identifier' || !names.has(id.name) || uses(id.name) !== 1) return;
			if (!runsCode(code, declarator.init, helpers)) unused.push(node as never);
			else
				report(
					`${id.name} was only read by the old options and is left, since its value runs code: remove it if nothing needs that.`,
				);
		});
		const [first] = unused;
		if (!first) break;
		result = applyEdits(result, [removeWithBlankLine(result, code.pos, first)]);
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

/**
 * The lines where `source` imports or re-exports a removed type, or reads one of a namespace import. `export * as`
 * names no type.
 */
function removedTypeLines(j: JSCodeshift, source: string): Array<number | undefined> {
	const root = j(source, parseOptions());
	const declarations = [
		...root.find(j.ImportDeclaration).nodes(),
		...root.find(j.ExportNamedDeclaration).nodes(),
	] as unknown as NodeLike[];
	const namespaces = new Set<unknown>();
	const lines: Array<number | undefined> = [];
	for (const declaration of declarations) {
		const module = stringValue(declaration.source);
		if (module === undefined || !TYPE_MODULE.test(module)) continue;
		for (const specifier of declaration.specifiers as NodeLike[]) {
			const name = ((specifier.imported ?? specifier.local) as NodeLike | undefined)?.name;
			if (specifier.type === 'ImportNamespaceSpecifier') namespaces.add(name);
			else if (REMOVED_TYPES.has(name as string)) lines.push(lineOf(specifier));
		}
	}
	root.find(j.TSQualifiedName).forEach(({ node }) => {
		const { left, right } = node as unknown as { left: NodeLike; right: NodeLike };
		if (namespaces.has(left.name) && REMOVED_TYPES.has(right.name as string)) lines.push(lineOf(node));
	});
	return lines;
}

/** Reports what is left of the removed module and types; `j` reads the imports of a module, and Markdown has none. */
function reportLeftovers(j: JSCodeshift | undefined, source: string, report: Report): void {
	const linesOf = (pattern: RegExp) =>
		source.split('\n').flatMap((text, index) => (pattern.test(text) ? [index + 1] : []));
	const module = linesOf(/ecopages:images/);
	if (module.length > 0) report(`line ${module.join(', ')}: ecopages:images is gone; import the file of each image.`);
	if (!source.includes('@ecopages/image-processor')) return;
	const imported = j ? removedTypeLines(j, source) : [];
	const types = [...new Set([...linesOf(REMOVED_TYPE_REFERENCE), ...imported])];
	if (types.length > 0) {
		report(
			`line ${types.join(', ')}: these types are gone; an imported image is an ImageSource of @ecopages/image-processor.`,
		);
	}
}
