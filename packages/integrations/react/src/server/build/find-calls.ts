import { contentHash } from '@ecopages/core/integration';
import { parseModuleSource } from '@ecopages/core/build';
import { explainMissingGuard } from '../runtime/missing-guard.ts';
import { isNode, nameOf, readImports, runtimeChildren, unwrap, walk, type AstNode, type ImportedName } from './ast.ts';

/** The public names this package gives an app. Rename one here and in `../index.ts`. */
export const SERVER_PACKAGE = '@ecopages/react/server';
const CORE_PACKAGE = '@ecopages/core';
export const SERVER_COMPONENT = 'serverComponent';
export const SERVER_FUNCTION = 'serverFunction';

const DECLARING_FUNCTIONS: ReadonlyMap<string, string> = new Map([
	[SERVER_COMPONENT, SERVER_PACKAGE],
	[SERVER_FUNCTION, SERVER_PACKAGE],
]);

/** One `export const Name = serverComponent({ ... })`, or the same with another declaring function. */
export type DeclaredCall = {
	kind: typeof SERVER_COMPONENT | typeof SERVER_FUNCTION;
	exportName: string;
	/** Where the first argument of the call ends in the source. */
	argumentEnd: number;
	/** Whether the call itself asks for Flight: a part with `refresh` or slots, or a function that holds JSX. */
	needsFlight: boolean;
	/** Whether the call is a part with `refresh`. */
	refreshes: boolean;
	/** The source of each entry of the `middleware` that guards calls from outside, for the list a build prints. */
	middleware: string[];
	/** Whether the refresh of a part checks the props a caller asks for. */
	checksInput: boolean;
};

/** An authoring mistake, with the file, line and column of the code that causes it. */
export class ServerComponentsError extends Error {
	constructor(filePath: string, source: string, offset: number, message: string) {
		const before = source.slice(0, offset).split('\n');
		super(`${filePath}:${before.length}:${before[before.length - 1].length + 1}: ${message}`);
		this.name = 'ServerComponentsError';
	}
}

const isTypeOnly = (statement: AstNode): boolean =>
	statement.exportKind === 'type' ||
	(isNode(statement.declaration) &&
		['TSInterfaceDeclaration', 'TSTypeAliasDeclaration'].includes(statement.declaration.type)) ||
	(Array.isArray(statement.specifiers) &&
		statement.specifiers.length > 0 &&
		statement.specifiers.every((specifier: AstNode) => specifier.exportKind === 'type'));

function findDirective(program: AstNode, directive: string): AstNode | undefined {
	let found: AstNode | undefined;
	walk(program, (node) => {
		if (!found && node.type === 'ExpressionStatement' && node.directive === directive) found = node;
	});
	return found;
}

/** What of a module runs in the browser too: all of it by its directive, or the islands it declares. */
export type ModuleOutline = {
	directive: boolean;
	/** The exports of a `'use client'` module. */
	exports: ClientExport[];
	/** The names of the top-level `const Name = eco.component({ island, ... })`, and the export of each, if any. */
	islands: ReadonlyMap<string, string | undefined>;
};

/** A value a `'use client'` module exports, with how to mark it as a reference. */
export type ClientExport =
	| { form: 'declaration'; local: string; name: string }
	| { form: 'expression'; start: number; end: number; name: string }
	| { form: 'list'; start: number; end: number; names: { local: string; name: string }[] };

/** Reads {@link ModuleOutline} without checking the module, so any source file of the graph can be read. */
export function readModuleOutline(filePath: string, source: string): ModuleOutline {
	const { program: parsed } = parseModuleSource(filePath, source);
	const program = parsed as unknown as AstNode;
	const body = program.body as AstNode[];
	const directive = body.some((node) => node.type === 'ExpressionStatement' && node.directive === 'use client');
	return {
		directive,
		exports: directive ? readClientExports(body) : [],
		islands: directive ? new Map() : readIslands(program),
	};
}

