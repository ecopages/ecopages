import type { EcoBuildPluginBuilder } from '@ecopages/core/integration/build';
import {
	isNodeBuiltinSpecifier,
	parseModuleSource,
	resolveBarePackageBrowserEntry,
	resolveProjectModulePath,
} from '@ecopages/core/build';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { childNodes, isNode, nameOf, readImports, type AstNode, type ImportedName } from './ast.ts';
import { explainBrowserCode } from '../runtime/browser-code-message.ts';
import { readModuleOutline, ServerComponentsError, type ModuleOutline } from './find-calls.ts';

const SOURCE_FILE = /\.[cm]?[jt]sx?$/;
const ALL = '*';

type Export = { local: string } | ImportedName;

/** The top level of a module: what each name stands for, and the statements that run whatever is imported. */
type ServerModule = {
	source: string;
	imports: ReadonlyMap<string, ImportedName>;
	declarations: ReadonlyMap<string, AstNode>;
	exports: ReadonlyMap<string, Export>;
	stars: readonly string[];
	statements: readonly AstNode[];
	islands: ModuleOutline['islands'];
};

/** A module a part renders in the browser too: the islands `names` it exports, or all of a `'use client'` module. */
export type ClientModuleUse = { file: string; names: string[] | undefined };

function readServerModule(file: string, source: string, islands: ModuleOutline['islands']): ServerModule {
	const program = parseModuleSource(file, source).program as unknown as AstNode;
	const declarations = new Map<string, AstNode>();
	const exports = new Map<string, Export>();
	const stars: string[] = [];
	const statements: AstNode[] = [];
	const declare = (declaration: AstNode): string[] => {
		if (declaration.type !== 'VariableDeclaration') {
			const name = nameOf(declaration.id);
			if (!name) return [];
			declarations.set(name, declaration);
			return [name];
		}
		return (declaration.declarations as AstNode[]).flatMap((declarator) =>
			boundNames(declarator.id as AstNode).map((name) => {
				declarations.set(name, declarator);
				return name;
			}),
		);
	};
	const declareDefault = (declaration: AstNode): void => {
		const [name] = /Declaration$/.test(declaration.type) ? declare(declaration) : [];
		if (!name) declarations.set('default', declaration);
		exports.set('default', { local: name ?? 'default' });
	};
	const exportNames = (statement: AstNode, from: string | undefined): void => {
		for (const specifier of (statement.specifiers ?? []) as AstNode[]) {
			const local = nameOf(specifier.local)!;
			exports.set(nameOf(specifier.exported)!, from ? { from, imported: local } : { local });
		}
		if (!isNode(statement.declaration)) return;
		for (const name of declare(statement.declaration)) exports.set(name, { local: name });
	};
	for (const statement of program.body as AstNode[]) {
		if (statement.type === 'ImportDeclaration' || statement.exportKind === 'type') continue;
		const from = isNode(statement.source) ? String(statement.source.value) : undefined;
		if (statement.type === 'ExportAllDeclaration') {
			const name = nameOf(statement.exported);
			if (name) exports.set(name, { from: from!, imported: ALL });
			else stars.push(from!);
		} else if (statement.type === 'ExportDefaultDeclaration') {
			declareDefault(statement.declaration as AstNode);
		} else if (statement.type === 'ExportNamedDeclaration') {
			exportNames(statement, from);
		} else if (/Declaration$/.test(statement.type)) {
			declare(statement);
		} else {
			statements.push(statement);
		}
	}
	return { source, imports: readImports(program), declarations, exports, stars, statements, islands };
}

function boundNames(pattern: AstNode): string[] {
	if (pattern.type === 'Identifier') return [String(pattern.name)];
	if (pattern.type === 'Property') return boundNames(pattern.value as AstNode);
	return childNodes(pattern).flatMap(boundNames);
}

