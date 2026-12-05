import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { parseSync } from 'oxc-parser';

export const REPO_ROOT = fileSystem.realpath(path.fromFileUrl(new URL('../../../../', import.meta.url)));

/**
 * Directories whose non-test modules run in the browser. A module here that holds top-level state is a Browser
 * Runtime module.
 */
const BROWSER_SOURCE_DIRECTORIES = [
	'packages/core/src/client',
	'packages/core/src/hmr/client',
	'packages/core/src/router/client',
	'packages/browser-router/src/client',
	'packages/react-router/src',
	'packages/integrations/react/src/hydration/browser',
	'packages/integrations/react/src/hmr/refresh',
	'packages/integrations/react/src/content',
	'packages/dev-toolbar/src/runtime',
];

/**
 * Browser Runtime modules that only the development vendor graph loads, so the production browser build never
 * contains them.
 */
const DEVELOPMENT_ONLY_BROWSER_RUNTIME_MODULES = [
	'packages/integrations/react/src/hydration/browser/page-hydration-hmr.ts',
	'packages/integrations/react/src/hydration/browser/page-root-failure.ts',
	'packages/integrations/react/src/hydration/browser/server-document.ts',
	'packages/integrations/react/src/hmr/refresh/refresh-session.ts',
	'packages/dev-toolbar/src/runtime/navigation-events.ts',
	'packages/dev-toolbar/src/runtime/navigation-telemetry.ts',
].map((file) => path.join(REPO_ROOT, file));

function isSourceFile(file: string): boolean {
	return /\.tsx?$/u.test(file) && !/\.(test|test-support|harness)\.|\.d\.ts$/u.test(file);
}

function listSourceFiles(directory: string): string[] {
	return fileSystem
		.readdir(directory, { recursive: true })
		.filter((entry) => entry.isFile && isSourceFile(entry.name))
		.map((entry) => path.join(directory, entry.name));
}

type AstNode = { type: string; [key: string]: unknown };

const PURE_CONSTRUCTORS = new Set(['Map', 'Set', 'WeakMap', 'WeakSet']);

/** Nodes whose evaluation only produces a value. */
const VALUE_NODE_TYPES = new Set(['Literal', 'Identifier', 'FunctionExpression', 'ArrowFunctionExpression']);

const PURE_UNARY_OPERATORS = new Set(['!', '-', '+', 'void', 'typeof']);

function isNode(value: unknown): value is AstNode {
	return typeof value === 'object' && value !== null && typeof (value as { type?: unknown }).type === 'string';
}

function nodes(value: unknown): AstNode[] {
	return Array.isArray(value) ? value.filter(isNode) : [];
}

function isPureClass(node: AstNode, source: string): boolean {
	const body = node.body;
	return (
		isNode(body) &&
		nodes(body.body).every(
			(member) =>
				member.type !== 'StaticBlock' &&
				(member.type !== 'PropertyDefinition' ||
					member.static !== true ||
					isPureInitializer(member.value, source)),
		)
	);
}

/**
 * The name a call goes through: `f`, `x.f` and the `(0, x.f)` the bundler writes for an imported function.
 */
function calleeName(callee: unknown): string | undefined {
	if (!isNode(callee)) return undefined;
	if (callee.type === 'Identifier') return String(callee.name);
	if (callee.type === 'MemberExpression' && isNode(callee.property)) return String(callee.property.name);
	if (callee.type === 'ParenthesizedExpression') return calleeName(callee.expression);
	if (callee.type === 'SequenceExpression') return calleeName(nodes(callee.expressions).at(-1));
	return undefined;
}

/**
 * Whether `call` is the CommonJS interop the bundler wraps in a `@__PURE__` annotation: `toESM(requireX(), 1)`.
 *
 * @remarks
 * Evaluating it runs a CommonJS package's factory, which the browser does once per document whichever chunk asks.
 */
function isBundlerInterop(call: AstNode, source: string): boolean {
	const start = typeof call.start === 'number' ? call.start : 0;
	if (!source.slice(0, start).trimEnd().endsWith('@__PURE__ */')) return false;
	const factory = (node: AstNode): boolean =>
		node.type === 'CallExpression' &&
		isNode(node.callee) &&
		node.callee.type === 'Identifier' &&
		nodes(node.arguments).length === 0;
	return (
		isNode(call.callee) &&
		call.callee.type === 'Identifier' &&
		nodes(call.arguments).every((argument) => argument.type === 'Literal' || factory(argument))
	);
}

function allPure(list: unknown, source: string): boolean {
	return nodes(list).every((node) => isPureInitializer(node, source));
}

function isPureObject(value: AstNode, source: string): boolean {
	return nodes(value.properties).every(
		(property) =>
			property.type === 'Property' && property.computed !== true && isPureInitializer(property.value, source),
	);
}

function isPureNew(value: AstNode, source: string): boolean {
	const callee = value.callee;
	return (
		isNode(callee) &&
		callee.type === 'Identifier' &&
		PURE_CONSTRUCTORS.has(String(callee.name)) &&
		allPure(value.arguments, source)
	);
}

function isPureSplit(value: AstNode, source: string): boolean {
	const callee = value.callee;
	return (
		isNode(callee) &&
		callee.type === 'MemberExpression' &&
		callee.computed !== true &&
		isNode(callee.property) &&
		callee.property.name === 'split' &&
		isNode(callee.object) &&
		(callee.object.type === 'Literal' || callee.object.type === 'TemplateLiteral') &&
		isPureInitializer(callee.object, source) &&
		allPure(value.arguments, source)
	);
}

