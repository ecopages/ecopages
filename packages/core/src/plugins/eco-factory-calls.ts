/**
 * The reading of literal `eco.*()` calls in a parsed module: which call a module default-exports as its Page, and
 * what each local export's value is.
 *
 * @remarks
 * It imports nothing, so a loader hook that classifies views (`@ecopages/core/view-reference`) does not load the
 * identity transform, and the transform, discovery and view classification share one reading.
 * @module eco-factory-calls
 */

/** Whether `filePath` is a JavaScript or TypeScript module, which declares its view with `eco.page`. */
export function isScriptModule(filePath: string): boolean {
	return /\.[cm]?[jt]sx?$/.test(filePath);
}

/** The `eco.*` factories, by the property each is called through. */
export const ECO_FACTORY_KINDS = ['page', 'component', 'layout', 'html'] as const;

/**
 * Whether `callee` is `eco.<name>` for one of `names`, as a non-computed member of the identifier `eco`.
 *
 * @remarks
 * The one test for a literal factory call: discovery, identity attribution and view classification all use it, so
 * comments or spaces between the parts do not matter and `eco[name]` is never one.
 */
export function isEcoFactoryCallee(callee: unknown, names: readonly string[] = ECO_FACTORY_KINDS): boolean {
	const member = node(callee);
	return (
		(member?.type === 'MemberExpression' || member?.type === 'StaticMemberExpression') &&
		member.computed !== true &&
		node(member.object)?.type === 'Identifier' &&
		node(member.object)?.name === 'eco' &&
		node(member.property)?.type === 'Identifier' &&
		names.includes(String(node(member.property)?.name))
	);
}

/**
 * Whether `source` may call an `eco.*` factory: the fast check before parsing.
 *
 * @remarks
 * It looks for the identifier only, so a call spelled with comments or spaces around its `.` still parses.
 */
export function mayCallEcoFactory(source: string): boolean {
	return /\beco\b/.test(source);
}

export type AstNode = {
	type?: string;
	start?: number;
	end?: number;
	[key: string]: unknown;
};

export function node(value: unknown): AstNode | undefined {
	return typeof value === 'object' && value !== null ? (value as AstNode) : undefined;
}

export function nodes(value: unknown): AstNode[] {
	return Array.isArray(value) ? value.map(node).filter((value): value is AstNode => value !== undefined) : [];
}

export function isEcoFactoryCall(node: AstNode, kind?: (typeof ECO_FACTORY_KINDS)[number]): boolean {
	return (
		node.type === 'CallExpression' &&
		isEcoFactoryCallee(node.callee, kind === undefined ? ECO_FACTORY_KINDS : [kind])
	);
}

/** The expression under TypeScript `as`, `satisfies` and non-null wrappers, and parentheses. */
export function unwrapExpression(value: unknown): AstNode | undefined {
	let current = node(value);
	while (
		current &&
		(current.type === 'TSAsExpression' ||
			current.type === 'TSSatisfiesExpression' ||
			current.type === 'TSNonNullExpression' ||
			current.type === 'ParenthesizedExpression')
	) {
		current = node(current.expression);
	}
	return current;
}

/**
 * The literal `eco.page(...)` call `program` default-exports, directly or through a top-level `const`.
 *
 * @remarks
 * The one reading of a module's Page: `isViewModule` classifies a view by it, and
 * the identity transform marks that call's identity `defaultPage`, which the route and View Reference checks
 * read, so a file is a view exactly when its Page passes them.
 */
export function findDefaultPageCall(program: AstNode): AstNode | undefined {
	const pageCallOf = (value: unknown) => {
		const expression = unwrapExpression(value);
		return expression && isEcoFactoryCall(expression, 'page') ? expression : undefined;
	};
	return collectExportValues(nodes(program.body), pageCallOf).get('default');
}

function isDisabledIslandValue(value: AstNode | undefined): boolean {
	if (!value) return true;
	if (value.type === 'Literal' && (value.value === false || value.value === null)) return true;
	return value.type === 'Identifier' && value.name === 'undefined';
}

