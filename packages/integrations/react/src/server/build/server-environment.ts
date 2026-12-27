import { initSync, parse as parseCommonJs } from 'cjs-module-lexer';
import { parseModuleSource } from '@ecopages/core/build';
import { planStrippedImportCleanup } from '@ecopages/core/internal/build';
import type { EcoBuildPlugin } from '@ecopages/core/integration/build';
import { requireAppRuntime, type IntegrationRuntimeContext } from '@ecopages/core/integration';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { transformSync } from 'rolldown/utils';
import MagicString from 'magic-string';
import { isNode, nameOf, readImports, readLoadedModule, unwrap, walk, walkLoadTime, type AstNode } from './ast.ts';
import { readScript, type Documents, type Script } from './document-script.ts';
import {
	createClientModuleId,
	findDeclaringImport,
	readIslands,
	readModuleOutline,
	SERVER_PACKAGE,
	ServerComponentsError,
	type ModuleOutline,
} from './find-calls.ts';
import { getModuleResolver, type ModuleRequest, type ModuleResolver } from './module-resolver.ts';

type AppConfig = IntegrationRuntimeContext['appConfig'];

/** What a module id ends with when it is the copy server components use. */
export const SERVER_ENVIRONMENT = '?react-server';

const SCRIPT = /\.[cm]?[jt]sx?$/;

/**
 * React DOM's entries that render or mount. Server code gets those of the page.
 *
 * @remarks
 * React's build for server components only throws in their place. The ordinary ones turn elements into HTML all the
 * same, as for an email or a text comparison, since every React build makes the same elements.
 */
const REACT_DOM_RENDERER = /^react-dom\/(?:server|static|client|profiling)(?:\.|$)/;

/**
 * A file of React's own packages.
 *
 * @remarks
 * React's build for server components loads files that Pages never load, so whatever a copy of React's packages imports
 * from them belongs to the copy. A file left to the runtime would outlive the graph, and React refuses a second renderer
 * for it.
 */
const REACT_FILE = /\/node_modules\/react(?:-dom|-server-dom-parcel)?\//;

/** `names` are those a module exports itself, and `stars` the modules it exports all names of. */
type ModuleFacts = {
	/** Whether none of it is server code: it is a `'use client'` module, or exports nothing but islands. */
	isClient: boolean;
	/** Whether it declares islands. */
	hasIslands: boolean;
	/** Whether it declares server components or functions, which run nowhere but in the copy. */
	declares: boolean;
	isCommonJs: boolean;
	/** Whether a CommonJS module says it was compiled from an ES module, so its default is `exports.default`. */
	isCompiledEsModule: boolean;
	requests: ModuleRequest[];
	names: string[];
	stars: ModuleRequest[];
};

/**
 * What runs of a module, as the build compiles it.
 *
 * @remarks
 * The compiler drops the imports and exports that only types use, with or without `type`. Counting one would give a
 * database module that names a React type a copy of its own.
 */
function readRunningSource({ name, source }: Script): string {
	return /\.[cm]?tsx?$/.test(name) ? transformSync(name, source, { jsx: 'preserve' }).code : source;
}

/** What server code needs to know of a module: whether it runs in the browser too, its exports, and what it loads. */
function readFacts(script: Script): ModuleFacts {
	const outline = readModuleOutline(script.name, script.source);
	const running = readRunningSource(script);
	const { program, module } = parseModuleSource(script.name, running);
	const requests: ModuleRequest[] = [];
	for (const { source } of program.body as unknown as AstNode[]) {
		if (isNode(source)) requests.push({ specifier: String(source.value), isRequire: false });
	}
	walk(program as unknown as AstNode, (node) => {
		const loaded = readLoadedModule(node);
		if (loaded) requests.push(loaded);
	});
	const isCommonJs = !module.hasModuleSyntax;
	const exports = isCommonJs ? readCommonJsExports(running) : readExports(module.staticExports);
	return {
		isClient: outline.directive || exportsOnlyIslands(outline, exports),
		hasIslands: outline.islands.size > 0,
		declares: findDeclaringImport(script.name, script.source) !== undefined,
		isCommonJs,
		requests,
		...exports,
	};
}