function isPureCall(value: AstNode, source: string): boolean {
	if (isBundlerInterop(value, source)) return true;
	if (calleeName(value.callee) === 'createContext') return allPure(value.arguments, source);
	return isPureSplit(value, source);
}

/**
 * Whether evaluating `value` can only create a value: it reads no global, calls nothing and registers nothing.
 */
function isPureInitializer(value: unknown, source: string): boolean {
	if (value === null || value === undefined) return true;
	if (!isNode(value)) return false;
	if (VALUE_NODE_TYPES.has(value.type)) return true;
	switch (value.type) {
		case 'TemplateLiteral':
			return allPure(value.expressions, source);
		case 'ClassExpression':
			return isPureClass(value, source);
		case 'UnaryExpression':
			return PURE_UNARY_OPERATORS.has(String(value.operator)) && isPureInitializer(value.argument, source);
		case 'ArrayExpression':
			return allPure(value.elements, source);
		case 'ObjectExpression':
			return isPureObject(value, source);
		case 'NewExpression':
			return isPureNew(value, source);
		case 'CallExpression':
			return isPureCall(value, source);
		default:
			return false;
	}
}

function isPureStatement(statement: AstNode, source: string): boolean {
	switch (statement.type) {
		case 'ImportDeclaration':
		case 'FunctionDeclaration':
		case 'ExportAllDeclaration':
			return true;
		case 'ClassDeclaration':
			return isPureClass(statement, source);
		case 'VariableDeclaration':
			return nodes(statement.declarations).every((declarator) => isPureInitializer(declarator.init, source));
		case 'ExportNamedDeclaration':
			return !isNode(statement.declaration) || isPureStatement(statement.declaration, source);
		case 'ExportDefaultDeclaration':
			return (
				isNode(statement.declaration) &&
				(isPureStatement(statement.declaration, source) || isPureInitializer(statement.declaration, source))
			);
		default:
			return false;
	}
}

/**
 * Returns the source of every top-level statement of `source` that can do more than define a value.
 *
 * @remarks
 * A `new` of a collection with pure arguments, a `split` of a string literal and React's `createContext` count as
 * values. A chunk that holds a Browser Runtime module is evaluated by every Page that loads one of its modules, so its top
 * level may only declare functions, classes and empty state. A declaration whose initializer calls a function,
 * reads a member or registers a listener is reported, as is every statement that is not a declaration.
 */
export function findTopLevelSideEffects(file: string, source: string): string[] {
	const { errors, program } = parseSync(file, source, { sourceType: 'module' });
	if (errors.length > 0) {
		throw new Error(`${file} does not parse: ${errors.map((error) => error.message).join('; ')}`);
	}
	return (program.body as unknown as Array<AstNode & { start: number; end: number }>)
		.filter((statement) => !isPureStatement(statement, source))
		.map(({ start, end }) => source.slice(start, end));
}

const COLLECTION_CONSTRUCTORS = new Set(['Map', 'Set', 'WeakMap', 'WeakSet']);

function isStateValue(value: unknown): boolean {
	if (!isNode(value)) return false;
	if (value.type === 'ArrayExpression') return nodes(value.elements).length === 0;
	if (value.type === 'ObjectExpression') {
		const properties = nodes(value.properties);
		return properties.length === 0 || properties.some((property) => isStateValue(property.value));
	}
	if (value.type !== 'NewExpression') return false;
	const callee = value.callee;
	return isNode(callee) && COLLECTION_CONSTRUCTORS.has(String(callee.name)) && nodes(value.arguments).length === 0;
}

function declaresState(declarator: AstNode, kind: unknown): boolean {
	return kind === 'let' || kind === 'var' || isStateValue(declarator.init);
}

/**
 * Whether the top level of `source` declares a binding that changes after the module evaluates: a `let`, or an
 * empty collection, array or object that code fills in, or an object that holds one.
 *
 * @remarks
 * A collection built from literal entries is a constant table, not state.
 */
export function hasTopLevelState(file: string, source: string): boolean {
	const { errors, program } = parseSync(file, source, { sourceType: 'module' });
	if (errors.length > 0) {
		throw new Error(`${file} does not parse: ${errors.map((error) => error.message).join('; ')}`);
	}
	return (program.body as unknown as AstNode[]).some((statement) => {
		const declaration =
			statement.type === 'ExportNamedDeclaration' && isNode(statement.declaration)
				? statement.declaration
				: statement;
		return (
			declaration.type === 'VariableDeclaration' &&
			nodes(declaration.declarations).some((declarator) => declaresState(declarator, declaration.kind))
		);
	});
}

/** Every browser source module that holds top-level state, found by scanning {@link BROWSER_SOURCE_DIRECTORIES}. */
export const BROWSER_RUNTIME_MODULES = BROWSER_SOURCE_DIRECTORIES.flatMap((directory) =>
	listSourceFiles(path.join(REPO_ROOT, directory)),
)
	.filter((file) => hasTopLevelState(file, fileSystem.readFileSync(file)))
	.sort();

/** The Browser Runtime modules the production browser build contains. */
export const PRODUCTION_BROWSER_RUNTIME_MODULES = BROWSER_RUNTIME_MODULES.filter(
	(file) => !DEVELOPMENT_ONLY_BROWSER_RUNTIME_MODULES.includes(file),
);
