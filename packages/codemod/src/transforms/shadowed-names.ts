import { isNode, type NodeLike } from './source-edits.ts';

/** What this module reads of a jscodeshift path: a node with the nodes around it. */
export interface AncestorPath {
	node: unknown;
	parent?: AncestorPath | null;
}

const isFunction = (node: NodeLike): boolean => /Function|^(?:Object|Class|ClassPrivate)Method$/.test(node.type);

const nodesOf = (value: unknown): NodeLike[] => (Array.isArray(value) ? value : [value]).filter(isNode);

/** Whether a parameter, or the left side of a declaration, declares `name`. */
function patternDeclares(pattern: unknown, name: string): boolean {
	if (!isNode(pattern)) return false;
	if (pattern.type === 'Identifier') return pattern.name === name;
	const parts: Record<string, unknown> = {
		ObjectPattern: pattern.properties,
		ArrayPattern: pattern.elements,
		ObjectProperty: pattern.value,
		Property: pattern.value,
		AssignmentPattern: pattern.left,
		RestElement: pattern.argument,
		RestProperty: pattern.argument,
		TSParameterProperty: pattern.parameter,
	};
	return nodesOf(parts[pattern.type]).some((part) => patternDeclares(part, name));
}

/** Whether a statement declares `name` for the block it is in, exported from it or not. */
function statementDeclares(statement: NodeLike, name: string): boolean {
	if (statement.type === 'ExportNamedDeclaration') {
		return isNode(statement.declaration) && statementDeclares(statement.declaration, name);
	}
	if (statement.type === 'VariableDeclaration') {
		return nodesOf(statement.declarations).some(({ id }) => patternDeclares(id, name));
	}
	return /^(?:Function|Class)Declaration$/.test(statement.type) && patternDeclares(statement.id, name);
}

/** Whether a `var` anywhere in `node` declares `name`; it belongs to the whole function, whatever block it is in. */
function hasVar(node: NodeLike, name: string): boolean {
	if (node.type === 'VariableDeclaration' && node.kind === 'var' && statementDeclares(node, name)) return true;
	return Object.entries(node).some(
		([key, value]) =>
			!/^(?:loc|tokens|original|comments)$/.test(key) &&
			nodesOf(value).some((child) => !isFunction(child) && hasVar(child, name)),
	);
}

/** Whether `node` declares `name` for the code in it. */
function declares(node: NodeLike, name: string): boolean {
	if (isFunction(node)) {
		return (
			nodesOf(node.params).some((param) => patternDeclares(param, name)) ||
			(node.type === 'FunctionExpression' && patternDeclares(node.id, name)) ||
			(isNode(node.body) && hasVar(node.body, name))
		);
	}
	switch (node.type) {
		case 'BlockStatement':
		case 'StaticBlock':
		case 'TSModuleBlock':
			return nodesOf(node.body).some((statement) => statementDeclares(statement, name));
		case 'SwitchStatement':
			return nodesOf(node.cases).some((branch) =>
				nodesOf(branch.consequent).some((statement) => statementDeclares(statement, name)),
			);
		case 'ForStatement':
			return nodesOf(node.init).some((statement) => statementDeclares(statement, name));
		case 'ForInStatement':
		case 'ForOfStatement':
			return nodesOf(node.left).some((statement) => statementDeclares(statement, name));
		case 'CatchClause':
			return patternDeclares(node.param, name);
		case 'ClassExpression':
			return patternDeclares(node.id, name);
		default:
			return false;
	}
}

/**
 * Whether `name` means a parameter or variable at `path`, not what the module imports.
 *
 * @remarks
 * The scopes of jscodeshift are those of functions, so they miss a name a block or the head of a loop declares.
 */
export function isShadowed(path: AncestorPath, name: string): boolean {
	for (let ancestor = path.parent; ancestor; ancestor = ancestor.parent) {
		if (isNode(ancestor.node) && declares(ancestor.node, name)) return true;
	}
	return false;
}