/** The islands a module declares, by their local name, each with the name it is exported by. */
function readIslands(program: AstNode): Map<string, string | undefined> {
	const imports = readImports(program);
	const body = program.body as AstNode[];
	const exported = new Map(body.flatMap(readLocalExports));
	const islands = new Map<string, string | undefined>();
	for (const statement of body) {
		if (statement.type === 'ExportDefaultDeclaration') {
			if (isIsland(unwrap(statement.declaration), imports)) islands.set('default', 'default');
			continue;
		}
		const isExport = statement.type === 'ExportNamedDeclaration';
		const declaration = isExport ? statement.declaration : statement;
		if (!isNode(declaration) || declaration.type !== 'VariableDeclaration') continue;
		for (const { id, init } of declaration.declarations as AstNode[]) {
			const name = nameOf(id);
			if (name && isIsland(unwrap(init), imports)) islands.set(name, isExport ? name : exported.get(name));
		}
	}
	return islands;
}

/** The local names that `export { local as name }` or `export default local` exports, each with its exported name. */
function readLocalExports(statement: AstNode): [local: string, name: string][] {
	if (statement.type === 'ExportDefaultDeclaration') {
		const local = nameOf(statement.declaration);
		return local ? [[local, 'default']] : [];
	}
	if (statement.type !== 'ExportNamedDeclaration' || statement.source) return [];
	return ((statement.specifiers ?? []) as AstNode[]).map(({ local, exported }) => [
		nameOf(local)!,
		nameOf(exported)!,
	]);
}

/** Whether `node` is `eco.component({ island: ... })` with the `eco` of core. */
function isIsland(node: AstNode | undefined, imports: ReadonlyMap<string, ImportedName>): boolean {
	if (node?.type !== 'CallExpression' || !isNode(node.callee) || node.callee.type !== 'MemberExpression')
		return false;
	const { object, property } = node.callee;
	const origin = imports.get(nameOf(object) ?? '');
	if (nameOf(property) !== 'component' || origin?.from !== CORE_PACKAGE || origin.imported !== 'eco') return false;
	return valueOf(unwrap((node.arguments as AstNode[])[0]), 'island') !== undefined;
}

function readClientExports(body: readonly AstNode[]): ClientExport[] {
	return body.flatMap((statement): ClientExport[] => {
		if (!statement.type.startsWith('Export') || isTypeOnly(statement)) return [];
		const declaration = unwrap(statement.declaration);
		if (statement.type === 'ExportDefaultDeclaration' && declaration) {
			const local = nameOf(declaration.id);
			return /Declaration$/.test(declaration.type) && local
				? [{ form: 'declaration', local, name: 'default' }]
				: [{ form: 'expression', start: declaration.start, end: declaration.end, name: 'default' }];
		}
		if (declaration?.type === 'VariableDeclaration') {
			return (declaration.declarations as AstNode[]).flatMap((declarator): ClientExport[] => {
				const name = nameOf(declarator.id);
				const init = unwrap(declarator.init);
				return name && init ? [{ form: 'expression', start: init.start, end: init.end, name }] : [];
			});
		}
		const local = nameOf(declaration?.id);
		if (local) return [{ form: 'declaration', local, name: local }];
		if (statement.source || !Array.isArray(statement.specifiers)) return [];
		const names = (statement.specifiers as AstNode[])
			.filter((specifier) => specifier.exportKind !== 'type')
			.map((specifier) => ({ local: nameOf(specifier.local)!, name: nameOf(specifier.exported)! }));
		return [{ form: 'list', start: statement.start, end: statement.end, names }];
	});
}

/**
 * Whether `source` may hold a call or directive this package reads, so most modules are never parsed.
 */
export function mayDeclareCalls(source: string): boolean {
	return source.includes(SERVER_PACKAGE) || source.includes('use server');
}

/** The import through which the script `file` could declare a server component or function, if it has one. */
export function findDeclaringImport(file: string, code: string): ImportedName | undefined {
	if (!code.includes(SERVER_PACKAGE)) return undefined;
	const { program } = parseModuleSource(file, code);
	return [...readImports(program as unknown as AstNode).values()].find(
		({ from, imported }) => from === SERVER_PACKAGE && (isDeclaring(imported) || imported === '*'),
	);
}

/**
 * Refuses a declaring function in a module the build cannot name and replace: an MDX file, or one a plugin generates.
 *
 * @remarks
 * It reads imports, not text, since a page about this package may mention the names.
 *
 * @param code - The module as script, once its loader compiled it.
 */