type Exports = Pick<ModuleFacts, 'names' | 'stars' | 'isCompiledEsModule'>;

/** Whether each export is an island. One with no name of its own does not count, so that {@link referToIslands} refuses it. */
function exportsOnlyIslands({ islands }: ModuleOutline, { names, stars }: Exports): boolean {
	const exported = new Set([...islands].map(([name, { exportName }]) => name !== 'default' && exportName));
	return names.length > 0 && stars.length === 0 && names.every((name) => exported.has(name));
}

function readExports(staticExports: ReturnType<typeof parseModuleSource>['module']['staticExports']): Exports {
	const exported = staticExports.flatMap(({ entries }) => entries);
	return {
		isCompiledEsModule: false,
		names: exported.flatMap(({ exportName: { kind, name } }) =>
			kind === 'Default' ? ['default'] : name ? [name] : [],
		),
		stars: exported.flatMap(({ exportName, moduleRequest }) =>
			exportName.kind === 'None' && moduleRequest ? [{ specifier: moduleRequest.value, isRequire: false }] : [],
		),
	};
}

/** Reads the names a CommonJS module gives its `exports`, with the lexer Node reads them with. */
function readCommonJsExports(source: string): Exports {
	initSync();
	const { exports, reexports } = parseCommonJs(source);
	const names = [...exports];
	return {
		names: names.filter((name) => name !== '__esModule'),
		stars: [...reexports].map((specifier) => ({ specifier, isRequire: true })),
		isCompiledEsModule: names.includes('__esModule'),
	};
}

/** The facts of installed packages, kept while the process runs, as the runtime keeps the modules it loads of them. */
const installedFacts = new Map<string, Promise<ModuleFacts>>();

/** The installed modules found to need no copy, which reach installed modules only. */
const installedWithoutCopy = new Set<string>();

const isInPackage = (file: string): boolean => file.includes('/node_modules/');

/**
 * Decides which modules server components get their own copy of, in one build.
 *
 * @remarks
 * A package may have another build for server components, as React does, and a client module is only a reference there.
 * A module needs its own copy when it, or a module it reaches, has such a build, is a client module or declares an
 * island, a server component or a server function. Everything else, such as a database pool, stays the one module the
 * Pages use. So a file that opens a connection and also reaches React opens it twice.
 *
 * A dynamic import counts as well: the module it loads would otherwise be the one for Pages, whose React has no server
 * components.
 */
