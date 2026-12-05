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
 * Isomorphic core modules outside those directories that the browser build also contains. A folder of the server
 * and the browser at once is listed by file, so its server-only modules stay out of the scan.
 *
 * @remarks
 * The build test fails when a module of the built browser graph holds state and is in neither place, so a new
 * isomorphic module that matters cannot be forgotten.
 */
const BROWSER_SOURCE_FILES = ['packages/core/src/utils/static-file-extensions.ts'];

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

export function isSourceFile(file: string): boolean {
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

/** What the checker knows of the module it reads: its text, and the names its top level binds. */
type Scan = { source: string; locals: ReadonlySet<string> };

function collectLocals(body: readonly AstNode[]): Set<string> {
	const locals = new Set<string>();
	const add = (target: unknown) => {
		if (isNode(target) && target.type === 'Identifier') locals.add(String(target.name));
	};
	for (const statement of body) {
		const declaration =
			statement.type === 'ExportNamedDeclaration' && isNode(statement.declaration)
				? statement.declaration
				: statement;
		if (declaration.type === 'ImportDeclaration') {
			for (const specifier of nodes(declaration.specifiers)) add(specifier.local);
		} else if (declaration.type === 'VariableDeclaration') {
			for (const declarator of nodes(declaration.declarations)) add(declarator.id);
		} else if (declaration.type === 'FunctionDeclaration' || declaration.type === 'ClassDeclaration') {
			add(declaration.id);
		}
	}
	return locals;
}

/** A read of a property of a binding the module itself declares or imports, such as `React.Component`. */
function isLocalMemberRead(value: unknown, scan: Scan): boolean {
	return (
		isNode(value) &&
		value.type === 'MemberExpression' &&
		value.computed !== true &&
		isNode(value.object) &&
		value.object.type === 'Identifier' &&
		scan.locals.has(String(value.object.name))
	);
}

function isPureClass(node: AstNode, scan: Scan): boolean {
	const body = node.body;
	return (
		(isPureInitializer(node.superClass, scan) || isLocalMemberRead(node.superClass, scan)) &&
		isNode(body) &&
		nodes(body.body).every(
			(member) =>
				member.type !== 'StaticBlock' &&
				(member.computed !== true || isPureInitializer(member.key, scan)) &&
				(member.type !== 'PropertyDefinition' ||
					member.static !== true ||
					isPureInitializer(member.value, scan)),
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
 * Whether `call` is exactly the CommonJS interop the bundler wraps in a `@__PURE__` annotation: `toESM(requireX())`
 * or `toESM(requireX(), 1)`.
 *
 * @remarks
 * Evaluating it runs a CommonJS package's factory, which the browser does once per document whichever chunk asks.
 * Any other call that carries the annotation is still reported.
 */
function isBundlerInterop(call: AstNode, scan: Scan): boolean {
	const start = typeof call.start === 'number' ? call.start : 0;
	if (!scan.source.slice(0, start).trimEnd().endsWith('@__PURE__ */')) return false;
	const [factory, mode, ...rest] = nodes(call.arguments);
	const isFactoryCall =
		factory?.type === 'CallExpression' &&
		isNode(factory.callee) &&
		factory.callee.type === 'Identifier' &&
		nodes(factory.arguments).length === 0;
	const isInteropMode = mode === undefined || (mode.type === 'Literal' && mode.value === 1);
	return (
		isNode(call.callee) && call.callee.type === 'Identifier' && isFactoryCall && isInteropMode && rest.length === 0
	);
}

function allPure(list: unknown, scan: Scan): boolean {
	return nodes(list).every((node) => isPureInitializer(node, scan));
}

function isPureObject(value: AstNode, scan: Scan): boolean {
	return nodes(value.properties).every(
		(property) =>
			property.type === 'Property' && property.computed !== true && isPureInitializer(property.value, scan),
	);
}

function isPureNew(value: AstNode, scan: Scan): boolean {
	const callee = value.callee;
	return (
		isNode(callee) &&
		callee.type === 'Identifier' &&
		PURE_CONSTRUCTORS.has(String(callee.name)) &&
		allPure(value.arguments, scan)
	);
}

function isPureSplit(value: AstNode, scan: Scan): boolean {
	const callee = value.callee;
	return (
		isNode(callee) &&
		callee.type === 'MemberExpression' &&
		callee.computed !== true &&
		isNode(callee.property) &&
		callee.property.name === 'split' &&
		isNode(callee.object) &&
		(callee.object.type === 'Literal' || callee.object.type === 'TemplateLiteral') &&
		isPureInitializer(callee.object, scan) &&
		allPure(value.arguments, scan)
	);
}

function isPureCall(value: AstNode, scan: Scan): boolean {
	if (isBundlerInterop(value, scan)) return true;
	if (calleeName(value.callee) === 'createContext') return allPure(value.arguments, scan);
	return isPureSplit(value, scan);
}

/**
 * Whether evaluating `value` can only create a value: it reads no global, calls nothing and registers nothing.
 */
function isPureInitializer(value: unknown, scan: Scan): boolean {
	if (value === null || value === undefined) return true;
	if (!isNode(value)) return false;
	if (VALUE_NODE_TYPES.has(value.type)) return true;
	switch (value.type) {
		case 'TemplateLiteral':
			return allPure(value.expressions, scan);
		case 'ClassExpression':
			return isPureClass(value, scan);
		case 'UnaryExpression':
			return PURE_UNARY_OPERATORS.has(String(value.operator)) && isPureInitializer(value.argument, scan);
		case 'ArrayExpression':
			return allPure(value.elements, scan);
		case 'ObjectExpression':
			return isPureObject(value, scan);
		case 'NewExpression':
			return isPureNew(value, scan);
		case 'CallExpression':
			return isPureCall(value, scan);
		default:
			return false;
	}
}

function isPureStatement(statement: AstNode, scan: Scan): boolean {
	switch (statement.type) {
		case 'ImportDeclaration':
		case 'FunctionDeclaration':
		case 'ExportAllDeclaration':
			return true;
		case 'ClassDeclaration':
			return isPureClass(statement, scan);
		case 'VariableDeclaration':
			return nodes(statement.declarations).every((declarator) => isPureInitializer(declarator.init, scan));
		case 'ExportNamedDeclaration':
			return !isNode(statement.declaration) || isPureStatement(statement.declaration, scan);
		case 'ExportDefaultDeclaration':
			return (
				isNode(statement.declaration) &&
				(isPureStatement(statement.declaration, scan) || isPureInitializer(statement.declaration, scan))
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
	const body = program.body as unknown as Array<AstNode & { start: number; end: number }>;
	const scan: Scan = { source, locals: collectLocals(body) };
	return body
		.filter((statement) => !isPureStatement(statement, scan))
		.map(({ start, end }) => source.slice(start, end));
}

/** Constructors whose `new` makes a value that nothing changes afterward. */
const CONSTANT_CONSTRUCTORS = new Set(['RegExp']);

function isStateValue(value: unknown): boolean {
	if (!isNode(value)) return false;
	if (value.type === 'ArrayExpression') return nodes(value.elements).length === 0;
	if (value.type === 'ObjectExpression') {
		const properties = nodes(value.properties);
		return properties.length === 0 || properties.some((property) => isStateValue(property.value));
	}
	if (value.type !== 'NewExpression') return false;
	const callee = value.callee;
	return !(isNode(callee) && CONSTANT_CONSTRUCTORS.has(String(callee.name)));
}

function declaresState(declarator: AstNode, kind: unknown): boolean {
	return kind === 'let' || kind === 'var' || isStateValue(declarator.init);
}

/**
 * Whether the top level of `source` declares a binding that changes after the module evaluates: a `let`, or an
 * empty array or object that code fills in, any `new` of a class other than a constant one such as `RegExp`, or an
 * object that holds one.
 *
 * @remarks
 * A collection built from literal entries counts too: a module that holds one is evaluated once per document and
 * so is a Browser Runtime module, even if nothing mutates the collection today.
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
export const BROWSER_RUNTIME_MODULES = [
	...BROWSER_SOURCE_DIRECTORIES.flatMap((directory) => listSourceFiles(path.join(REPO_ROOT, directory))),
	...BROWSER_SOURCE_FILES.map((file) => path.join(REPO_ROOT, file)),
]
	.filter((file) => hasTopLevelState(file, fileSystem.readFileSync(file)))
	.sort();

/** The Browser Runtime modules the production browser build contains. */
export const PRODUCTION_BROWSER_RUNTIME_MODULES = BROWSER_RUNTIME_MODULES.filter(
	(file) => !DEVELOPMENT_ONLY_BROWSER_RUNTIME_MODULES.includes(file),
);
