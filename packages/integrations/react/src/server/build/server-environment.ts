import { parseModuleSource } from '@ecopages/core/build';
import { runtimeResolveConditions, type EcoBuildPlugin } from '@ecopages/core/integration/build';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { ResolverFactory } from 'oxc-resolver';
import { transformSync } from 'rolldown/utils';
import { isNode, nameOf, walk, type AstNode } from './ast.ts';

/** What a module id ends with when it is the copy server components use. */
export const SERVER_ENVIRONMENT = '?react-server';

const SCRIPT = /\.[cm]?[jt]sx?$/;

type Import = { specifier: string; isRequire: boolean };

/** `names` are those a module exports itself, and `stars` the modules it exports all names of. */
type ModuleFacts = { isClient: boolean; isCommonJs: boolean; imports: Import[]; names: string[]; stars: string[] };

/** Resolves as the server build does, with `extra` conditions before those of the runtime. */
function createResolver(...extra: string[]) {
	const create = (kind: 'import' | 'require') =>
		new ResolverFactory({
			conditionNames: [...extra, ...runtimeResolveConditions(), kind, 'default'],
			extensions: ['.tsx', '.ts', '.jsx', '.js', '.json'],
			extensionAlias: { '.js': ['.js', '.ts', '.tsx'], '.jsx': ['.jsx', '.tsx'], '.mjs': ['.mjs', '.mts'] },
			mainFields: ['main', 'module'],
			tsconfig: 'auto',
		});
	const resolvers = { import: create('import'), require: create('require') };
	return (from: string, { specifier, isRequire }: Import): string | undefined => {
		const found = resolvers[isRequire ? 'require' : 'import'].resolveFileSync(from, specifier).path;
		return found ? path.fromNative(found) : undefined;
	};
}

/**
 * What runs of `file`, as the build compiles it.
 *
 * @remarks
 * The compiler drops the imports and exports that only types use, with or without `type`. Counting one would give a
 * database module that names a React type a copy of its own.
 */
function readRunningSource(file: string): string {
	const source = fileSystem.readFileSync(file);
	return /\.[cm]?tsx?$/.test(file) ? transformSync(file, source, { jsx: 'preserve' }).code : source;
}

/** What server code needs to know of a module: whether it runs in the browser too, its exports, and what it loads. */
function readFacts(file: string): ModuleFacts {
	const { program, module } = parseModuleSource(file, readRunningSource(file));
	const body = program.body as unknown as AstNode[];
	const imports: Import[] = [];
	const add = (source: unknown, isRequire = false): void => {
		if (isNode(source) && typeof source.value === 'string') imports.push({ specifier: source.value, isRequire });
	};
	for (const { source } of body) add(source);
	walk(program as unknown as AstNode, (node) => {
		if (node.type === 'ImportExpression') add(node.source);
		if (node.type === 'CallExpression' && nameOf(node.callee) === 'require') {
			add((node.arguments as AstNode[])[0], true);
		}
	});
	const exported = module.staticExports.flatMap(({ entries }) => entries);
	return {
		isClient: body.some(({ directive }) => directive === 'use client'),
		isCommonJs: !module.hasModuleSyntax,
		imports,
		names: exported.flatMap(({ exportName: { kind, name } }) =>
			kind === 'Default' ? ['default'] : name ? [name] : [],
		),
		stars: exported.flatMap(({ exportName, moduleRequest }) =>
			exportName.kind === 'None' && moduleRequest ? [moduleRequest.value] : [],
		),
	};
}

/** The facts of installed packages, which do not change while the process runs. */
const installedFacts = new Map<string, ModuleFacts>();

function unreadableStar(file: string, specifier: string): Error {
	return new Error(
		`${file} has "export * from '${specifier}'", and the build cannot read the names of a client module from it. List them: export { Name } from '${specifier}'.`,
	);
}

/**
 * Decides which modules server components get their own copy of, in one build.
 *
 * @remarks
 * A package may have another build for server components, as React does, and a client module is only a reference there.
 * What is or reaches either needs its own copy. Everything else, such as a database pool, stays the one module the
 * Pages use. So a file that opens a connection and also imports React opens it twice.
 *
 * A dynamic import counts as well: the module it loads would otherwise be the one for Pages, whose React has no server
 * components.
 */
