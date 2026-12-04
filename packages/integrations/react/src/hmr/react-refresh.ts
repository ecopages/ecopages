/**
 * The server half of React Fast Refresh in `ecopages dev`: the compile of a refreshable module and the update an
 * edit to it sends.
 *
 * @remarks
 * The browser half is `@ecopages/react/refresh`, which every compiled module imports, and
 * `@ecopages/react/refresh-setup`, which installs React's DevTools hook before React DOM loads.
 *
 * @module
 */

import MagicString from 'magic-string';
import type {
	CallExpression,
	Declaration,
	Expression,
	ExportDefaultDeclarationKind,
	ModuleExportName,
	ObjectProperty,
	Statement,
} from 'oxc-parser';
import { transform } from 'rolldown/utils';
import { parseModuleSource } from '@ecopages/core/build';
import {
	isProductionRuntime,
	type ClientBridgeEvent,
	type EcoBuildPlugin,
	type HmrAction,
} from '@ecopages/core/integration';
import { REACT_PACKAGE } from '../bundling/bootstrap-package-paths.ts';
import { toRealPath } from '../client-graph/foreign-jsx-reach.ts';

export const REACT_REFRESH_PACKAGE = '@ecopages/react/refresh';
export const REACT_REFRESH_SETUP_PACKAGE = '@ecopages/react/refresh-setup';

/**
 * Whether React Refresh can run in this process: it cannot under a production `NODE_ENV`.
 *
 * @remarks
 * The browser graphs define `process.env.NODE_ENV` from the process, and React Refresh follows it at every level:
 * `react-refresh/runtime`, the only entry its package exports, loads a production file that throws, its development
 * file does nothing under a production `NODE_ENV`, and React DOM's production build has no refresh support. A host
 * that runs in watch mode under a production `NODE_ENV` therefore compiles without React Refresh and links no setup
 * script, so a component edit takes the Page update. `ecopages dev` always runs under `development`.
 */
export function usesReactRefresh(): boolean {
	return !isProductionRuntime();
}

/** The browser modules React Refresh loads, which the development vendor graph builds up front. */
export const REACT_REFRESH_PACKAGES = [REACT_REFRESH_PACKAGE, REACT_REFRESH_SETUP_PACKAGE] as const;

/**
 * The identifiers the refresh transform calls, bound by the code {@link createReactRefreshPlugin} appends.
 *
 * @remarks
 * Module-local, so a compiled module references no global; `$RefreshReg$` and `$RefreshSig$` are a bundler
 * convention, not React's.
 */
const REFRESH_REG = '__ecoRefreshReg';
const REFRESH_SIG = '__ecoRefreshSig';
const REFRESH_COMPONENT = '__ecoRefreshComponent';
const REFRESH_RENDER = '__ecoRefreshRender';

/**
 * The code appended to a refreshable module.
 *
 * @remarks
 * Import declarations are hoisted, and the registration function is a function declaration, so the calls the
 * transform places above it, as each component is defined, find them bound. `acceptModule` runs last, once every
 * export is initialized.
 */
const REFRESH_EPILOGUE = [
	`import { register as __ecoRefreshRegister, createSignatureFunctionForTransform as ${REFRESH_SIG}, registerComponentRender as ${REFRESH_RENDER}, registerComponent as ${REFRESH_COMPONENT}, acceptModule as __ecoRefreshAccept } from '${REACT_REFRESH_PACKAGE}';`,
	`function ${REFRESH_REG}(type, id) { __ecoRefreshRegister(type, import.meta.url, id); }`,
	'__ecoRefreshAccept(import.meta.url);',
].join('\n');

/**
 * Compiles the module at `sourcePath` with React Refresh: each component is registered under a family that its later
 * versions share, and each hook-using component carries the signature of its hooks.
 *
 * @remarks
 * The module leaves this plugin as JavaScript, so the bundler's own transform finds no JSX or TypeScript left. It
 * runs last, after the plugins that rewrite the module's imports. Only `sourcePath` is transformed: a dev compile
 * holds one module, and its imports stay external. Paths compare with symbolic links resolved, since the bundler
 * names a module by its real path. JSX imports its runtime from React unless the module names another source in a
 * `@jsxImportSource` pragma. A component declared with `eco.component` is registered too; see
 * {@link registerEcoComponents}.
 */
