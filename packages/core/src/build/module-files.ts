import { path } from '@ecopages/file-system/path';
import {
	findWorkerUrls,
	isImportMetaProperty,
	isIdentifier,
	isNode,
	readLiteralString,
	unwrap,
	type AstNode,
} from './worker-urls.ts';

/** A path a module builds from its own location. */
export type ModuleFilePath = {
	/**
	 * `url` is `new URL('<relative literal>', import.meta.url)`, which a build can point at a copy of the file. `path`
	 * is any other form: a path joined to `import.meta.dirname`, or a URL that is only partly a literal.
	 */
	kind: 'url' | 'path';
	/** The literal part, relative to the module's folder: the whole path, or the folder a computed part follows. */
	literal: string;
	/** The query and hash of a `url`, as written. */
	suffix?: string;
	/** Whether a part of the path is only known when the code runs. */
	computed: boolean;
	/** Whether it is an argument of a file system read, such as `readFileSync(...)`. */
	read: boolean;
	start: number;
	end: number;
};

/** Tells whether source text can hold a {@link ModuleFilePath}, before it is parsed. */
export const MODULE_LOCATION_PATTERN = /\bimport\.meta\.(?:url|dirname|filename)\b/;

/** The `node:fs` functions that read what a path names, without the `Sync` some end in. */
const FILE_READS = new Set([
	'access',
	'copyFile',
	'cp',
	'createReadStream',
	'exists',
	'lstat',
	'open',
	'openAsBlob',
	'opendir',
	'readFile',
	'readdir',
	'stat',
]);

function calleeName(node: AstNode): string | undefined {
	const callee = unwrap(node.callee);
	if (!isNode(callee)) return undefined;
	const name = callee.type === 'MemberExpression' && !callee.computed ? callee.property : callee;
	return isNode(name) && name.type === 'Identifier' ? String(name.name) : undefined;
}

