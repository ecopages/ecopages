import MagicString, { type SourceMap } from 'magic-string';
import type {
	ArrowFunctionExpression,
	Declaration,
	ExportDefaultDeclarationKind,
	Expression,
	Function,
	ModuleExportName,
	ObjectProperty,
	Statement,
} from 'oxc-parser';
import { parseModuleSource } from '@ecopages/core/build';

type Value = Expression | ExportDefaultDeclarationKind | Function;

type IsLocalComponent = (name: string) => boolean;

/** A component whose top-level name the refresh runtime can follow across edits. */
const isComponentName = (name: string) => /^[A-Z]/.test(name);

const exportName = (name: ModuleExportName) => (name.type === 'Literal' ? name.value : name.name);

/** The `render` option of an `eco.component({ ... })` call. */
function findRender(value: Value | null | undefined): ObjectProperty | undefined {
	if (value?.type !== 'CallExpression') return undefined;
	const { callee } = value;
	const isEcoComponent =
		callee.type === 'MemberExpression' &&
		callee.object.type === 'Identifier' &&
		callee.object.name === 'eco' &&
		callee.property.type === 'Identifier' &&
		callee.property.name === 'component';
	const [options] = value.arguments;
	if (!isEcoComponent || options?.type !== 'ObjectExpression') return undefined;
	return options.properties.find(
		(property): property is ObjectProperty =>
			property.type === 'Property' &&
			property.kind === 'init' &&
			!property.computed &&
			property.key.type === 'Identifier' &&
			property.key.name === 'render',
	);
}

/** An async or generator function is no component, and Solid does not register it. */
const isFunction = (value: Value | null | undefined): value is Function | ArrowFunctionExpression =>
	(value?.type === 'ArrowFunctionExpression' ||
		value?.type === 'FunctionExpression' ||
		value?.type === 'FunctionDeclaration') &&
	!value.async &&
	!(value.type !== 'ArrowFunctionExpression' && value.generator);

/** Whether Solid can put a new version of `value` in place of the old one. */
function isComponent(value: Value | null | undefined, isLocalComponent: IsLocalComponent): boolean {
	if (value?.type === 'Identifier') return isLocalComponent(value.name);
	const render = findRender(value);
	if (!render) return isFunction(value);
	return isFunction(render.value) || isComponent(render.value, isLocalComponent);
}

/** The value of each top-level function and constant. */
function collectLocals(statements: readonly Statement[]): Map<string, Value | null> {
	const locals = new Map<string, Value | null>();
	for (const statement of statements) {
		const isExport = statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration';
		const declaration = isExport ? statement.declaration : statement;
		if (declaration?.type === 'FunctionDeclaration' && declaration.id) locals.set(declaration.id.name, declaration);
		if (declaration?.type !== 'VariableDeclaration' || declaration.kind !== 'const') continue;
		for (const { id, init } of declaration.declarations) if (id.type === 'Identifier') locals.set(id.name, init);
	}
	return locals;
}

/** A default export is known by its name, so a function without one is not registered. */
function isDefaultComponent(value: ExportDefaultDeclarationKind, isLocalComponent: IsLocalComponent): boolean {
	if (value.type === 'FunctionDeclaration') return isLocalComponent(value.id?.name ?? '');
	return !isFunction(value) && isComponent(value, isLocalComponent);
}

function readDeclarationExports(declaration: Declaration, isLocalComponent: IsLocalComponent): boolean[] {
	switch (declaration.type) {
		case 'TSTypeAliasDeclaration':
		case 'TSInterfaceDeclaration':
			return [];
		case 'FunctionDeclaration':
			return [isLocalComponent(declaration.id?.name ?? '')];
		case 'VariableDeclaration':
			return declaration.declarations.map(({ id }) => id.type === 'Identifier' && isLocalComponent(id.name));
		default:
			return [false];
	}
}