export function createReactRefreshPlugin(sourcePath: string): EcoBuildPlugin {
	const modulePath = toRealPath(sourcePath);
	return {
		name: 'ecopages-react-refresh',
		environments: ['browser'],
		setup(build) {
			build.transform({ filter: /\.[jt]sx(?:\?.*)?$/ }, async (code, id) => {
				if (toRealPath(id.replace(/[?#].*$/, '')) !== modulePath) return undefined;
				const registered = registerEcoComponents(sourcePath, code);
				const result = await transform(sourcePath, registered?.code ?? code, {
					lang: sourcePath.endsWith('.jsx') ? 'jsx' : 'tsx',
					sourceType: 'module',
					sourcemap: true,
					inputMap: registered?.map,
					tsconfig: true,
					jsx: {
						runtime: 'automatic',
						development: true,
						importSource: REACT_PACKAGE,
						refresh: { refreshReg: REFRESH_REG, refreshSig: REFRESH_SIG },
					},
				});
				const [error] = result.errors;
				if (error) throw error;
				return { code: `${result.code}\n${REFRESH_EPILOGUE}\n`, map: result.map };
			});
		},
	};
}

/**
 * Registers each top-level `eco.component` declaration of a module with React Refresh, under the name of its binding,
 * or `default` for an exported default.
 *
 * @remarks
 * The refresh transform registers only functions it reads as components, and `eco.component` takes an object, so
 * without this its component would be a new type on every edit and the module could not refresh. Two calls from
 * `@ecopages/react/refresh` are inserted around the declaration:
 * `registerComponentRender` around the value of its `render` property, and `registerComponent` around the call:
 * `__ecoRefreshComponent(import.meta.url, "Card", eco.component({ render: __ecoRefreshRender(import.meta.url, "Card", ...) }))`.
 * The `eco.component` call and its options object stay as they were, since core's identity plugin, which runs after
 * this one, reads them. The names follow the transform's, so a binding it also registers, one rendered as JSX in the
 * module, joins the same family.
 *
 * A declaration is left to the Page update when its `render` is not a property of an options object literal, or is
 * an async or generator method, and so is an `eco.component` call inside another expression, as the transform
 * leaves a component it cannot name. Only text is inserted, and the map leads back to `code`.
 */
function registerEcoComponents(sourcePath: string, code: string): { code: string; map: SourceMapInput } | undefined {
	if (!code.includes('eco.component')) return undefined;
	const declarations = parseModuleSource(sourcePath, code).program.body.flatMap(collectEcoComponentDeclarations);
	if (declarations.length === 0) return undefined;

	const source = new MagicString(code);
	for (const { call, render, name } of declarations) {
		const familyArguments = `import.meta.url, ${JSON.stringify(name)}`;
		source.appendLeft(call.start, `${REFRESH_COMPONENT}(${familyArguments}, `);
		source.appendRight(call.end, ')');
		if (render.method) {
			source.overwrite(
				render.key.start,
				render.key.end,
				`render: ${REFRESH_RENDER}(${familyArguments}, function render`,
			);
			source.appendRight(render.end, ')');
		} else if (render.shorthand) {
			source.appendLeft(render.start, `render: ${REFRESH_RENDER}(${familyArguments}, `);
			source.appendRight(render.end, ')');
		} else {
			source.appendLeft(render.value.start, `${REFRESH_RENDER}(${familyArguments}, `);
			source.appendRight(render.value.end, ')');
		}
	}
	const { version, sources, names, mappings } = source.generateMap({ hires: true, source: sourcePath });
	return { code: source.toString(), map: { version, sources, names, mappings, sourcesContent: [code] } };
}

/**
 * Whether every value the module exports is a component: a capitalized function declaration, or a capitalized
 * `const` holding a function, an `eco.component` call or a `memo` or `forwardRef` call. Type exports are ignored.
 *
 * @remarks
 * Only then does an edit to the module reach a page through components alone, which React Refresh renders again in
 * place. Any other export, such as a constant, a hook, a class, a re-export or `export *`, can print into server
 * HTML the browser cannot update, so the module is reported as not component-only, as is one that fails to parse.
 */
export function exportsOnlyComponents(sourcePath: string, code: string): boolean {
	const { program, errors } = parseModuleSource(sourcePath, code);
	if (errors.length > 0) return false;
	const locals = new Map<string, Declaration | Expression | null>();
	for (const statement of program.body) {
		const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
		if (declaration?.type === 'FunctionDeclaration' && declaration.id) locals.set(declaration.id.name, declaration);
		if (declaration?.type === 'VariableDeclaration' && declaration.kind === 'const') {
			for (const declarator of declaration.declarations) {
				if (declarator.id.type === 'Identifier') locals.set(declarator.id.name, declarator.init);
			}
		}
	}
	const isLocalComponent = (name: string) => isComponentName(name) && isComponentValue(locals.get(name) ?? null);

	return program.body.every((statement) => {
		switch (statement.type) {
			case 'ExportAllDeclaration':
				return statement.exportKind === 'type';
			case 'ExportDefaultDeclaration': {
				const value = statement.declaration;
				if (value.type === 'Identifier') return isLocalComponent(value.name);
				return value.type === 'FunctionDeclaration' || isComponentValue(value as Expression);
			}
			case 'ExportNamedDeclaration': {
				if (statement.exportKind === 'type') return true;
				const { declaration } = statement;
				if (!declaration) {
					return statement.specifiers.every(
						(specifier) =>
							specifier.exportKind === 'type' ||
							(statement.source === null &&
								isComponentName(exportName(specifier.exported)) &&
								isLocalComponent(exportName(specifier.local))),
					);
				}
				if (declaration.type === 'FunctionDeclaration') {
					return declaration.id !== null && isComponentName(declaration.id.name);
				}
				if (declaration.type === 'VariableDeclaration') {
					return (
						declaration.kind === 'const' &&
						declaration.declarations.every(
							(declarator) =>
								declarator.id.type === 'Identifier' &&
								isComponentName(declarator.id.name) &&
								isComponentValue(declarator.init),
						)
					);
				}
				return declaration.type === 'TSTypeAliasDeclaration' || declaration.type === 'TSInterfaceDeclaration';
			}
			default:
				return true;
		}
	});
}

function exportName(name: ModuleExportName): string {
	return name.type === 'Literal' ? name.value : name.name;
}

function isComponentName(name: string): boolean {
	return /^[A-Z]/.test(name);
}

function isComponentValue(value: Declaration | Expression | null): boolean {
	if (!value) return false;
	if (value.type === 'FunctionDeclaration') return true;
	if (value.type === 'ArrowFunctionExpression' || value.type === 'FunctionExpression') return true;
	if (value.type !== 'CallExpression') return false;
	return isEcoComponentCallee(value.callee) || isReactWrapperCallee(value.callee);
}

function isReactWrapperCallee(callee: Expression): boolean {
	const name =
		callee.type === 'Identifier'
			? callee.name
			: callee.type === 'MemberExpression' && !callee.computed && callee.property.type === 'Identifier'
				? callee.property.name
				: undefined;
	return name === 'memo' || name === 'forwardRef';
}

type SourceMapInput = NonNullable<NonNullable<Parameters<typeof transform>[2]>['inputMap']>;

type EcoComponentDeclaration = { call: CallExpression; render: ObjectProperty; name: string };

function collectEcoComponentDeclarations(statement: Statement): EcoComponentDeclaration[] {
	if (statement.type === 'ExportDefaultDeclaration') {
		const render = findEcoComponentRender(statement.declaration);
		return render ? [{ call: statement.declaration as CallExpression, render, name: 'default' }] : [];
	}
	const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
	if (declaration?.type !== 'VariableDeclaration') return [];
	return declaration.declarations.flatMap((declarator) => {
		const render = declarator.id.type === 'Identifier' ? findEcoComponentRender(declarator.init) : undefined;
		return render && declarator.id.type === 'Identifier'
			? [{ call: declarator.init as CallExpression, render, name: declarator.id.name }]
			: [];
	});
}

/**
 * The `render` property of `value` when it is an `eco.component` call whose options are an object literal that
 * names its `render` as a property, shorthand or plain method.
 */
function findEcoComponentRender(value: Expression | ExportDefaultDeclarationKind | null): ObjectProperty | undefined {
	if (value?.type !== 'CallExpression' || !isEcoComponentCallee(value.callee)) return undefined;
	const [options] = value.arguments;
	if (options?.type !== 'ObjectExpression') return undefined;
	const render = options.properties.find(
		(property): property is ObjectProperty =>
			property.type === 'Property' &&
			!property.computed &&
			property.kind === 'init' &&
			property.key.type === 'Identifier' &&
			property.key.name === 'render',
	);
	if (!render) return undefined;
	if (render.method && render.value.type === 'FunctionExpression' && (render.value.async || render.value.generator)) {
		return undefined;
	}
	return render;
}

function isEcoComponentCallee(callee: Expression): boolean {
	return (
		callee.type === 'MemberExpression' &&
		!callee.computed &&
		callee.object.type === 'Identifier' &&
		callee.object.name === 'eco' &&
		callee.property.type === 'Identifier' &&
		callee.property.name === 'component'
	);
}

/**
 * Sends an edit as an `update` of the module at `moduleUrl`, with the events of `pageUpdate` as its fallback.
 *
 * @remarks
 * The module's own handler applies the update with React Refresh, or declines it when the module does not export
 * only components; the client then applies the fallback. An update of the module itself is left out of the
 * fallback, which would only run the handlers that declined it again.
 */
export function withRefreshUpdate(moduleUrl: string, pageUpdate: HmrAction): HmrAction {
	const fallback: ClientBridgeEvent[] =
		pageUpdate.type === 'broadcast'
			? (pageUpdate.events ?? []).filter((event) => event.type !== 'update' || event.path !== moduleUrl)
			: [];
	return {
		type: 'broadcast',
		events: [
			{
				type: 'update',
				path: moduleUrl,
				timestamp: Date.now(),
				...(fallback.length > 0 ? { fallback } : {}),
			},
		],
	};
}
