import { parseModuleSource } from '@ecopages/core/build';
import type { EcoBuildPlugin } from '@ecopages/core/integration/build';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import MagicString from 'magic-string';
import { isNode, nameOf, walk, type AstNode } from './ast.ts';
import { findDeclaringImport, SERVER_COMPONENT, SERVER_FUNCTION, SERVER_PACKAGE } from './find-calls.ts';

/** The values `@ecopages/react/server` exports. Its other names are types, whose imports the compiler removes. */
export const SERVER_VALUES: ReadonlySet<string> = new Set([SERVER_COMPONENT, SERVER_FUNCTION, 'anyone']);

const thisFile = path.fromFileUrl(import.meta.url);
const serverEntry = path.resolve(path.dirname(thisFile), `../index${path.extname(thisFile)}`);

const isServerPackage = (node: unknown): boolean =>
	isNode(node) &&
	(node.type === 'TemplateLiteral'
		? (node.quasis as { value: { cooked?: string } }[]).map(({ value }) => value.cooked).join() === SERVER_PACKAGE
		: node.value === SERVER_PACKAGE);

const isTypeSpecifier = (specifier: AstNode): boolean =>
	specifier.importKind === 'type' || specifier.exportKind === 'type';

/** What a module takes from `@ecopages/react/server`. */
type ServerImports = {
	/** Whether a value of it is among that. */
	values: boolean;
	/** The statements whose names are all marked `type`, each of which a compiler may keep as an import of nothing. */
	typeStatements: AstNode[];
};

function readServerImports(program: AstNode): ServerImports {
	const found: ServerImports = { values: false, typeStatements: [] };
	walk(program, (node) => {
		if (!/^(?:Import|Export)/.test(node.type) || !isServerPackage(node.source)) return;
		if (node.importKind === 'type' || node.exportKind === 'type') return;
		const specifiers = Array.isArray(node.specifiers) ? (node.specifiers as AstNode[]) : [];
		if (specifiers.length > 0 && specifiers.every(isTypeSpecifier)) {
			found.typeStatements.push(node);
			return;
		}
		found.values ||=
			specifiers.length === 0 ||
			specifiers.some((specifier) => {
				if (isTypeSpecifier(specifier)) return false;
				const name = nameOf(node.type === 'ImportDeclaration' ? specifier.imported : specifier.local);
				return name === undefined || name === 'default' || SERVER_VALUES.has(name);
			});
	});
	return found;
}

function explain(subject: string, enabled: boolean): string {
	return enabled
		? `${subject} '${SERVER_PACKAGE}' into browser code, where nothing it declares may run. Use it only in a .ts or .tsx file of the app that exports server components and server functions, and import those from there.`
		: `${subject} '${SERVER_PACKAGE}' into browser code while server components are off, so the code of a server function would reach the browser. Set reactPlugin({ experimental: { serverComponents: true } }) in eco.config.ts, or import it in server code only.`;
}

/**
 * Refuses a module of browser code whose author's `source` could declare a server component or function, while server
 * components are off.
 *
 * @remarks
 * React's boundary calls it before it takes server-only code out, or its own error about such an import would come
 * first and not name the option.
 */
export function refuseDeclaringModule(file: string, source: string): undefined {
	if (findDeclaringImport(file, source)) throw new Error(explain(`${file} brings`, false));
}

/**
 * Refuses `@ecopages/react/server` in a browser build or a development module.
 *
 * @remarks
 * A module that declares a server function holds its code. With server components on, a stub takes the place of such a
 * module before this plugin sees it, so what still imports the package was not replaced. With them off, nothing
 * replaces it.
 *
 * The first check reads each module, so its error names the importing file. The second refuses the package's own entry,
 * so an alias, a `require()` or an installed package that leads to it fails as well.
 *
 * With them off it also reads the file. Another Integration takes server-only code out before this plugin runs, and a
 * function that needs such code goes with it, import and all: what is left would be a button that calls `undefined`.
 *
 * @param enabled - Whether server components are on, which the message depends on.
 */
export function createServerImportGuardPlugin(enabled: boolean): EcoBuildPlugin {
	return {
		name: 'ecopages-react-server-import-guard',
		environments: ['browser'],
		setup(build) {
			build.transform({ filter: /^[^\0]/, exclude: /\/node_modules\// }, (code, id) => {
				const file = id.replace(/[?#].*$/, '');
				const isScript = /\.[cm]?[jt]sx?$/.test(file);
				if (!enabled && isScript && fileSystem.exists(file)) {
					refuseDeclaringModule(file, fileSystem.readFileSync(file));
				}
				if (!code.includes(SERVER_PACKAGE)) return undefined;
				const { program } = parseModuleSource(isScript ? file : `${file}.jsx`, code);
				const { values, typeStatements } = readServerImports(program as unknown as AstNode);
				if (values) throw new Error(explain(`${file} brings`, enabled));
				if (typeStatements.length === 0) return undefined;
				const source = new MagicString(code, { filename: id });
				for (const { start, end } of typeStatements) source.remove(start, end);
				return {
					code: source.toString(),
					map: source.generateMap({ source: id, includeContent: true, hires: 'boundary' }),
				};
			});
			build.transform({ filter: /\/server\/index\.[jt]s$/ }, (_code, id) => {
				if (id.replace(/[?#].*$/, '') !== serverEntry) return undefined;
				throw new Error(explain('An alias, a require() or an installed package brings', enabled));
			});
		},
	};
}