export function assertDeclaresNothing(file: string, code: string): undefined {
	const declaring = findDeclaringImport(/\.[cm]?[jt]sx?$/.test(file) ? file : `${file}.jsx`, code);
	if (!declaring) return;
	const name = isDeclaring(declaring.imported) ? declaring.imported : SERVER_FUNCTION;
	throw new Error(
		`${file} imports ${name}() from '${SERVER_PACKAGE}', which works only in a .ts or .tsx file of the app. Move the declaration to such a file and import it from there.`,
	);
}

/**
 * Finds the literal calls of the declaring functions in a module and refuses the ones the build cannot honour.
 *
 * @remarks
 * A part or function is named by its file and export, and the browser gets a stub in place of its module, so each
 * call is the value of a top-level `export const` and the module exports nothing else but types. The check runs
 * on the source the author wrote, before any other plugin changes it.
 *
 * @throws {ServerComponentsError} For a call in another place, another value export beside a call, a
 * `serverFunction()` or `refresh` with no `middleware`, a declaring function used other than by calling its import, and
 * `'use server'`.
 */
export function findDeclaredCalls(filePath: string, source: string): DeclaredCall[] {
	const { program: parsed, errors } = parseModuleSource(filePath, source);
	if (errors.length > 0) return [];
	const program = parsed as unknown as AstNode;
	const fail = (offset: number, message: string): never => {
		throw new ServerComponentsError(filePath, source, offset, message);
	};

	const useServer = findDirective(program, 'use server');
	if (useServer) {
		fail(
			useServer.start,
			`'use server' would make a public endpoint with no visible check. Declare the function with ${SERVER_FUNCTION}() from '${SERVER_PACKAGE}'.`,
		);
	}

	const imports = readImports(program);
	const kindOf = (node: AstNode): DeclaredCall['kind'] | undefined => {
		if (node.type !== 'CallExpression' || !isNode(node.callee) || node.callee.type !== 'Identifier')
			return undefined;
		const origin = imports.get(String(node.callee.name));
		if (!origin || DECLARING_FUNCTIONS.get(origin.imported) !== origin.from) return undefined;
		return origin.imported as DeclaredCall['kind'];
	};

	assertCalledByName(program, imports, fail);
	const calls: DeclaredCall[] = [];
	const accepted = new Set<AstNode>();
	for (const declarator of readExportedConstants(program)) {
		const call = unwrap(declarator.init);
		const kind = call && kindOf(call);
		const exportName = nameOf(declarator.id);
		if (!call || !kind || !exportName) continue;
		const argument = (call.arguments as AstNode[])[0];
		if (!argument) fail(call.start, `${kind}() needs an argument.`);
		accepted.add(call);
		assertServerOptions(kind, exportName, argument, fail);
		const guarded = readGuardedOptions(kind, argument);
		calls.push({
			kind,
			exportName,
			argumentEnd: argument.end,
			...readFlightNeeds(kind, argument),
			middleware: ((valueOf(guarded, 'middleware')?.elements ?? []) as AstNode[]).map(({ start, end }) =>
				source.slice(start, end).replace(/\s+/g, ' '),
			),
			checksInput: kind === SERVER_COMPONENT && checksProps(valueOf(guarded, 'check')),
		});
	}

	walk(program, (node) => {
		const kind = kindOf(node);
		if (kind && !accepted.has(node)) {
			fail(
				node.start,
				`${kind}() must be the value of a top-level "export const", since its file and name are its identity. Nothing around it is captured.`,
			);
		}
	});
	if (calls.length === 0) return calls;
	assertOnlyDeclaredExports(program, calls, fail);
	return calls;
}

/**
 * Refuses a declaring function under a name the build does not follow: a namespace import, a variable or a re-export.
 *
 * @remarks
 * Such a call would get no identity and fail only when its module runs.
 */
