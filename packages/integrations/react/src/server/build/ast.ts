/** A node of the parsed source, read by its shape: the parser's own types name every kind of node. */
export type AstNode = { type: string; start: number; end: number; [key: string]: unknown };

export function isNode(value: unknown): value is AstNode {
	return typeof value === 'object' && value !== null && typeof (value as AstNode).type === 'string';
}

export function childNodes(node: AstNode): AstNode[] {
	return Object.values(node).flatMap((value) =>
		Array.isArray(value) ? value.filter(isNode) : isNode(value) ? [value] : [],
	);
}

export function walk(node: AstNode, visit: (node: AstNode) => void): void {
	visit(node);
	for (const child of childNodes(node)) walk(child, visit);
}

/** The nodes of an expression or statement that run, leaving out types and names that are not references. */
export function runtimeChildren(node: AstNode): AstNode[] {
	const skipped: unknown[] = [];
	if (node.type === 'MemberExpression' && !node.computed) skipped.push(node.property);
	if (['Property', 'MethodDefinition', 'PropertyDefinition'].includes(node.type) && !node.computed) {
		if (!node.shorthand) skipped.push(node.key);
	}
	if (node.type === 'JSXAttribute') skipped.push(node.name);
	return childNodes(node).filter(
		(child) => !skipped.includes(child) && (!child.type.startsWith('TS') || isNode(child.expression)),
	);
}

export function unwrap(node: unknown): AstNode | undefined {
	let current = node;
	while (
		isNode(current) &&
		['TSAsExpression', 'TSSatisfiesExpression', 'ParenthesizedExpression', 'TSNonNullExpression'].includes(
			current.type,
		)
	) {
		current = current.expression;
	}
	return isNode(current) ? current : undefined;
}

export function nameOf(node: unknown): string | undefined {
	if (!isNode(node)) return undefined;
	const name = node.name ?? node.value;
	return typeof name === 'string' ? name : undefined;
}

/** A name of another module. `*` stands for the module itself. */
export type ImportedName = { from: string; imported: string };

/** The local names a module imports, each with the package and the name it stands for there. */
export function readImports(program: AstNode): Map<string, ImportedName> {
	const imports = new Map<string, ImportedName>();
	for (const statement of program.body as AstNode[]) {
		if (statement.type !== 'ImportDeclaration' || statement.importKind === 'type') continue;
		const from = String((statement.source as AstNode).value);
		for (const specifier of statement.specifiers as AstNode[]) {
			const local = nameOf(specifier.local);
			if (!local || specifier.importKind === 'type') continue;
			const isDefault = specifier.type === 'ImportDefaultSpecifier';
			imports.set(local, { from, imported: nameOf(specifier.imported) ?? (isDefault ? 'default' : '*') });
		}
	}
	return imports;
}
