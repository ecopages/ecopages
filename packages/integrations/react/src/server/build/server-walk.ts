import type { EcoBuildPluginBuilder } from '@ecopages/core/integration/build';
import { parseModuleSource } from '@ecopages/core/build';
import { walkScopedReferences } from '@ecopages/core/internal/build';
import {
	childNodes,
	isNode,
	nameOf,
	readImports,
	readLoadedModule,
	unwrap,
	type AstNode,
	type ImportedName,
} from './ast.ts';
import { explainBrowserCode } from '../runtime/browser-code-message.ts';
import { readScript, type Documents, type Script } from './document-script.ts';
import { readModuleOutline, ServerComponentsError, type ModuleOutline } from './find-calls.ts';
import { getModuleResolver, type ModuleResolver, type ResolvedModule } from './module-resolver.ts';

const SOURCE_FILE = /\.[cm]?[jt]sx?$/;
const ALL = '*';

/** The hooks React's build for server components has. */
const SERVER_HOOKS = new Set(['useCallback', 'useDebugValue', 'useId', 'useMemo']);

/** React's own packages, which hold no client module. */
const REACT_PACKAGE = /^react(?:-dom|-server-dom-parcel)?(?:\/|$)/;

/** What the Ecopages packages export for the browser only, since it reads React state. */
const BROWSER_EXPORTS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
	['@ecopages/react-router', new Set(['useRouter', 'EcoRouter', 'PageContent'])],
	['@ecopages/react-router/browser', new Set(['useRouter', 'EcoRouter', 'PageContent'])],
	['@ecopages/react/client', new Set(['useRefresh'])],
	['@ecopages/react/utils/dynamic', new Set(['dynamic'])],
	['@ecopages/react/utils/client-only', new Set(['useIsClient', 'ClientOnly'])],
]);

type Export = { local: string } | ImportedName;

/** The top level of a module: what each name stands for, and the statements that run whatever is imported. */
type ServerModule = {
	/** The source an error gives a place in, unless it is what a document compiled to. */
	source: string | undefined;
	imports: ReadonlyMap<string, ImportedName>;
	/** Every declaration of a name: a function and a namespace may share one. */
	declarations: ReadonlyMap<string, AstNode[]>;
	exports: ReadonlyMap<string, Export>;
	stars: readonly string[];
	statements: readonly AstNode[];
	islands: ModuleOutline['islands'];
	/** Whether all of it runs in the browser too, by its directive. */
	isClient: boolean;
};

/**
 * A module a part renders in the browser too: the islands `names` it exports, or all of a `'use client'` module. The
 * browser loads `browserFile`, which is another one than `file` when its package has one for browsers.
 */
export type ClientModuleUse = { file: string; browserFile: string; names: string[] | undefined };

/** The modules each build has read, by its resolver. */
const modulesByBuild = new WeakMap<ModuleResolver, Map<string, Promise<ServerModule>>>();