function createServerEnvironment(resolve: ModuleResolver, documents: Documents) {
	const isRead = (file: string): boolean => SCRIPT.test(file) || documents.has(file);
	const isInstalled = (file: string): boolean => isInPackage(file) && !documents.has(file);
	const appFacts = new Map<string, Promise<ModuleFacts>>();
	const copied = new Map<string, boolean>();

	const factsOf = (file: string): Promise<ModuleFacts> => {
		const cache = isInstalled(file) ? installedFacts : appFacts;
		const known = cache.get(file) ?? readScript(file, documents).then(readFacts);
		cache.set(file, known);
		return known;
	};

	const knownCopy = (file: string): boolean | undefined =>
		installedWithoutCopy.has(file) ? false : copied.get(file);

	/** Whether `file`, or a module it reaches, is a client module, declares server code or has a server build. */
	const needsCopy = async (file: string): Promise<boolean> => {
		const known = knownCopy(file);
		if (known !== undefined) return known;
		const reached = new Set([file]);
		let reachesApp = false;
		for (const current of reached) {
			reachesApp ||= !isInstalled(current);
			if (!isRead(current)) continue;
			const { isClient, hasIslands, declares, requests } = await factsOf(current);
			const targets = await Promise.all(
				requests
					.filter(({ specifier }) => !REACT_DOM_RENDERER.test(specifier))
					.map((request) => resolve(current, request)),
			);
			if (
				isClient ||
				hasIslands ||
				declares ||
				targets.some((target) => target && (target.hasServerBuild || copied.get(target.file)))
			) {
				copied.set(file, true);
				return true;
			}
			for (const target of targets) {
				if (!target || installedWithoutCopy.has(target.file)) continue;
				if (copied.has(target.file)) reachesApp = true;
				else reached.add(target.file);
			}
		}
		for (const each of reached) {
			if (reachesApp) copied.set(each, false);
			else installedWithoutCopy.add(each);
		}
		return false;
	};

	/** Whether `file` is a CommonJS module that makes its exports as it runs, so its source names none. */
	const hidesNames = async (file: string): Promise<boolean> => {
		const { isCommonJs, names, stars } = await factsOf(file);
		return isCommonJs && names.length === 0 && stars.length === 0;
	};

	/**
	 * Every name the client module `file` exports. Adds each file it read to `read`.
	 *
	 * @remarks
	 * It follows the files Pages get, since that is the module a reference renders.
	 */
	const exportsOf = async (file: string, read: Set<string>): Promise<string[]> => {
		const { names, stars } = await factsOf(file);
		read.add(file);
		const all = new Set(names);
		for (const star of stars) {
			const target = (await resolve(file, star))?.pageFile;
			if (!target || !SCRIPT.test(target) || (await hidesNames(target))) {
				throw new Error(
					`${file} has "export * from '${star.specifier}'", and the build cannot read the names of a client module from it. List them: export { Name } from '${star.specifier}'.`,
				);
			}
			if (read.has(target)) continue;
			for (const name of await exportsOf(target, read)) if (name !== 'default') all.add(name);
		}
		return [...all];
	};

	return {
		factsOf,
		exportsOf,
		/** The id server code gets for an import, or `undefined` for the module every other importer gets. */
		async resolve(from: string, request: ModuleRequest): Promise<string | undefined> {
			if (REACT_DOM_RENDERER.test(request.specifier)) return undefined;
			const target = await resolve(from, request);
			if (!target || !isRead(target.file)) return undefined;
			const isCopied = target.hasServerBuild || REACT_FILE.test(from) || (await needsCopy(target.file));
			return isCopied ? `${target.file}${SERVER_ENVIRONMENT}` : undefined;
		},
		/** The id for an import that asks for the copy itself: the module, when it needs none. */
		async resolveCopy(from: string, specifier: string): Promise<string | undefined> {
			const target = await resolve(from, { specifier, isRequire: false });
			if (!target) return undefined;
			return (await needsCopy(target.file)) ? `${target.file}${SERVER_ENVIRONMENT}` : target.file;
		},
	};
}

const REFERENCE = '__ecoClientReference';

type ReferenceTarget = {
	/** The id of the client module in Flight output. */
	id: string;
	/** The source key of the module, which messages name it by. */
	key: string;
	/** Whether the module may export Eco Components, whose references give their config. */
	hasConfigs: boolean;
};

/**
 * Declares the function that makes the reference to an export of a client module.
 *
 * @remarks
 * It is a hoisted function, since a module with islands calls it above the place where this is appended.
 */
const declareReferences = ({
	id,
	key,
	hasConfigs,
}: ReferenceTarget): string => `${hasConfigs ? `import { getClientConfig as ${REFERENCE}Config } from '${SERVER_PACKAGE}/runtime/client-reference';\n` : ''}function ${REFERENCE}Fields(name) {
	return {
		$$typeof: { value: Symbol.for('react.client.reference') },
		$$id: { value: ${JSON.stringify(id)} },
		$$name: { value: name },
		$$bundles: { value: [] },
		$$importMap: { value: null },${hasConfigs ? `\n\t\tconfig: { get: () => ${REFERENCE}Config(${JSON.stringify(id)}, name) },` : ''}
	};
}
function ${REFERENCE}(name) {
	const reference = Object.defineProperties(() => {
		throw new Error(name + ${JSON.stringify(` of ${key} is a client component. Server code can render it or pass it on, not call it.`)});
	}, ${REFERENCE}Fields(name));
	return new Proxy(reference, {
		get(target, member) {
			if (typeof member !== 'string' || !/^[A-Z]/.test(member) || member in target) return target[member];
			throw new Error(name + '.' + member + ${JSON.stringify(` of ${key} is part of a client component, which server code cannot look into. Export `)} + member + ' by its own name.');
		},
	});
}`;

