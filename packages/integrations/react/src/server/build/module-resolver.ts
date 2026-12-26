import { isNodeBuiltinSpecifier } from '@ecopages/core/build';
import { runtimeResolveConditions, type EcoBuildPluginBuilder } from '@ecopages/core/integration/build';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { ResolverFactory } from 'oxc-resolver';

export type ModuleRequest = { specifier: string; isRequire: boolean };

/** What an import names in server code. */
export type ResolvedModule = {
	file: string;
	/** The file Pages get, which is another one when the package has a build for server components. */
	pageFile: string | undefined;
	hasServerBuild: boolean;
};

/** Ecopages packages hold what the whole app shares, such as the context of a render, so an import of one gets no copy. */
const SHARED_PACKAGE = /^@ecopages\//;

type ResolveRules = { conditions: string[]; mainFields?: string[]; aliasFields?: string[][] };

const createResolvers = ({ conditions, mainFields = ['main', 'module'], aliasFields = [] }: ResolveRules) => {
	const create = (kind: 'import' | 'require') =>
		new ResolverFactory({
			conditionNames: [...conditions, kind, 'default'],
			extensions: ['.tsx', '.ts', '.jsx', '.js', '.json'],
			extensionAlias: { '.js': ['.js', '.ts', '.tsx'], '.jsx': ['.jsx', '.tsx'], '.mjs': ['.mjs', '.mts'] },
			mainFields,
			aliasFields,
			tsconfig: 'auto',
		});
	return { import: create('import'), require: create('require') };
};

/** What Rolldown resolves with in a browser build. */
const BROWSER_RULES: ResolveRules = {
	conditions: ['browser', 'module'],
	mainFields: ['browser', 'module', 'main'],
	aliasFields: [['browser']],
};

/**
 * Resolves the imports of server code: as the build does, through its aliases and plugins, except that a package may
 * name another file for server components with the `react-server` condition.
 *
 * @remarks
 * The build answers for a file of the app. It leaves an installed package to the runtime, and a development compile
 * marks every import external, so those files are found here, with the conditions of the runtime. The browser build
 * finds them the same way, which gives a client module one id on both sides. For the same reason an
 * import of a package linked to the app gets the file the runtime takes, also where a browser build alone would take the
 * one for browsers.
 */
export function createModuleResolver(build: Pick<EcoBuildPluginBuilder, 'resolve'>) {
	const server = createResolvers({ conditions: ['react-server', ...runtimeResolveConditions()] });
	const ordinary = createResolvers({ conditions: runtimeResolveConditions() });
	const browser = createResolvers(BROWSER_RULES);
	const known = new Map<string, Promise<ResolvedModule | undefined>>();
	const find = (resolvers: typeof server, from: string, { specifier, isRequire }: ModuleRequest) => {
		const found = resolvers[isRequire ? 'require' : 'import'].resolveFileSync(from, specifier).path;
		return found ? path.fromNative(found) : undefined;
	};
	/** The file of the app the build names for a request, unless it is only the one a package has for browsers. */
	const findInApp = async (
		from: string,
		request: ModuleRequest,
		ordinaryFile: string | undefined,
	): Promise<string | undefined> => {
		const built = await build.resolve(request.specifier, from);
		if (!built || built.external) return undefined;
		const file = built.id.replace(/[?#].*$/, '');
		if (!ordinaryFile || file === ordinaryFile) return file;
		return file.includes('/node_modules/') || file === find(browser, from, request) ? undefined : file;
	};
	const resolve = async (from: string, request: ModuleRequest): Promise<ResolvedModule | undefined> => {
		const serverFile = find(server, from, request);
		const ordinaryFile = find(ordinary, from, request);
		if (serverFile && serverFile !== ordinaryFile) {
			return { file: serverFile, pageFile: ordinaryFile, hasServerBuild: true };
		}
		const isInstalled = ordinaryFile?.includes('/node_modules/') && from.includes('/node_modules/');
		const file = (isInstalled ? undefined : await findInApp(from, request, ordinaryFile)) ?? ordinaryFile;
		return file && fileSystem.exists(file) ? { file, pageFile: file, hasServerBuild: false } : undefined;
	};
	return (from: string, request: ModuleRequest): Promise<ResolvedModule | undefined> => {
		const { specifier, isRequire } = request;
		if (isNodeBuiltinSpecifier(specifier) || SHARED_PACKAGE.test(specifier)) return Promise.resolve(undefined);
		const key = `${from}\0${specifier}\0${isRequire}`;
		const answer = known.get(key) ?? resolve(from, request);
		known.set(key, answer);
		return answer;
	};
}

export type ModuleResolver = ReturnType<typeof createModuleResolver>;