function readServerModule(
	{ name: fileName, source, isCompiled }: Script,
	{ directive, islands }: ModuleOutline,
): ServerModule {
	const program = parseModuleSource(fileName, source).program as unknown as AstNode;
	const declarations = new Map<string, AstNode[]>();
	const add = (name: string, declaration: AstNode): string => {
		declarations.set(name, [...(declarations.get(name) ?? []), declaration]);
		return name;
	};
	const exports = new Map<string, Export>();
	const stars: string[] = [];
	const statements: AstNode[] = [];
	const declare = (declaration: AstNode): string[] => {
		if (isTypeOnly(declaration)) return [];
		if (declaration.type !== 'VariableDeclaration') {
			const name = nameOf(declaration.id);
			return name ? [add(name, declaration)] : [];
		}
		return (declaration.declarations as AstNode[]).flatMap((declarator) =>
			boundNames(declarator.id as AstNode).map((name) => add(name, declarator)),
		);
	};
	const declareDefault = (declaration: AstNode): void => {
		const [name] = /Declaration$/.test(declaration.type) ? declare(declaration) : [];
		if (!name) add('default', declaration);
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
	return {
		source: isCompiled ? undefined : source,
		imports: readImports(program),
		declarations,
		exports,
		stars,
		statements,
		islands,
		isClient: directive,
	};
}

/** Whether `declaration` leaves nothing at run time, so a value may have its name. */
const isTypeOnly = ({ type, declare }: AstNode): boolean =>
	declare === true || /^TS(?:InterfaceDeclaration|TypeAliasDeclaration|DeclareFunction)$/.test(type);

function boundNames(pattern: AstNode): string[] {
	if (pattern.type === 'Identifier') return [String(pattern.name)];
	if (pattern.type === 'Property') return boundNames(pattern.value as AstNode);
	return childNodes(pattern).flatMap(boundNames);
}

/** The names of React that make an element, by hand or in compiled JSX, or that hold those which do. */
const makesElement = ({ from, imported }: ImportedName): boolean =>
	/^react\/jsx-(?:dev-)?runtime$/.test(from) ||
	(from === 'react' && [ALL, 'default', 'createElement', 'cloneElement'].includes(imported));

/**
 * Finds the islands and client modules a server module can render, and refuses browser code outside them.
 *
 * @remarks
 * It follows names, not files: from the module's own code to each import that code uses, and there to the declaration
 * behind that name. So a file or a barrel may hold both kinds of component, and only the one a part uses counts, but
 * for a context or a class component of the app: that is made as its file loads, whoever uses it, and is refused when
 * the copy of the file is built (`assertLoadsOnServer`). It stops at an island and a `'use client'` module, which run in the browser too. Every file it follows is watched, so an
 * edit there checks the part again. The walks of one build share what they read. An installed package is read as the app is, except that a hook
 * or an event handler in it is left to React's error: the app cannot change that code, and may never run it. What an
 * Ecopages package exports for the browser is known by name ({@link BROWSER_EXPORTS}), and refused where the app uses
 * it, since React's error for it names neither.
 *
 * A hook or an event handler it reaches would do nothing: a part's code is never in the browser, and plain HTML would
 * show a dead button with no error.
 *
 * @param functions - The exported server functions to tell apart by what their code can return.
 * @returns The client modules, and those of `functions` whose code makes React elements, itself or in what it uses.
 * @throws {ServerComponentsError} For a hook of React, a browser export of an Ecopages package, or an event handler on
 * an HTML element.
 */
export async function walkServerModule(
	build: Pick<EcoBuildPluginBuilder, 'addWatchFile' | 'resolve' | 'entrypoints'>,
	entry: string,
	documents: Documents,
	functions: readonly string[] = [],
): Promise<{ clientModules: ClientModuleUse[]; elementFunctions: ReadonlySet<string> }> {
	const resolve = getModuleResolver(build);
	const modules = modulesByBuild.get(resolve) ?? new Map<string, Promise<ServerModule>>();
	modulesByBuild.set(resolve, modules);
	const read = async (file: string): Promise<ServerModule> => {
		const script = await readScript(file, documents);
		return readServerModule(script, readModuleOutline(script.name, script.source));
	};
	const watched = new Set([entry]);
	const load = async (file: string): Promise<ServerModule | undefined> => {
		if (!SOURCE_FILE.test(file) && !documents.has(file)) return undefined;
		if (!watched.has(file)) build.addWatchFile(file);
		watched.add(file);
		const module = modules.get(file) ?? read(file);
		modules.set(file, module);
		return module;
	};

	const reach = new ServerReach(entry, resolve, load);
	await reach.walk();
	return {
		clientModules: reach.clientModules(),
		elementFunctions: new Set(functions.filter((name) => reach.makesElements(name))),
	};
}

/** A piece of server code: an export, an import, a top-level name, or the statements of a module. */
type Code = {
	/** Whether it makes a React element itself. */
	makesElement: boolean;
	uses: Set<Code>;
};

/**
 * What the code of a server module reaches, as a graph of which piece uses which.
 *
 * @remarks
 * Each piece is read once, however many exports lead to it, and what one export reaches is then a search of the graph.
 * The pieces wait in a list, so a long chain of them does not grow the stack.
 */
class ServerReach {
	private readonly entry: string;
	private readonly resolve: ModuleResolver;
	private readonly load: (file: string) => Promise<ServerModule | undefined>;
	private readonly clientFiles = new Set<string>();
	/** How each file was first found. */
	private readonly found = new Map<string, ResolvedModule>();
	private readonly usedIslands = new Map<string, Set<string>>();
	private readonly codes = new Map<string, Code>();
	private readonly waiting: (() => void | Promise<void>)[] = [];

	constructor(entry: string, resolve: ModuleResolver, load: (file: string) => Promise<ServerModule | undefined>) {
		this.entry = entry;
		this.resolve = resolve;
		this.load = load;
	}

	/** Reads everything the exports of the entry module reach. */
	async walk(): Promise<void> {
		this.useExport({ makesElement: false, uses: new Set() }, this.entry, ALL);
		for (const read of this.waiting) await read();
	}

	/** Whether the export `name` of the entry module makes a React element, itself or in what it uses. */
	makesElements(name: string): boolean {
		const reached = new Set([this.codes.get(exportKey(this.entry, name))!]);
		for (const code of reached) {
			if (code.makesElement) return true;
			for (const used of code.uses) reached.add(used);
		}
		return false;
	}

	clientModules(): ClientModuleUse[] {
		const use = (file: string, names?: string[]): ClientModuleUse => ({
			file,
			browserFile: this.found.get(file)!.findBrowserFile(),
			names,
		});
		const uses = [
			...[...this.clientFiles].map((file) => use(file)),
			...[...this.usedIslands].map(([file, names]) => use(file, [...names].sort())),
		];
		return uses.sort((a, b) => (a.file < b.file ? -1 : 1));
	}

	/** Records that `user` uses the code `key` names, and has `read` read it unless something used it before. */
	private use(user: Code, key: string, read: (code: Code) => void | Promise<void>): void {
		let code = this.codes.get(key);
		if (!code) {
			const added: Code = { makesElement: false, uses: new Set() };
			code = added;
			this.codes.set(key, added);
			this.waiting.push(() => read(added));
		}
		user.uses.add(code);
	}

	/**
	 * Records that `user` uses the export `name` of `file`, or every export for `*`. Each also uses the statements of the
	 * module, which run whatever is imported from it.
	 */
	private useExport(user: Code, file: string, name: string): void {
		this.use(user, exportKey(file, name), async (code) => {
			const module = await this.load(file);
			if (!module) return;
			if (module.isClient && file !== this.entry) {
				this.clientFiles.add(file);
				return;
			}
			this.use(code, `${file}\0`, (statements) => {
				for (const statement of module.statements)
					this.visit(statements, file, module, statement, 'This module');
			});
			const target = module.exports.get(name);
			if (name === ALL) for (const exported of module.exports.keys()) this.useExport(code, file, exported);
			if (!target) for (const from of module.stars) this.request(code, file, { from, imported: name });
			else if ('from' in target) this.request(code, file, target);
			else this.useName(code, file, module, target.local);
		});
	}

	private useName(user: Code, file: string, module: ServerModule, name: string): void {
		const origin = module.imports.get(name);
		const declarations = module.declarations.get(name);
		if (origin) this.request(user, file, origin);
		else if (declarations) {
			this.use(user, `${file}\0${name}`, (code) => {
				if (this.useIsland(file, module, name)) return;
				for (const declaration of declarations) this.visit(code, file, module, declaration, name);
			});
		}
	}

	/**
	 * @remarks
	 * The build resolves many imports at once, so each starts here and is awaited in its turn. When the walk stops at an
	 * error before that turn, nobody awaits the import, and its own failure must not end the process.
	 */
	private request(user: Code, importer: string, name: ImportedName, isRequire = false): void {
		if (makesElement(name)) user.makesElement = true;
		if (REACT_PACKAGE.test(name.from)) return;
		const resolving = this.resolve(importer, { specifier: name.from, isRequire });
		resolving.catch(() => undefined);
		this.use(user, [importer, name.from, name.imported, isRequire].join('\0'), async (code) => {
			const found = await resolving;
			if (!found) return;
			if (!this.found.has(found.file)) this.found.set(found.file, found);
			this.useExport(code, found.file, name.imported);
		});
	}

	/** Records the island behind `name`, if it is one, which the server code around it then only refers to. */
	private useIsland(file: string, module: ServerModule, name: string): boolean {
		const island = module.islands.get(name);
		if (!island) return false;
		if (island.exportName === undefined || file === this.entry) {
			const { start } = module.declarations.get(name)![0]!;
			throw new ServerComponentsError(
				file,
				module.source,
				start,
				`${name} is an island a server component renders, and the browser cannot load it from here. Export it from a file of its own, without server components.`,
			);
		}
		this.usedIslands.set(file, (this.usedIslands.get(file) ?? new Set()).add(island.exportName));
		return true;
	}

	/** Follows what the code of `node` uses of the module's top level, by scope: a local of the same name is not it. */
	private visit(code: Code, file: string, module: ServerModule, node: AstNode, owner: string): void {
		const isAppCode = !file.includes('/node_modules/');
		const members = new Map<unknown, string>();
		const calls = new Map<unknown, AstNode>();
		const refuse = (problem: string, at: AstNode): never => {
			throw new ServerComponentsError(file, module.source, at.start, explainBrowserCode(owner, problem));
		};
		walkScopedReferences(node, {
			onNode: (current: AstNode) => {
				if (current.type === 'JSXElement' || current.type === 'JSXFragment') code.makesElement = true;
				const handler = isAppCode ? readEventHandler(current) : undefined;
				if (handler) refuse(handler, current);
				const loaded = readLoadedModule(current);
				if (loaded) this.request(code, file, { from: loaded.specifier, imported: ALL }, loaded.isRequire);
				for (const [object, member] of readMembers(current)) members.set(object, member);
				if (current.type === 'CallExpression') calls.set(current.callee, current);
				if (current.type === 'CallExpression' && isNode(current.callee) && readMemberName(current.callee)) {
					calls.set(current.callee.object, current);
				}
				return false;
			},
			onReference: (name, reference) => {
				const origin = module.imports.get(name);
				const used = readMemberImport(origin, members.get(reference)) ?? origin;
				const call = calls.get(reference);
				const isCalled = call && (call.callee === reference || used !== origin);
				if (isAppCode && used) {
					if (isCalled && isBrowserHook(used)) refuse(`${used.imported}()`, call);
					if (isCalled && isBrowserLoader(used, call)) refuse(`${used.imported}() without "ssr: true"`, call);
					if (isBrowserComponent(used)) refuse(`<${used.imported}>`, reference);
				}
				if (used && used !== origin) this.request(code, file, used);
				else this.useName(code, file, module, name);
			},
		});
	}
}

/** The import `ui.Card` stands for, when `ui` is a namespace or React's default export. */
function readMemberImport(origin: ImportedName | undefined, member: string | undefined): ImportedName | undefined {
	const isNamespace = origin?.imported === ALL || (origin?.from === 'react' && origin.imported === 'default');
	return origin && isNamespace && member ? { from: origin.from, imported: member } : undefined;
}

const isBrowserHook = ({ from, imported }: ImportedName): boolean =>
	/^use[A-Z]/.test(imported) &&
	(from === 'react' ? !SERVER_HOOKS.has(imported) : BROWSER_EXPORTS.get(from)?.has(imported) === true);

/** Whether `call` is one of the `dynamic()` that loads its component in the browser only. */
function isBrowserLoader({ from, imported }: ImportedName, call: AstNode): boolean {
	if (imported !== 'dynamic' || !BROWSER_EXPORTS.get(from)?.has(imported)) return false;
	const options = unwrap((call.arguments as AstNode[])[1]);
	if (!options) return true;
	if (options.type !== 'ObjectExpression') return false;
	const properties = options.properties as AstNode[];
	const ssr = properties.find(({ key }) => nameOf(key) === 'ssr');
	return ssr ? unwrap(ssr.value)?.value === false : properties.every(({ type }) => type === 'Property');
}

const isBrowserComponent = ({ from, imported }: ImportedName): boolean =>
	/^[A-Z]/.test(imported) && BROWSER_EXPORTS.get(from)?.has(imported) === true;

/** `Card` of `ui.Card`. */
function readMemberName(node: AstNode): string | undefined {
	return /^(?:JSX)?MemberExpression$/.test(node.type) && !node.computed ? nameOf(node.property) : undefined;
}

/** The objects `node` reads a member of by name, each with that name: of `ui` in `ui.Card`, and in the tag `<ui.Card>`. */
function readMembers(node: AstNode): [object: unknown, member: string][] {
	const members: [unknown, string][] = [];
	let current: unknown = node.type === 'JSXOpeningElement' ? node.name : node;
	while (isNode(current)) {
		const member = readMemberName(current);
		if (member) members.push([current.object, member]);
		current = node.type === 'JSXOpeningElement' ? current.object : undefined;
	}
	return members;
}

const exportKey = (file: string, name: string): string => `${file}\0export\0${name}`;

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
