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

/** Visits what of `node` runs as its module loads: all but the code of functions and the fields of instances. */
export function walkLoadTime(node: AstNode, visit: (node: AstNode) => void): void {
	visit(node);
	if (/Function/.test(node.type) || (node.type === 'PropertyDefinition' && !node.static)) return;
	for (const child of runtimeChildren(node)) walkLoadTime(child, visit);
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

/** The module an `import()` or a `require()` names, when its argument is text and not computed. */
export function readLoadedModule(node: AstNode): { specifier: string; isRequire: boolean } | undefined {
	const isRequire = node.type === 'CallExpression' && nameOf(node.callee) === 'require';
	const source = isRequire ? (node.arguments as AstNode[])[0] : node.type === 'ImportExpression' && node.source;
	const specifier = readText(source);
	return specifier === undefined ? undefined : { specifier, isRequire };
}

/** The value of a string literal, or of a template with nothing to fill in, which minifiers write in its place. */
function readText(node: unknown): string | undefined {
	if (!isNode(node)) return undefined;
	if (node.type !== 'TemplateLiteral') return typeof node.value === 'string' ? node.value : undefined;
	const [quasi, ...others] = node.quasis as { value: { cooked?: string } }[];
	return others.length === 0 ? quasi?.value.cooked : undefined;
}