/** For each value a statement exports, whether it is a component. A type is no value. */
function readExports(statement: Statement, isLocalComponent: IsLocalComponent): boolean[] {
	switch (statement.type) {
		case 'ExportAllDeclaration':
			return statement.exportKind === 'type' ? [] : [false];
		case 'ExportDefaultDeclaration':
			if (statement.declaration.type === 'TSInterfaceDeclaration') return [];
			return [isDefaultComponent(statement.declaration, isLocalComponent)];
		case 'ExportNamedDeclaration':
			if (statement.exportKind === 'type') return [];
			if (statement.declaration) return readDeclarationExports(statement.declaration, isLocalComponent);
			return statement.specifiers
				.filter(({ exportKind }) => exportKind !== 'type')
				.map(({ local }) => statement.source === null && isLocalComponent(exportName(local)));
		default:
			return [];
	}
}

/**
 * Whether an edit to the module can be applied in place: every value it exports is a component Solid registers.
 *
 * @remarks
 * Any other value may be in use outside a component, where nothing runs again.
 */
export function exportsOnlyComponents(file: string, code: string): boolean {
	const { program, errors } = parseModuleSource(file, code);
	if (errors.length > 0) return false;
	const locals = collectLocals(program.body);
	const visited = new Set<string>();
	const isLocalComponent = (name: string): boolean => {
		if (!isComponentName(name)) return false;
		if (visited.has(name)) return false;
		visited.add(name);
		const result = isComponent(locals.get(name), isLocalComponent);
		visited.delete(name);
		return result;
	};
	const exported = program.body.flatMap((statement) => readExports(statement, isLocalComponent));
	return exported.length > 0 && exported.every(Boolean);
}

/** The components a statement declares, each with the name it is known by. */
function readDeclarations(statement: Statement): { name: string; value: Value | null }[] {
	if (statement.type === 'ExportDefaultDeclaration') return [{ name: 'default', value: statement.declaration }];
	const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
	if (declaration?.type !== 'VariableDeclaration') return [];
	return declaration.declarations.flatMap(({ id, init }) =>
		id.type === 'Identifier' ? [{ name: id.name, value: init }] : [],
	);
}

/**
 * Prepares a module for Solid's refresh transform: it gets the hot module object the transform's output reads, and
 * the `render` of each top-level `eco.component` creates a component with a name.
 *
 * @remarks
 * The transform registers functions with a component name, and cannot see one inside a call, so an inline `render`
 * moves above the statement. The refresh runtime replaces only what `createComponent` created, and an Eco Component
 * calls its `render`, so that call goes through `createComponent`.
 */
export function prepareRefresh(file: string, code: string, refreshPackage: string): { code: string; map: SourceMap } {
	const source = new MagicString(code);
	source.prepend(
		[
			`import { createHotModule as __ecoCreateHotModule } from ${JSON.stringify(refreshPackage)};`,
			`import { createComponent as __ecoCreateComponent } from '@solidjs/web';`,
			'import.meta.hot = __ecoCreateHotModule(import.meta.url);\n',
		].join('\n'),
	);
	const create = (component: string) => `(props) => __ecoCreateComponent(${component}, props)`;
	for (const statement of parseModuleSource(file, code).program.body) {
		for (const { name, value } of readDeclarations(statement)) {
			const render = findRender(value);
			if (!render) continue;
			const { start, end } = render.value;
			if (render.value.type === 'Identifier') {
				const created = create(render.value.name);
				source.overwrite(start, end, render.shorthand ? `render: ${created}` : created);
				continue;
			}
			if (!isFunction(render.value)) continue;
			const hoisted = `EcoRender_${name}`;
			source.overwrite(render.start, start, `render: ${create(hoisted)}`);
			source.prependRight(start, `const ${hoisted} = ${render.method ? 'function ' : ''}`);
			source.appendLeft(end, ';\n');
			source.move(start, end, statement.start);
		}
	}
	return { code: source.toString(), map: source.generateMap({ source: file, includeContent: true, hires: true }) };
}