function assertCalledByName(
	program: AstNode,
	imports: ReadonlyMap<string, ImportedName>,
	fail: (offset: number, message: string) => never,
): void {
	const advice = (name: string) =>
		`Write import { ${name} } from '${SERVER_PACKAGE}' in the file that declares, and call it there, so the build can see it.`;
	for (const statement of program.body as AstNode[]) {
		const isImport = statement.type === 'ImportDeclaration';
		if (statement.importKind === 'type' || statement.exportKind === 'type') continue;
		const from = isNode(statement.source) ? statement.source.value : undefined;
		if (isImport || from !== undefined) {
			if (from !== SERVER_PACKAGE) continue;
			const specifiers = (statement.specifiers ?? []) as AstNode[];
			const takesAll =
				statement.type === 'ExportAllDeclaration' ||
				specifiers.some(({ type }) => type === 'ImportNamespaceSpecifier');
			const passed = isImport ? undefined : specifiers.map(({ local }) => nameOf(local)).find(isDeclaring);
			if (takesAll)
				fail(
					statement.start,
					`The build does not follow "*" from ${SERVER_PACKAGE}. ${advice(SERVER_FUNCTION)}`,
				);
			if (passed) fail(statement.start, `${passed} cannot be passed on. ${advice(passed)}`);
			continue;
		}
		assertNoOtherUse(statement);
	}

	function assertNoOtherUse(node: AstNode): void {
		const name = node.type === 'Identifier' ? String(node.name) : '';
		const origin = imports.get(name);
		if (origin?.from === SERVER_PACKAGE && isDeclaring(origin.imported)) {
			fail(
				node.start,
				`${name} can only be called, not kept under another name or passed on. ${advice(origin.imported)}`,
			);
		}
		for (const child of runtimeChildren(node)) {
			const isCalled = node.type === 'CallExpression' && child === node.callee && child.type === 'Identifier';
			if (!isCalled) assertNoOtherUse(child);
		}
	}
}

const isDeclaring = (name: string | undefined): name is string => name !== undefined && DECLARING_FUNCTIONS.has(name);

/** The declarators of each top-level `export const`. */
function readExportedConstants(program: AstNode): AstNode[] {
	return (program.body as AstNode[]).flatMap((statement) => {
		const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : undefined;
		if (!isNode(declaration) || declaration.type !== 'VariableDeclaration' || declaration.kind !== 'const')
			return [];
		return declaration.declarations as AstNode[];
	});
}

/** Whether `check` runs, and is not missing or `'any-props'`. */
const checksProps = (check: AstNode | undefined): boolean => check !== undefined && check.value !== 'any-props';

function readFlightNeeds(
	kind: DeclaredCall['kind'],
	argument: AstNode,
): Pick<DeclaredCall, 'needsFlight' | 'refreshes'> {
	if (kind === SERVER_FUNCTION) {
		let holdsJsx = false;
		walk(argument, ({ type }) => {
			if (type === 'JSXElement' || type === 'JSXFragment') holdsJsx = true;
		});
		return { needsFlight: holdsJsx, refreshes: false };
	}
	const properties = (unwrap(argument)?.properties ?? []) as AstNode[];
	const render = unwrap(properties.find((property) => nameOf(property.key) === 'render')?.value);
	const takesSlots = render !== undefined && takesChildren(render);
	const refreshes = properties.some((property) => nameOf(property.key) === 'refresh');
	return { needsFlight: takesSlots || refreshes, refreshes };
}

function valueOf(options: AstNode | undefined, name: string): AstNode | undefined {
	const property = ((options?.properties ?? []) as AstNode[]).find(({ key }) => nameOf(key) === name);
	return property?.method ? property : unwrap(property?.value);
}

/** The options that say who may call a declaration: those of a function, or of the `refresh` of a part. */
function readGuardedOptions(kind: DeclaredCall['kind'], argument: AstNode): AstNode | undefined {
	const options = unwrap(argument);
	return kind === SERVER_COMPONENT ? valueOf(options, 'refresh') : options;
}

/** Whether a `render` reads `children` of its second parameter, or passes that parameter on where it may be read. */
function takesChildren(render: AstNode): boolean {
	const context = (render.params as AstNode[] | undefined)?.[1];
	if (!context) return false;
	if (context.type === 'ObjectPattern') {
		return (context.properties as AstNode[]).some(
			(property) => property.type === 'RestElement' || nameOf(property.key) === 'children',
		);
	}
	const name = nameOf(context);
	let mentions = 0;
	let readsOther = 0;
	walk(render.body as AstNode, (node) => {
		if (node.type === 'Identifier' && node.name === name) mentions += 1;
		if (node.type === 'MemberExpression' && !node.computed && nameOf(node.object) === name) {
			if (nameOf(node.property) !== 'children') readsOther += 1;
		}
	});
	return mentions > readsOther;
}