function mayDeclareIsland(call: AstNode): boolean {
	const options = Array.isArray(call.arguments) ? unwrapExpression(call.arguments[0]) : undefined;
	if (!options) return false;
	if (options.type !== 'ObjectExpression') return true;
	let state: 'none' | 'disabled' | 'enabled' = 'none';
	for (const property of nodes(options.properties)) {
		if (property.type === 'SpreadElement') {
			state = 'enabled';
			continue;
		}
		if (property.type !== 'Property' && property.type !== 'ObjectProperty') continue;
		if (property.computed) {
			state = 'enabled';
			continue;
		}
		const key = node(property.key);
		if (key !== undefined && (key.name ?? key.value) === 'island') {
			state = isDisabledIslandValue(unwrapExpression(property.value)) ? 'disabled' : 'enabled';
		}
	}
	return state === 'enabled';
}

/**
 * Whether `program` locally exports a literal `eco.component(...)` call, directly or through a top-level `const`,
 * that sets `island` or passes dynamic/spread options that may set it (filtered by runtime `config.island` during
 * build planning).
 */
export function hasDeclaredIslandExport(program: AstNode): boolean {
	const islandCallOf = (value: unknown) => {
		const expression = unwrapExpression(value);
		return expression && isEcoFactoryCall(expression, 'component') && mayDeclareIsland(expression)
			? expression
			: undefined;
	};
	return collectExportValues(nodes(program.body), islandCallOf).size > 0;
}

/** What `valueOf` gives each top-level `const`, exported or not, whose initializer it answers for. */
function collectConstValues<T>(statements: AstNode[], valueOf: (value: unknown) => T | undefined): Map<string, T> {
	const identities = new Map<string, T>();
	for (const statement of statements) {
		const declaration = statement.type === 'ExportNamedDeclaration' ? node(statement.declaration) : statement;
		if (declaration?.type !== 'VariableDeclaration' || declaration.kind !== 'const') continue;
		for (const declarator of nodes(declaration.declarations)) {
			const id = node(declarator.id);
			const identity = valueOf(declarator.init);
			if (id?.type === 'Identifier' && identity) identities.set(String(id.name), identity);
		}
	}
	return identities;
}

function exportedName(value: unknown): string | undefined {
	const exported = node(value);
	if (!exported) return undefined;
	return exported.type === 'Identifier' ? String(exported.name) : String(exported.value);
}

/** The names a local `export` statement gives a top-level `const`, with the const's name. */
function localExportNames(statement: AstNode): Array<[exported: string, local: string]> {
	const names: Array<[string, string]> = [];
	const declaration = node(statement.declaration);
	if (declaration?.type === 'VariableDeclaration') {
		for (const declarator of nodes(declaration.declarations)) {
			const id = node(declarator.id);
			if (id?.type === 'Identifier') names.push([String(id.name), String(id.name)]);
		}
	}
	for (const specifier of nodes(statement.specifiers)) {
		const local = node(specifier.local);
		const exported = exportedName(specifier.exported);
		if (specifier.exportKind !== 'type' && local?.type === 'Identifier' && exported) {
			names.push([exported, String(local.name)]);
		}
	}
	return names;
}

/**
 * What `valueOf` gives each local export, from its value directly or through a top-level `const`.
 *
 * @remarks
 * An export from another module (`export { default } from './x'`) has no entry: the module that holds the call is
 * the one it belongs to.
 */
export function collectExportValues<T>(
	statements: AstNode[],
	valueOf: (value: unknown) => T | undefined,
): Map<string, T> {
	const constIdentities = collectConstValues(statements, valueOf);
	const identities = new Map<string, T>();
	for (const statement of statements) {
		if (statement.type === 'ExportDefaultDeclaration') {
			const declaration = node(statement.declaration);
			const local =
				declaration?.type === 'Identifier' ? constIdentities.get(String(declaration.name)) : undefined;
			const identity = valueOf(declaration) ?? local;
			if (identity) identities.set('default', identity);
			continue;
		}
		if (statement.type !== 'ExportNamedDeclaration' || statement.source || statement.exportKind === 'type')
			continue;
		for (const [exported, local] of localExportNames(statement)) {
			const identity = constIdentities.get(local);
			if (identity) identities.set(exported, identity);
		}
	}
	return identities;
}