function createServerEnvironment() {
	const resolveServer = createResolver('react-server');
	const resolveOrdinary = createResolver();
	const appFacts = new Map<string, ModuleFacts>();
	const copied = new Map<string, boolean>();

	const factsOf = (file: string): ModuleFacts => {
		const cache = file.includes('/node_modules/') ? installedFacts : appFacts;
		const known = cache.get(file) ?? readFacts(file);
		cache.set(file, known);
		return known;
	};

	const hasServerBuild = (file: string, request: Import): boolean =>
		resolveServer(file, request) !== resolveOrdinary(file, request);

	/** Whether `file`, or a module it reaches, is a client module or has another build for server components. */
	const needsCopy = (file: string): boolean => {
		const known = copied.get(file);
		if (known !== undefined) return known;
		const reached = new Set([file]);
		for (const current of reached) {
			if (!SCRIPT.test(current)) continue;
			const { isClient, imports } = factsOf(current);
			if (isClient || copied.get(current) || imports.some((request) => hasServerBuild(current, request))) {
				copied.set(file, true);
				return true;
			}
			for (const request of imports) {
				const target = resolveServer(current, request);
				if (target) reached.add(target);
			}
		}
		for (const each of reached) copied.set(each, false);
		return false;
	};

	/**
	 * Every name the client module `file` exports, or `undefined` when CommonJS decides them as it runs. Adds each file
	 * it read to `read`.
	 */
	const exportsOf = (file: string, read: Set<string>): string[] | undefined => {
		const { isCommonJs, names, stars } = factsOf(file);
		read.add(file);
		if (isCommonJs) return undefined;
		const all = new Set(names);
		for (const specifier of stars) {
			const target = resolveOrdinary(file, { specifier, isRequire: false });
			if (target && read.has(target)) continue;
			const starred = target && SCRIPT.test(target) ? exportsOf(target, read) : undefined;
			if (!starred) throw unreadableStar(file, specifier);
			for (const name of starred) if (name !== 'default') all.add(name);
		}
		return [...all];
	};

	return {
		factsOf,
		exportsOf,
		/** @throws When `file` exports all names of a client module that has none to read. */
		assertReadableStars(file: string): void {
			for (const specifier of factsOf(file).stars) {
				const target = resolveServer(file, { specifier, isRequire: false });
				if (!target || !SCRIPT.test(target)) continue;
				const { isClient, isCommonJs } = factsOf(target);
				if (isClient && isCommonJs) throw unreadableStar(file, specifier);
			}
		},
		/** The id server code gets for an import, or `undefined` for the module every other importer gets. */
		resolve(from: string, request: Import): string | undefined {
			const target = resolveServer(from, request);
			if (!target || !SCRIPT.test(target)) return undefined;
			return hasServerBuild(from, request) || needsCopy(target) ? `${target}${SERVER_ENVIRONMENT}` : undefined;
		},
	};
}

/**
 * The module server code gets in place of a client module: a reference for each export, and none of its code.
 *
 * @remarks
 * It imports nothing, since an installed package cannot resolve `react-server-dom-parcel`. The fields are those that
 * package reads. A CommonJS module gives a reference for any name it is asked for, and is itself the one for its default.
 * The names come from its prototype, since the namespace Rolldown makes for an import keeps that and copies only own
 * names. Those a promise, JSON or the module format look for stay absent, as they mean something other than an export.
 */
function createReferenceModule(file: string, names: readonly string[] | undefined): string {
	const create = `const fieldsOf = (name) => ({
	$$typeof: { value: Symbol.for('react.client.reference') },
	$$id: { value: ${JSON.stringify(file)} },
	$$name: { value: name },
	$$bundles: { value: [] },
	$$importMap: { value: null },
});
const createReference = (name) => Object.defineProperties(() => {
	throw new Error(\`\${name} of \${${JSON.stringify(file)}} is a client component. Server code can render it or pass it on, not call it.\`);
}, fieldsOf(name));`;
	if (!names) {
		return `${create}
const references = new Map();
const names = new Proxy({}, {
	get(target, name) {
		if (typeof name !== 'string' || name in target || /^(?:then|toJSON|__esModule|\\$\\$.*)$/.test(name)) return target[name];
		if (!references.has(name)) references.set(name, createReference(name));
		return references.get(name);
	},
});
module.exports = Object.create(names, fieldsOf('default'));
`;
	}
	const references = names.map(
		(name, index) =>
			`const reference${index} = createReference(${JSON.stringify(name)});\nexport { reference${index} as ${JSON.stringify(name)} };`,
	);
	return `${[create, ...references].join('\n')}\nexport {};\n`;
}

const withoutQuery = (id: string): string => id.replace(/\?.*$/, '');

/** Builds the copies server components use beside the ordinary modules of one server build. */
export function createServerEnvironmentPlugin(): EcoBuildPlugin {
	return {
		name: 'ecopages-react-server-environment',
		environments: ['server'],
		setup(build) {
			const environment = createServerEnvironment();
			build.onResolve({ filter: /.*/ }, ({ path: specifier, importer, isRequire = false }) => {
				if (!importer) return undefined;
				const from = withoutQuery(importer);
				if (specifier.endsWith(SERVER_ENVIRONMENT)) {
					return { path: path.resolve(path.dirname(from), specifier) };
				}
				if (!importer.endsWith(SERVER_ENVIRONMENT)) return undefined;
				const id = environment.resolve(from, { specifier, isRequire });
				return id === undefined ? undefined : { path: id };
			});
			build.onLoad({ filter: /\?react-server$/ }, ({ path: id }) => {
				const file = withoutQuery(id);
				build.addWatchFile(file);
				if (environment.factsOf(file).isClient) {
					const read = new Set<string>();
					const names = environment.exportsOf(file, read);
					for (const each of read) build.addWatchFile(each);
					return { contents: createReferenceModule(file, names), loader: 'js' };
				}
				environment.assertReadableStars(file);
				const loader = path.extname(file).replace(/^\.[cm]?/, '') as 'js' | 'jsx' | 'ts' | 'tsx';
				return { contents: fileSystem.readFileSync(file), loader };
			});
		},
	};
}
