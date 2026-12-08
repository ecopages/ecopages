import type { Node, Program } from 'estree';

/** What {@link evaluateStaticExpression} returns for an expression that needs a runtime to evaluate. */
export const NOT_STATIC: unique symbol = Symbol('not static');

type Evaluated = unknown;
type NodeOf<TType extends Node['type']> = Extract<Node, { type: TType }>;

function evaluateUnary(node: NodeOf<'UnaryExpression'>): Evaluated {
	if (node.operator !== '-' && node.operator !== '+') return NOT_STATIC;
	const value = evaluateNode(node.argument);
	if (typeof value !== 'number') return NOT_STATIC;
	return node.operator === '-' ? -value : value;
}

function evaluateArray(node: NodeOf<'ArrayExpression'>): Evaluated {
	const items: unknown[] = [];
	for (const element of node.elements) {
		const value = element === null || element.type === 'SpreadElement' ? NOT_STATIC : evaluateNode(element);
		if (value === NOT_STATIC) return NOT_STATIC;
		items.push(value);
	}
	return items;
}

function propertyKey(property: NodeOf<'Property'>): string | undefined {
	if (property.computed) return undefined;
	if (property.key.type === 'Identifier') return property.key.name;
	return property.key.type === 'Literal' ? String(property.key.value) : undefined;
}

function evaluateObject(node: NodeOf<'ObjectExpression'>): Evaluated {
	const object: Record<string, unknown> = {};
	for (const property of node.properties) {
		if (property.type === 'SpreadElement' || property.kind !== 'init') return NOT_STATIC;
		const key = propertyKey(property);
		const value = evaluateNode(property.value);
		if (key === undefined || value === NOT_STATIC) return NOT_STATIC;
		object[key] = value;
	}
	return object;
}

function evaluateNode(node: Node | null): Evaluated {
	switch (node?.type) {
		case 'Literal':
			return 'regex' in node || 'bigint' in node ? NOT_STATIC : node.value;
		case 'TemplateLiteral':
			return node.expressions.length === 0
				? node.quasis.map((quasi) => quasi.value.cooked ?? '').join('')
				: NOT_STATIC;
		case 'Identifier':
			return node.name === 'undefined' ? undefined : NOT_STATIC;
		case 'UnaryExpression':
			return evaluateUnary(node);
		case 'ArrayExpression':
			return evaluateArray(node);
		case 'ObjectExpression':
			return evaluateObject(node);
		default:
			return NOT_STATIC;
	}
}

/**
 * Evaluates the expression an MDX attribute or expression holds, when it is made only of literals: strings,
 * numbers, booleans, `null`, `undefined`, template literals without substitutions, and arrays and plain objects of
 * those.
 *
 * @remarks
 * An extractor reads props such as `tabs={[{ label: 'npm', code: 'npm i' }]}` without running the page's code, so
 * anything that would need a runtime, such as an identifier, a call or JSX, yields {@link NOT_STATIC}.
 */
export function evaluateStaticExpression(program: Program | null | undefined): Evaluated {
	const statement = program?.body[0];
	if (!program || program.body.length !== 1 || statement?.type !== 'ExpressionStatement') return NOT_STATIC;
	return evaluateNode(statement.expression);
}
