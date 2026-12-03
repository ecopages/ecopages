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
import type { CallExpression, Expression, ExportDefaultDeclarationKind, Statement } from 'oxc-parser';
import { transform } from 'rolldown/utils';
import { parseModuleSource } from '@ecopages/core/build';
import type { ClientBridgeEvent, EcoBuildPlugin, HmrAction } from '@ecopages/core/integration';
import { REACT_PACKAGE } from '../bundling/bootstrap-package-paths.ts';
import { toRealPath } from '../client-graph/foreign-jsx-reach.ts';

export const REACT_REFRESH_PACKAGE = '@ecopages/react/refresh';
export const REACT_REFRESH_SETUP_PACKAGE = '@ecopages/react/refresh-setup';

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

/**
 * The code appended to a refreshable module.
 *
 * @remarks
 * Import declarations are hoisted, and the registration function is a function declaration, so the calls the
 * transform places above it, as each component is defined, find them bound. `acceptModule` runs last, once every
 * export is initialized.
 */
const REFRESH_EPILOGUE = [
	`import { register as __ecoRefreshRegister, createSignatureFunctionForTransform as ${REFRESH_SIG}, withComponentRegistration as ${REFRESH_COMPONENT}, acceptModule as __ecoRefreshAccept } from '${REACT_REFRESH_PACKAGE}';`,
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
 * Registers each top-level `eco.component` declaration of a module with React Refresh: the factory of the call is
 * wrapped by `withComponentRegistration` from `@ecopages/react/refresh`, under the name of its binding, or `default`
 * for an exported default.
 *
 * @remarks
 * The refresh transform registers only functions it reads as components, and `eco.component` takes an object, so
 * without this its component would be a new type on every edit and the module could not refresh. The names follow
 * the transform's, so a binding it also registers, one rendered as JSX in the module, joins the same family. An
 * `eco.component` call inside another expression is left alone, as the transform leaves components it cannot name.
 * Only text is inserted, and the map leads back to `code`.
 */
function registerEcoComponents(sourcePath: string, code: string): { code: string; map: SourceMapInput } | undefined {
	if (!code.includes('eco.component')) return undefined;
	const declarations = parseModuleSource(sourcePath, code).program.body.flatMap(collectEcoComponentDeclarations);
	if (declarations.length === 0) return undefined;

	const source = new MagicString(code);
	for (const { call, name } of declarations) {
		source.appendLeft(call.callee.start, `${REFRESH_COMPONENT}(`);
		source.appendRight(call.callee.end, `, import.meta.url, ${JSON.stringify(name)})`);
	}
	const { version, sources, names, mappings } = source.generateMap({ hires: true, source: sourcePath });
	return { code: source.toString(), map: { version, sources, names, mappings, sourcesContent: [code] } };
}

type SourceMapInput = NonNullable<NonNullable<Parameters<typeof transform>[2]>['inputMap']>;

function collectEcoComponentDeclarations(statement: Statement): Array<{ call: CallExpression; name: string }> {
	if (statement.type === 'ExportDefaultDeclaration') {
		return isEcoComponentCall(statement.declaration) ? [{ call: statement.declaration, name: 'default' }] : [];
	}
	const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
	if (declaration?.type !== 'VariableDeclaration') return [];
	return declaration.declarations.flatMap((declarator) =>
		declarator.id.type === 'Identifier' && isEcoComponentCall(declarator.init)
			? [{ call: declarator.init, name: declarator.id.name }]
			: [],
	);
}

function isEcoComponentCall(value: Expression | ExportDefaultDeclarationKind | null): value is CallExpression {
	if (value?.type !== 'CallExpression') return false;
	const callee = value.callee;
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