function assertServerOptions(
	kind: DeclaredCall['kind'],
	exportName: string,
	argument: AstNode,
	fail: (offset: number, message: string) => never,
): void {
	const options = unwrap(argument);
	if (options?.type !== 'ObjectExpression') {
		fail(argument.start, `${kind}() needs its options as an object literal, so the build can read them.`);
	}
	refuseSpread(options!, `${kind}() cannot take spread options`);
	const refresh = (options!.properties as AstNode[]).find(({ key }) => nameOf(key) === 'refresh');
	if (kind === SERVER_COMPONENT && !refresh) return;
	const guarded = readGuardedOptions(kind, argument);
	if (guarded?.type !== 'ObjectExpression') {
		return fail(
			refresh!.start,
			`refresh of ${exportName} needs to be an object literal, so the build can read its "middleware".`,
		);
	}
	refuseSpread(guarded, `refresh of ${exportName} cannot be spread`);

	const place = kind === SERVER_COMPONENT ? guarded : argument;
	const name = kind === SERVER_COMPONENT ? `the refresh of ${exportName}` : exportName;
	const middleware = (guarded.properties as AstNode[]).find(({ key }) => nameOf(key) === 'middleware');
	if (!middleware) return fail(place.start, explainMissingGuard(name));
	const list = unwrap(middleware.value);
	const elements = (list?.type === 'ArrayExpression' ? list.elements : undefined) as (AstNode | null)[] | undefined;
	if (!elements || elements.some((element) => element?.type === 'SpreadElement')) {
		return fail(
			middleware.start,
			`"middleware" of ${name} needs to be an array literal with no spread, so the build can print who may call it. To share a list, make one middleware of it with composeMiddleware().`,
		);
	}
	if (elements.length === 0) fail(middleware.start, explainMissingGuard(name));

	function refuseSpread(object: AstNode, problem: string): void {
		const spread = (object.properties as AstNode[]).find(({ type }) => type === 'SpreadElement');
		if (spread) fail(spread.start, `${problem}, since the build has to read who may call ${exportName}.`);
	}
}

/** The exports of `statement` that are not in `declared`, for a message. */
function describeExport(statement: AstNode, declared: ReadonlySet<string>): string {
	if (statement.type === 'ExportDefaultDeclaration') return 'A default export';
	if (statement.type === 'ExportAllDeclaration') return '"export *"';
	const declaration = isNode(statement.declaration) ? statement.declaration : undefined;
	const names = declaration
		? ((declaration.declarations as AstNode[] | undefined) ?? [declaration]).map(({ id }) => nameOf(id))
		: (statement.specifiers as AstNode[]).map(({ exported }) => nameOf(exported));
	return names.filter((name) => name && !declared.has(name)).join(', ') || 'This export';
}

function assertOnlyDeclaredExports(
	program: AstNode,
	calls: readonly DeclaredCall[],
	fail: (offset: number, message: string) => never,
): void {
	const names = new Set(calls.map(({ exportName }) => exportName));
	const [first] = calls;
	const declaring = calls.map(({ exportName }) => exportName).join(', ');
	for (const statement of program.body as AstNode[]) {
		if (!statement.type.startsWith('Export') || isTypeOnly(statement)) continue;
		const declarations =
			isNode(statement.declaration) && statement.declaration.type === 'VariableDeclaration'
				? (statement.declaration.declarations as AstNode[])
				: undefined;
		const isDeclared =
			statement.type === 'ExportNamedDeclaration' &&
			declarations?.every((declarator) => names.has(nameOf(declarator.id) ?? ''));
		if (isDeclared) continue;
		fail(
			statement.start,
			`${describeExport(statement, names)} cannot be exported beside ${declaring}: the browser gets a reference in place of a module that calls ${first.kind}(). Move it to a file of its own and import it from there. Types may stay.`,
		);
	}
}

/**
 * The public name of a part or function: a hash of its file and export, the same in every build of the app.
 *
 * @remarks
 * It hides no secret. A call is allowed by its guard, not by an id nobody can guess.
 */
export function createDeclaredId(sourceKey: string, exportName: string): string {
	return contentHash(`${sourceKey}#${exportName}`, 16);
}

/** The id of a client module in Flight output, the same on the server and in the browser. */
export const createClientModuleId = (sourceKey: string): string => contentHash(sourceKey, 16);
