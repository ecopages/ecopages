import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import {
	parseSync,
	type Argument,
	type ArrayExpressionElement,
	type CallExpression,
	type Class,
	type Declaration,
	type Expression,
	type NewExpression,
	type ObjectExpression,
	type Program,
	type Statement,
} from 'oxc-parser';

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
	'packages/integrations/react/src/router',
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
export const DEVELOPMENT_ONLY_BROWSER_RUNTIME_MODULES = [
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
		.filter((entry) => entry.isFile && isSourceFile(entry.name) && !/(^|\/)fixtures\//u.test(entry.name))
		.map((entry) => path.join(directory, entry.name));
}

const PURE_CONSTRUCTORS = new Set(['Map', 'Set', 'WeakMap', 'WeakSet']);

const PURE_UNARY_OPERATORS = new Set(['!', '-', '+', 'void', 'typeof']);

/** Constructors whose `new` makes a value that nothing changes afterward. */
const CONSTANT_CONSTRUCTORS = new Set(['RegExp']);

/** What the checker knows of the module it reads: its text, and the names its top level binds. */
type Scan = {
	source: string;
	locals: ReadonlySet<string>;
	/** The bindings imported from the chunk of one of React's packages. */
	reactBindings: ReadonlySet<string>;
};

/** The file name of the chunk that holds one of React's packages: its name and the hash of eight characters. */
const REACT_PACKAGE_CHUNK = /^\.\/vendor-(?:react|react-dom|scheduler)-[\w-]{8}\.js$/u;

/** A node whose position in the source is known, as every parsed node is. */
type Positioned = { start: number; end: number };

function parseModule(file: string, source: string): Program {
	const { errors, program } = parseSync(file, source, { sourceType: 'module' });
	if (errors.length > 0) {
		throw new Error(`${file} does not parse: ${errors.map((error) => error.message).join('; ')}`);
	}
	return program;
}

/** The declaration an `export` statement wraps, or the statement itself. */
function unwrapExport(statement: Statement): Statement | Declaration {
	return statement.type === 'ExportNamedDeclaration' && statement.declaration ? statement.declaration : statement;
}

function collectLocals(body: readonly Statement[]): Set<string> {
	const locals = new Set<string>();
	for (const statement of body) {
		const declaration = unwrapExport(statement);
		if (declaration.type === 'ImportDeclaration') {
			for (const specifier of declaration.specifiers) locals.add(specifier.local.name);
		} else if (declaration.type === 'VariableDeclaration') {
			for (const declarator of declaration.declarations) {
				if (declarator.id.type === 'Identifier') locals.add(declarator.id.name);
			}
		} else if (
			(declaration.type === 'FunctionDeclaration' || declaration.type === 'ClassDeclaration') &&
			declaration.id
		) {
			locals.add(declaration.id.name);
		}
	}
	return locals;
}

function collectReactBindings(body: readonly Statement[]): Set<string> {
	const bindings = new Set<string>();
	for (const statement of body) {
		if (statement.type !== 'ImportDeclaration' || !REACT_PACKAGE_CHUNK.test(statement.source.value)) continue;
		for (const specifier of statement.specifiers) bindings.add(specifier.local.name);
	}
	return bindings;
}

/** A read of a property of a binding the module itself declares or imports, such as `React.Component`. */
function isLocalMemberRead(value: Expression | null | undefined, scan: Scan): boolean {
	return (
		value?.type === 'MemberExpression' &&
		!value.computed &&
		value.object.type === 'Identifier' &&
		scan.locals.has(value.object.name)
	);
}

function isPureClass(node: Class, scan: Scan): boolean {
	const superClass = node.superClass;
	return (
		(isPureInitializer(superClass, scan) || isLocalMemberRead(superClass, scan)) &&
		node.body.body.every(
			(member) =>
				member.type !== 'StaticBlock' &&
				(member.type === 'TSIndexSignature' ||
					!member.computed ||
					(member.key.type !== 'PrivateIdentifier' && isPureInitializer(member.key, scan))) &&
				(member.type !== 'PropertyDefinition' || !member.static || isPureInitializer(member.value, scan)),
		)
	);
}

/**
 * The name a call goes through: `f`, `x.f` and the `(0, x.f)` the bundler writes for an imported function.
 */
function calleeName(callee: Expression): string | undefined {
	switch (callee.type) {
		case 'Identifier':
			return callee.name;
		case 'MemberExpression':
			return callee.property.type === 'Identifier' ? callee.property.name : undefined;
		case 'ParenthesizedExpression':
			return calleeName(callee.expression);
		case 'SequenceExpression':
			return calleeName(callee.expressions[callee.expressions.length - 1]!);
		default:
			return undefined;
	}
}

/**
 * Whether `call` is exactly the CommonJS interop the bundler wraps in a `@__PURE__` annotation: `toESM(requireX())`
 * or `toESM(requireX(), 1)`.
 *
 * @remarks
 * Evaluating it runs a CommonJS package's factory, which the browser does once per document whichever chunk asks.
 * Any other call that carries the annotation is still reported.
 */
function isBundlerInterop(call: CallExpression, scan: Scan): boolean {
	if (!scan.source.slice(0, call.start).trimEnd().endsWith('@__PURE__ */')) return false;
	const [factory, mode, ...rest] = call.arguments;
	const isFactoryCall =
		factory?.type === 'CallExpression' && factory.callee.type === 'Identifier' && factory.arguments.length === 0;
	const isInteropMode = mode === undefined || (mode.type === 'Literal' && mode.value === 1);
	return call.callee.type === 'Identifier' && isFactoryCall && isInteropMode && rest.length === 0;
}

/**
 * Whether `call` is `requireX()`, with `requireX` from the chunk of one of React's packages.
 *
 * @remarks
 * The bundler writes it without the `toESM` of {@link isBundlerInterop}, and so without an annotation, for a CommonJS
 * package of which only named exports are imported. It runs the same factory. Any other package is reported, since a
 * minified name does not tell a factory from a function that does something.
 */
function isReactFactoryCall(call: CallExpression, scan: Scan): boolean {
	return call.callee.type === 'Identifier' && call.arguments.length === 0 && scan.reactBindings.has(call.callee.name);
}

function allPure(list: ReadonlyArray<Argument | ArrayExpressionElement | Expression>, scan: Scan): boolean {
	return list.every((node) => isPureInitializer(node, scan));
}

function isPureObject(value: ObjectExpression, scan: Scan): boolean {
	return value.properties.every(
		(property) => property.type === 'Property' && !property.computed && isPureInitializer(property.value, scan),
	);
}

function isPureNew(value: NewExpression, scan: Scan): boolean {
	return (
		value.callee.type === 'Identifier' && PURE_CONSTRUCTORS.has(value.callee.name) && allPure(value.arguments, scan)
	);
}

function isPureSplit(value: CallExpression, scan: Scan): boolean {
	const callee = value.callee;
	return (
		callee.type === 'MemberExpression' &&
		!callee.computed &&
		callee.property.type === 'Identifier' &&
		callee.property.name === 'split' &&
		(callee.object.type === 'Literal' || callee.object.type === 'TemplateLiteral') &&
		isPureInitializer(callee.object, scan) &&
		allPure(value.arguments, scan)
	);
}

function isPureCall(value: CallExpression, scan: Scan): boolean {
	if (isBundlerInterop(value, scan) || isReactFactoryCall(value, scan)) return true;
	if (calleeName(value.callee) === 'createContext') return allPure(value.arguments, scan);
	return isPureSplit(value, scan);
}

/**
 * Whether evaluating `value` can only create a value: it reads no global, calls nothing and registers nothing.
 */
function isPureInitializer(
	value: Argument | ArrayExpressionElement | Expression | null | undefined,
	scan: Scan,
): boolean {
	if (value === null || value === undefined) return true;
	switch (value.type) {
		case 'Literal':
		case 'Identifier':
		case 'FunctionExpression':
		case 'ArrowFunctionExpression':
			return true;
		case 'TemplateLiteral':
			return allPure(value.expressions, scan);
		case 'ClassExpression':
			return isPureClass(value, scan);
		case 'UnaryExpression':
			return PURE_UNARY_OPERATORS.has(value.operator) && isPureInitializer(value.argument, scan);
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

function isPureStatement(statement: Statement | Declaration, scan: Scan): boolean {
	switch (statement.type) {
		case 'ImportDeclaration':
		case 'FunctionDeclaration':
		case 'ExportAllDeclaration':
			return true;
		case 'ClassDeclaration':
			return isPureClass(statement, scan);
		case 'VariableDeclaration':
			return statement.declarations.every((declarator) => isPureInitializer(declarator.init, scan));
		case 'ExportNamedDeclaration':
			return !statement.declaration || isPureStatement(statement.declaration, scan);
		case 'ExportDefaultDeclaration': {
			const declaration = statement.declaration;
			return declaration.type === 'FunctionDeclaration' || declaration.type === 'ClassDeclaration'
				? isPureStatement(declaration, scan)
				: isPureInitializer(declaration as Expression, scan);
		}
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
	const { body } = parseModule(file, source);
	const scan: Scan = { source, locals: collectLocals(body), reactBindings: collectReactBindings(body) };
	return body
		.filter((statement) => !isPureStatement(statement, scan))
		.map((statement: Statement & Positioned) => source.slice(statement.start, statement.end));
}

function isStateValue(value: Expression | null | undefined): boolean {
	switch (value?.type) {
		case 'ArrayExpression':
			return value.elements.length === 0;
		case 'ObjectExpression':
			return (
				value.properties.length === 0 ||
				value.properties.some(
					(property) => property.type === 'Property' && isStateValue(property.value as Expression),
				)
			);
		case 'NewExpression':
			return !(value.callee.type === 'Identifier' && CONSTANT_CONSTRUCTORS.has(value.callee.name));
		default:
			return false;
	}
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
	return parseModule(file, source).body.some((statement) => {
		const declaration = unwrapExport(statement);
		return (
			declaration.type === 'VariableDeclaration' &&
			declaration.declarations.some(
				(declarator) =>
					declaration.kind === 'let' || declaration.kind === 'var' || isStateValue(declarator.init),
			)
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