/** Whether `text`, the start of a URL, is relative to its base's folder: no scheme, not root-relative, not empty. */
function isRelativeUrl(text: string): boolean {
	return /^[^/\\?#]/u.test(text) && !/^[a-z][a-z\d+.-]*:/iu.test(text);
}

/** The literal texts and the computed values a string expression concatenates, in order. */
function readPieces(value: unknown): unknown[] {
	const node = unwrap(value);
	if (!isNode(node)) return [node];
	const literal = readLiteralString(node);
	if (literal !== undefined) return [literal];
	if (node.type === 'BinaryExpression' && node.operator === '+') {
		return [...readPieces(node.left), ...readPieces(node.right)];
	}
	if (node.type !== 'TemplateLiteral') return [node];
	const quasis = node.quasis as Array<{ value: { cooked: string | null } }>;
	return quasis
		.flatMap((quasi, index) => [
			quasi.value.cooked ?? '',
			...(node.expressions as unknown[]).slice(index, index + 1),
		])
		.filter((piece) => piece !== '');
}

/** The literal text `pieces` start with, and whether that is all of them. */
function readLeadingText(pieces: readonly unknown[]): { text: string; complete: boolean } {
	const computed = pieces.findIndex((piece) => typeof piece !== 'string');
	const literals = computed === -1 ? pieces : pieces.slice(0, computed);
	return { text: literals.join(''), complete: computed === -1 };
}

/** The path the leading texts name, cut back to a folder when a computed part follows. */
function joinTexts(texts: ReadonlyArray<{ text: string; complete: boolean }>): { literal: string; computed: boolean } {
	const parts: string[] = [];
	for (const { text, complete } of texts) {
		parts.push(complete ? text : text.slice(0, text.lastIndexOf('/') + 1));
		if (!complete) return { literal: path.join('.', ...parts), computed: true };
	}
	return { literal: path.join('.', ...parts), computed: false };
}

type Visit = (node: AstNode, read: boolean) => void;

function visitNodes(value: unknown, read: boolean, visit: Visit): void {
	if (Array.isArray(value)) {
		for (const child of value) visitNodes(child, read, visit);
		return;
	}
	if (!isNode(value)) return;
	visit(value, read);
	const reads = value.type === 'CallExpression' && FILE_READS.has((calleeName(value) ?? '').replace(/Sync$/u, ''));
	for (const [key, child] of Object.entries(value)) {
		if (key !== 'type' && typeof child === 'object')
			visitNodes(child, read || (reads && key === 'arguments'), visit);
	}
}

/** The expressions of a program that name the module's own file and its folder, bound names included. */
function createLocationReader(program: unknown) {
	const fileNames = new Set<string>();
	const folderNames = new Set<string>();
	const isBoundTo = (names: ReadonlySet<string>, node: unknown) =>
		isNode(node) && node.type === 'Identifier' && names.has(String(node.name));
	const firstArgument = (node: unknown, callee: string) =>
		isNode(node) && node.type === 'CallExpression' && calleeName(node) === callee
			? (node.arguments as unknown[])[0]
			: undefined;
	const isFile = (value: unknown): boolean => {
		const node = unwrap(value);
		return (
			isImportMetaProperty(node, 'filename') ||
			isBoundTo(fileNames, node) ||
			isImportMetaProperty(firstArgument(node, 'fileURLToPath'), 'url')
		);
	};
	const isFolder = (value: unknown): boolean => {
		const node = unwrap(value);
		return (
			isImportMetaProperty(node, 'dirname') ||
			isBoundTo(folderNames, node) ||
			isFile(firstArgument(node, 'dirname'))
		);
	};
	visitNodes(program, false, (node) => {
		if (node.type !== 'VariableDeclarator' || !isNode(node.id) || node.id.type !== 'Identifier') return;
		if (isFile(node.init)) fileNames.add(String(node.id.name));
		else if (isFolder(node.init)) folderNames.add(String(node.id.name));
	});
	return { isFolder };
}

/** What a `new URL(..., import.meta.url)` names, or `undefined` for one that is not relative to the module. */
function readModuleUrl(node: AstNode): Omit<ModuleFilePath, 'read' | 'start' | 'end'> | undefined {
	const [url, base] = node.arguments as unknown[];
	if (!isImportMetaProperty(base, 'url')) return undefined;
	const leading = readLeadingText(readPieces(url));
	const { text, complete } = leading;
	if (text === '' ? complete : !isRelativeUrl(text)) return undefined;
	if (!complete) return { kind: 'path', ...joinTexts([leading]) };
	const [literal = '', suffix = ''] = /^([^?#]*)(.*)$/su.exec(text)?.slice(1) ?? [];
	return { kind: 'url', literal, suffix, computed: false };
}

/** What `join(<folder>, ...)` or `resolve(<folder>, ...)` names; a later absolute part makes `resolve` leave the folder. */
function readJoinedPath(node: AstNode): Omit<ModuleFilePath, 'read' | 'start' | 'end'> | undefined {
	const texts = (node.arguments as unknown[]).slice(1).map((part) => readLeadingText(readPieces(part)));
	if (texts.length === 0) return undefined;
	if (calleeName(node) === 'resolve' && texts.some(({ text }) => text.startsWith('/'))) return undefined;
	return { kind: 'path', ...joinTexts(texts) };
}

/**
 * Lists the paths `program` builds from its own location, in source order, without the URLs of Workers.
 *
 * @remarks
 * A path is joined to the module's folder by `join()`, `resolve()`, a template literal or `+`. The folder is
 * `import.meta.dirname`, `dirname()` of the module's file, or a name bound to either. A path held in any other variable
 * is not followed. Names are compared without their scope, so a parameter that shares the name counts as the folder.
 */
export function findModuleFilePaths(program: unknown, code: string): ModuleFilePath[] {
	const workers = findWorkerUrls(program, code).map(({ expression }) => expression.start);
	const { isFolder } = createLocationReader(program);
	/** The left operands of each `+`, which the whole expression reports. */
	const concatenated = new Set<unknown>();

	/** What a template literal or a `+` that starts with the module's folder names. */
	const readConcatenation = (node: AstNode) => {
		if (node.type === 'BinaryExpression') concatenated.add(unwrap(node.left));
		if (concatenated.has(node)) return undefined;
		const [folder, ...rest] = readPieces(node);
		const leading = readLeadingText(rest);
		if (!isFolder(folder) || !(leading.text.startsWith('/') || (leading.text === '' && !leading.complete)))
			return undefined;
		return { kind: 'path' as const, ...joinTexts([leading]) };
	};
	const readPath = (node: AstNode) => {
		if (node.type === 'TemplateLiteral' || (node.type === 'BinaryExpression' && node.operator === '+')) {
			return readConcatenation(node);
		}
		if (node.type === 'NewExpression' && isIdentifier(node.callee, 'URL') && !workers.includes(node.start)) {
			return readModuleUrl(node);
		}
		const joins = node.type === 'CallExpression' && ['join', 'resolve'].includes(calleeName(node) ?? '');
		return joins && isFolder((node.arguments as unknown[])[0]) ? readJoinedPath(node) : undefined;
	};

	const found: ModuleFilePath[] = [];
	visitNodes(program, false, (node, read) => {
		const named = readPath(node);
		if (named) found.push({ ...named, read, start: node.start, end: node.end });
	});
	return found.sort((left, right) => left.start - right.start);
}