/**
 * The module server code gets in place of a client module: a reference for each export, and none of its code.
 *
 * @remarks
 * It imports no React, since an installed package cannot resolve `react-server-dom-parcel`. The fields are those that
 * package reads.
 */
function createReferenceModule(target: ReferenceTarget, names: readonly string[]): string {
	const references = names.map(
		(name, index) =>
			`const reference${index} = ${REFERENCE}(${JSON.stringify(name)});\nexport { reference${index} as ${JSON.stringify(name)} };`,
	);
	return `${[declareReferences(target), ...references].join('\n')}\nexport {};\n`;
}

/**
 * {@link createReferenceModule} for a CommonJS module, whose `exports` may be a component itself.
 *
 * @remarks
 * Its own names are those the build could read. Any other it is asked for, such as a part that hangs on the component,
 * is a reference as well, and comes from the prototype: the namespace Rolldown makes for an import keeps that and
 * copies only own names. Those a promise, JSON or the module format look for stay absent, as they mean something other
 * than an export.
 */
function createCommonJsReferenceModule(
	target: ReferenceTarget,
	names: readonly string[],
	isCompiledEsModule: boolean,
): string {
	return `${declareReferences({ ...target, hasConfigs: false })}
const references = new Map();
const referTo = (name) => {
	if (!references.has(name)) references.set(name, ${REFERENCE}(name));
	return references.get(name);
};
const names = new Proxy({}, {
	get(target, name) {
		if (typeof name !== 'string' || name in target || /^(?:then|toJSON|__esModule|\\$\\$.*)$/.test(name)) return target[name];
		return referTo(name);
	},
});
module.exports = Object.create(names, ${REFERENCE}Fields('default'));
for (const name of ${JSON.stringify(names)}) Object.defineProperty(module.exports, name, { value: referTo(name), enumerable: true });
${isCompiledEsModule ? "Object.defineProperty(module.exports, '__esModule', { value: true });\n" : ''}`;
}

/**
 * Puts a reference in place of each island `source` exports. The rest is server code and stays, without what only the
 * islands use, such as a context: it would run as the module loads.
 */
function referToIslands(target: ReferenceTarget, file: string, source: string): { contents: string; map: unknown } {
	const program = parseModuleSource(file, source).program as unknown as AstNode;
	const code = new MagicString(source, { filename: file });
	const calls = new Set<AstNode>();
	for (const [name, { exportName, call }] of readIslands(program)) {
		if (exportName === undefined) continue;
		if (name === 'default') {
			throw new Error(
				`${file} exports an island with no name. Write "export const Name = eco.component({ island, ... })".`,
			);
		}
		calls.add(call);
		code.overwrite(call.start, call.end, `${REFERENCE}(${JSON.stringify(exportName)})`);
	}
	const unused = planStrippedImportCleanup({
		program,
		source,
		filename: file,
		strippedNodes: calls,
		strippedBindings: new Map(),
		editedImports: new Set(),
		strippedCalls: new Map(),
		requestedExports: '*',
		clientRootCallees: [],
	});
	for (const { start, end, replacement } of unused) code.update(start, end, replacement || ' ');
	if (!isInPackage(file)) assertLoadsOnServer(file, source, program, [...calls, ...unused]);
	code.append(`\n${declareReferences(target)}\n`);
	return {
		contents: code.toString(),
		map: code.generateMap({ source: file, includeContent: true, hires: 'boundary' }),
	};
}

