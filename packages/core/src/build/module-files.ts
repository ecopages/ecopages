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
	/** Whether a part of the path is only known when the code runs. */
	computed: boolean;
	/** Whether it is an argument of a file system read, such as `readFileSync(...)`. */
	read: boolean;
	start: number;
	end: number;
};

/** Tells whether source text can hold a {@link ModuleFilePath}, before it is parsed. */
export const MODULE_LOCATION_PATTERN = /\bimport\.meta\.(?:url|dirname)\b/;

const FILE_READ = /^(?:read|open|access|exists|l?stat|createReadStream|cp|copy)/u;

function calleeName(node: AstNode): string | undefined {
	const callee = unwrap(node.callee);
	if (!isNode(callee)) return undefined;
	const name = callee.type === 'MemberExpression' && !callee.computed ? callee.property : callee;
	return isNode(name) && name.type === 'Identifier' ? String(name.name) : undefined;
}

function isRelative(specifier: string): boolean {
	return specifier.startsWith('./') || specifier.startsWith('../');
}

/** The literal text a path expression starts with, and whether that is all of it. */
function readLeadingLiteral(value: unknown): { text: string; complete: boolean } {
	const node = unwrap(value);
	if (!isNode(node)) return { text: '', complete: false };
	const literal = readLiteralString(node);
	if (literal !== undefined) return { text: literal, complete: true };
	if (node.type === 'TemplateLiteral') {
		const [first] = node.quasis as Array<{ value: { cooked: string | null } }>;
		return { text: first?.value.cooked ?? '', complete: false };
	}
	if (node.type === 'BinaryExpression' && node.operator === '+') {
		return { text: readLeadingLiteral(node.left).text, complete: false };
	}
	return { text: '', complete: false };
}

/** The path the leading literal parts of `values` name, cut back to a folder when a computed part follows. */
function joinLiterals(values: readonly unknown[]): { literal: string; computed: boolean } {
	const parts: string[] = [];
	for (const value of values) {
		const { text, complete } = readLeadingLiteral(value);
		if (complete) {
			parts.push(text);
			continue;
		}
		parts.push(text.slice(0, text.lastIndexOf('/') + 1));
		return { literal: path.join('.', ...parts), computed: true };
	}
	return { literal: path.join('.', ...parts), computed: false };
}

/** Whether `value` is the module's folder: `import.meta.dirname` or `dirname(fileURLToPath(import.meta.url))`. */
function isModuleFolder(value: unknown): boolean {
	const node = unwrap(value);
	if (isImportMetaProperty(node, 'dirname')) return true;
	if (!isNode(node) || node.type !== 'CallExpression' || calleeName(node) !== 'dirname') return false;
	const inner = unwrap((node.arguments as unknown[])[0]);
	return (
		isNode(inner) &&
		inner.type === 'CallExpression' &&
		calleeName(inner) === 'fileURLToPath' &&
		isImportMetaProperty((inner.arguments as unknown[])[0], 'url')
	);
}

function visitNodes(value: unknown, read: boolean, visit: (node: AstNode, read: boolean) => void): void {
	if (Array.isArray(value)) {
		for (const child of value) visitNodes(child, read, visit);
		return;
	}
	if (!isNode(value)) return;
	visit(value, read);
	const reads = value.type === 'CallExpression' && FILE_READ.test(calleeName(value) ?? '');
	for (const [key, child] of Object.entries(value)) {
		if (key !== 'type' && typeof child === 'object')
			visitNodes(child, read || (reads && key === 'arguments'), visit);
	}
}

/**
 * Lists the paths `program` builds from its own location, in source order, without the URLs of Workers.
 *
 * @remarks
 * A name bound to the module's folder, such as `const __dirname = dirname(fileURLToPath(import.meta.url))`, counts
 * as the folder. A path held in any other variable is not followed.
 */
export function findModuleFilePaths(program: unknown, code: string): ModuleFilePath[] {
	const workers = findWorkerUrls(program, code).map(({ expression }) => expression.start);
	const folderNames = new Set<string>();
	visitNodes(program, false, (node) => {
		if (node.type !== 'VariableDeclarator' || !isNode(node.id) || node.id.type !== 'Identifier') return;
		if (isModuleFolder(node.init)) folderNames.add(String(node.id.name));
	});
	const isFolder = (value: unknown) => {
		const node = unwrap(value);
		return isModuleFolder(node) || [...folderNames].some((name) => isIdentifier(node, name));
	};

	const found: ModuleFilePath[] = [];
	visitNodes(program, false, (node, read) => {
		const span = { read, start: node.start, end: node.end };
		if (node.type === 'NewExpression' && isIdentifier(node.callee, 'URL')) {
			const [url, base] = node.arguments as unknown[];
			if (!isImportMetaProperty(base, 'url') || workers.includes(node.start)) return;
			const { text, complete } = readLeadingLiteral(url);
			if (complete && isRelative(text)) found.push({ kind: 'url', literal: text, computed: false, ...span });
			if (!complete) found.push({ kind: 'path', ...joinLiterals([url]), ...span });
			return;
		}
		if (node.type !== 'CallExpression' || !['join', 'resolve'].includes(calleeName(node) ?? '')) return;
		const [folder, ...parts] = node.arguments as unknown[];
		if (isFolder(folder) && parts.length > 0) found.push({ kind: 'path', ...joinLiterals(parts), ...span });
	});
	return found.sort((left, right) => left.start - right.start);
}