/** The nodes of an expression or statement that run, leaving out types and names that are not references. */
function runtimeChildren(node: AstNode): AstNode[] {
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

/**
 * Finds the islands and client modules a server module can render, and refuses browser code outside them.
 *
 * @remarks
 * It follows names, not files: from the module's own code to each import that code uses, and there to the declaration
 * behind that name. So a file or a barrel may hold both kinds of component, and only the one a part uses counts. It
 * stops at an island and a `'use client'` module, which run in the browser too, and at an installed package. Every file it reads is watched,
 * so an edit there checks the part again.
 *
 * A hook or an event handler it reaches would do nothing: a part's code is never in the browser, and plain HTML would
 * show a dead button with no error.
 *
 * @throws {ServerComponentsError} For a hook of React or an event handler on an HTML element.
 */
export async function walkServerModule(
	build: Pick<EcoBuildPluginBuilder, 'resolve' | 'addWatchFile'>,
	entry: string,
	rootDir: string,
): Promise<{ clientModules: ClientModuleUse[] }> {
	const modules = new Map<string, ServerModule>();
	const clientFiles = new Set<string>();
	const usedIslands = new Map<string, Set<string>>();
	const requested = new Set<string>();
	const queue: { file: string; name: string }[] = [{ file: entry, name: ALL }];

	const request = async (importer: string, { from, imported }: ImportedName): Promise<void> => {
		if (isNodeBuiltinSpecifier(from) || from.startsWith('@ecopages/')) return;
		const file = await resolveSource(build, rootDir, from, importer);
		if (!file || !SOURCE_FILE.test(file) || file.includes('/node_modules/')) return;
		if (fileSystem.exists(file)) queue.push({ file, name: imported });
	};

	/** Records the island behind `name`, if it is one, which the server code around it then only refers to. */
	const useIsland = (file: string, module: ServerModule, name: string): boolean => {
		if (!module.islands.has(name)) return false;
		const exported = module.islands.get(name);
		if (exported === undefined || file === entry) {
			const { start } = module.declarations.get(name)!;
			throw new ServerComponentsError(
				file,
				module.source,
				start,
				`${name} is an island a server component renders, and the browser cannot load it from here. Export it from a file of its own, without server components.`,
			);
		}
		usedIslands.set(file, (usedIslands.get(file) ?? new Set()).add(exported));
		return true;
	};

	const visit = async (file: string, module: ServerModule, node: AstNode, owner: string): Promise<void> => {
		const seen = new Set<string>();
		const pending = [{ node, owner }];
		for (let next = pending.pop(); next; next = pending.pop()) {
			assertServerCode(file, module, next.node, next.owner);
			if (next.node.type === 'ImportExpression' && isNode(next.node.source)) {
				if (typeof next.node.source.value === 'string') {
					await request(file, { from: next.node.source.value, imported: ALL });
				}
			}
			const member = readNamespaceMember(module, next.node);
			if (member) {
				await request(file, member);
				continue;
			}
			const isReference = next.node.type === 'Identifier' || next.node.type === 'JSXIdentifier';
			const name = isReference ? String(next.node.name) : undefined;
			if (name !== undefined && !seen.has(name)) {
				seen.add(name);
				const origin = module.imports.get(name);
				const declaration = module.declarations.get(name);
				if (origin) await request(file, origin);
				else if (declaration && !useIsland(file, module, name))
					pending.push({ node: declaration, owner: name });
			}
			for (const child of runtimeChildren(next.node).reverse()) pending.push({ node: child, owner: next.owner });
		}
	};

	/** Reads a module once. Its statements run whatever is imported from it, so they are checked at once. */
	const load = async (file: string): Promise<ServerModule> => {
		const known = modules.get(file);
		if (known) return known;
		const source = fileSystem.readFileSync(file);
		const { directive, islands } = readModuleOutline(file, source);
		if (file !== entry) {
			build.addWatchFile(file);
			if (directive) clientFiles.add(file);
		}
		const module = readServerModule(file, source, islands);
		modules.set(file, module);
		if (!clientFiles.has(file)) {
			for (const statement of module.statements) await visit(file, module, statement, 'This module');
		}
		return module;
	};

	const follow = async (file: string, module: ServerModule, exported: string, target?: Export): Promise<void> => {
		if (!target) {
			for (const from of module.stars) await request(file, { from, imported: exported });
			return;
		}
		const origin = 'from' in target ? target : module.imports.get(target.local);
		if (origin) return request(file, origin);
		const { local } = target as { local: string };
		const declaration = module.declarations.get(local);
		if (declaration && !useIsland(file, module, local)) await visit(file, module, declaration, local);
	};

	for (let next = queue.shift(); next; next = queue.shift()) {
		const { file, name } = next;
		if (requested.has(`${file}\0${name}`)) continue;
		requested.add(`${file}\0${name}`);
		const module = await load(file);
		if (clientFiles.has(file)) continue;
		const found = name === ALL ? [...module.exports] : [[name, module.exports.get(name)] as const];
		for (const [exported, target] of found) await follow(file, module, exported, target);
		if (name === ALL) for (const from of module.stars) await request(file, { from, imported: ALL });
	}
	const uses: ClientModuleUse[] = [
		...[...clientFiles].map((file) => ({ file, names: undefined })),
		...[...usedIslands].map(([file, names]) => ({ file, names: [...names].sort() })),
	];
	return { clientModules: uses.sort((a, b) => (a.file < b.file ? -1 : 1)) };
}

/**
 * The file an import names, or `undefined` when it is no file of this machine.
 *
 * @remarks
 * Development compiles one module at a time and answers that every import is external, so the project's own resolver
 * finds the file there. In a production build that also covers a package that stays external, which is an installed one.
 */
async function resolveSource(
	build: Pick<EcoBuildPluginBuilder, 'resolve'>,
	rootDir: string,
	specifier: string,
	importer: string,
): Promise<string | undefined> {
	const resolved = await build.resolve(specifier, importer);
	if (!resolved?.external) return resolved?.id.replace(/[?#].*$/, '');
	return (
		resolveProjectModulePath(rootDir, importer, specifier, { preserveBarrel: true }) ??
		resolveBarePackageBrowserEntry(rootDir, specifier, path.dirname(importer))?.path
	);
}

/** `ui.Card` of `import * as ui`, so only that export counts. */
function readNamespaceMember({ imports }: ServerModule, node: AstNode): ImportedName | undefined {
	if (!/^(?:JSX)?MemberExpression$/.test(node.type) || node.computed) return undefined;
	const origin = imports.get(nameOf(node.object) ?? '');
	const imported = nameOf(node.property);
	return origin?.imported === ALL && imported ? { from: origin.from, imported } : undefined;
}

function assertServerCode(file: string, module: ServerModule, node: AstNode, owner: string): void {
	const problem = readEventHandler(node) ?? readHook(module, node);
	if (!problem) return;
	throw new ServerComponentsError(file, module.source, node.start, explainBrowserCode(owner, problem));
}

function readEventHandler(node: AstNode): string | undefined {
	if (node.type !== 'JSXOpeningElement') return undefined;
	const element = nameOf(node.name);
	if (!element || !/^[a-z]/.test(element)) return undefined;
	for (const attribute of node.attributes as AstNode[]) {
		const name = attribute.type === 'JSXAttribute' ? nameOf(attribute.name) : undefined;
		if (name && /^on[A-Z]/.test(name)) return `${name} on <${element}>`;
	}
	return undefined;
}

function readHook({ imports }: ServerModule, node: AstNode): string | undefined {
	if (node.type !== 'CallExpression' || !isNode(node.callee)) return undefined;
	const { callee } = node;
	const isMember = callee.type === 'MemberExpression';
	const origin = imports.get(nameOf(isMember ? callee.object : callee) ?? '');
	if (origin?.from !== 'react') return undefined;
	const hook = isMember ? nameOf(callee.property) : origin.imported;
	return hook && /^use(?:[A-Z]|$)/.test(hook) ? `${hook}()` : undefined;
}