/** What React's build for server components lacks of the names a module uses as it loads. */
const BROWSER_REACT = new Set(['createContext', 'Component', 'PureComponent']);

/**
 * Refuses a module of the app that makes a context or a class component as it loads.
 *
 * @remarks
 * React's build for server components has neither, so the module would fail with an error that names no cause, also when
 * no server component uses the part that needs them. Installed packages are left to that error: a build may drop the
 * module of theirs that has it, and some look for these names to tell where they run.
 *
 * @param removed - The places of `source` that are not in the copy.
 */
function assertLoadsOnServer(
	file: string,
	source: string,
	program: AstNode,
	removed: readonly { start: number; end: number }[] = [],
): void {
	const imports = readImports(program);
	const readReactName = (node: unknown): string | undefined => {
		const value = unwrap(node);
		const isMember = value?.type === 'MemberExpression' && !value.computed;
		const origin = imports.get(nameOf(isMember ? value.object : value) ?? '');
		if (origin?.from !== 'react') return undefined;
		return isMember ? nameOf(value.property) : origin.imported;
	};
	walkLoadTime(program, (node) => {
		const used = node.type === 'CallExpression' ? node.callee : /^Class/.test(node.type) && node.superClass;
		const name = readReactName(used);
		if (!name || !BROWSER_REACT.has(name)) return;
		if (removed.some(({ start, end }) => start <= node.start && node.end <= end)) return;
		throw new ServerComponentsError(
			file,
			source,
			node.start,
			`This file makes a ${name === 'createContext' ? 'context' : 'class component'} as it loads, and a server component loads it. React has none for server components. Write 'use client' at the top of the file, or move this code to a file that starts with it.`,
		);
	});
}

const withoutQuery = (id: string): string => id.replace(/\?.*$/, '');

/** Builds the copies server components use beside the ordinary modules of one server build. */
export function createServerEnvironmentPlugin(app: AppConfig, documents: Documents): EcoBuildPlugin {
	return {
		name: 'ecopages-react-server-environment',
		environments: ['server'],
		runsFirst: true,
		setup(build) {
			const environment = createServerEnvironment(getModuleResolver(build), documents);
			build.onResolve({ filter: /.*/ }, async ({ path: specifier, importer, isRequire = false }) => {
				if (!importer) return undefined;
				const from = withoutQuery(importer);
				const id = specifier.endsWith(SERVER_ENVIRONMENT)
					? await environment.resolveCopy(from, withoutQuery(specifier))
					: importer.endsWith(SERVER_ENVIRONMENT)
						? await environment.resolve(from, { specifier, isRequire })
						: undefined;
				return id === undefined ? undefined : { path: id };
			});
			build.onLoad({ filter: /\.[cm]?[jt]sx?\?react-server$/ }, async ({ path: id }) => {
				const file = withoutQuery(id);
				build.addWatchFile(file);
				const { isClient, hasIslands, isCommonJs, isCompiledEsModule } = await environment.factsOf(file);
				const refer = () => {
					const key = requireAppRuntime(app).sourceKeys.key(file);
					return { id: createClientModuleId(key), key, hasConfigs: !isInPackage(file) };
				};
				if (isClient) {
					const read = new Set<string>();
					const names = await environment.exportsOf(file, read);
					for (const each of read) build.addWatchFile(each);
					return {
						contents: isCommonJs
							? createCommonJsReferenceModule(refer(), names, isCompiledEsModule)
							: createReferenceModule(refer(), names),
						loader: 'js',
					};
				}
				const loader = path.extname(file).replace(/^\.[cm]?/, '') as 'js' | 'jsx' | 'ts' | 'tsx';
				const source = fileSystem.readFileSync(file);
				if (hasIslands) return { ...referToIslands(refer(), file, source), loader };
				if (!isInPackage(file) && source.includes('react')) {
					assertLoadsOnServer(file, source, parseModuleSource(file, source).program as unknown as AstNode);
				}
				return { contents: source, loader };
			});
		},
	};
}
