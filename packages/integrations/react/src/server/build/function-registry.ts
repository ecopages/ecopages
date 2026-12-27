import { isPathInside } from '@ecopages/core/build';
import { resolveWorkspacePackageWatchRoots } from '@ecopages/core/internal/build';
import { requireAppRuntime, type IntegrationRuntimeContext } from '@ecopages/core/integration';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import {
	createDeclaredId,
	findDeclaredCalls,
	SERVER_FUNCTION,
	SERVER_PACKAGE,
	type DeclaredCall,
} from './find-calls.ts';
import { FUNCTION_REGISTRY_FILE } from '../runtime/function-registry-file.ts';

type AppConfig = IntegrationRuntimeContext['appConfig'];

export type RegisteredFunction = {
	id: string;
	file: string;
	sourceKey: string;
	exportName: string;
	kind: 'function' | 'refresh';
	/** The source of each entry of its `middleware`. */
	middleware: string[];
	checksInput: boolean;
};

/** A folder the build looks for functions in, and the folders inside it that it leaves out. */
export type FunctionRoot = { folder: string; skipped: ReadonlySet<string> };

const SOURCES_ONLY: ReadonlySet<string> = new Set(['node_modules', 'dist']);
const BUILT_PACKAGE: ReadonlySet<string> = new Set(['node_modules']);

/** A path into a `dist` folder, in the JSON of a manifest's entry points. */
const DIST_PATH = /["/]dist\//;

/**
 * The folders the build looks for functions in: the app's sources and each package linked to it, such as a workspace's.
 *
 * @remarks
 * A `dist` folder is build output and left out, unless the `exports`, `main` or `module` of its package point into it,
 * since that is the code the app then runs. A `types` condition does not count.
 */
export function functionRoots(app: AppConfig): FunctionRoot[] {
	const linked = resolveWorkspacePackageWatchRoots(app.rootDir)
		.sort()
		.flatMap((folder) => {
			const { name, exports, main, module } = JSON.parse(
				fileSystem.readFileSync(path.join(folder, 'package.json')),
			) as Record<string, unknown>;
			if (typeof name === 'string' && name.startsWith('@ecopages/')) return [];
			const entryPoints = JSON.stringify([exports, main, module], (key, value: unknown) =>
				key === 'types' ? undefined : value,
			);
			return [{ folder, skipped: DIST_PATH.test(entryPoints) ? BUILT_PACKAGE : SOURCES_ONLY }];
		});
	return [{ folder: app.absolutePaths.srcDir, skipped: SOURCES_ONLY }, ...linked];
}

const isSearchedFolder = (name: string, { skipped }: FunctionRoot): boolean =>
	!name.startsWith('.') && !skipped.has(name);

const isSearchedName = (name: string): boolean => /\.[cm]?[jt]sx?$/.test(name) && !/\.(?:test|spec)\./.test(name);

/** Whether the build looks for functions in `file`: the one rule for what it lists and what may declare one. */
function isSearched(file: string, root: FunctionRoot): boolean {
	if (!isPathInside(file, root.folder)) return false;
	const folders = path.relative(root.folder, file).split('/');
	const name = folders.pop()!;
	return isSearchedName(name) && folders.every((folder) => isSearchedFolder(folder, root));
}

export const isSearchedByBuild = (file: string, roots: readonly FunctionRoot[]): boolean =>
	roots.some((root) => isSearched(file, root));

function listSourceFiles(root: FunctionRoot, folder = root.folder): string[] {
	return fileSystem.readdir(folder).flatMap(({ name, isDirectory, isFile }) => {
		if (isDirectory) {
			return isSearchedFolder(name, root) ? listSourceFiles(root, path.join(folder, name)) : [];
		}
		return isFile && isSearchedName(name) ? [path.join(folder, name)] : [];
	});
}

/** The files of {@link functionRoots} that may declare a function, in a stable order. */
const listSearchedFiles = (app: AppConfig): string[] =>
	functionRoots(app)
		.flatMap((root) => listSourceFiles(root))
		.sort();

function readServerFunctions(app: AppConfig, file: string): RegisteredFunction[] {
	const source = fileSystem.readFileSync(file);
	if (!source.includes(SERVER_PACKAGE)) return [];
	const sourceKey = requireAppRuntime(app).sourceKeys.key(file);
	return findDeclaredCalls(file, source)
		.filter(isCallable)
		.map(({ exportName, kind, middleware, checksInput }) => ({
			id: createDeclaredId(sourceKey, exportName),
			file,
			sourceKey,
			exportName,
			kind: kind === SERVER_FUNCTION ? ('function' as const) : ('refresh' as const),
			middleware,
			checksInput,
		}));
}

/** Every `serverFunction()` and every part with `refresh` in {@link functionRoots}, in a stable order. */
export const findServerFunctions = (app: AppConfig): RegisteredFunction[] =>
	listSearchedFiles(app).flatMap((file) => readServerFunctions(app, file));

/**
 * The function or refreshable part `id`, for development.
 *
 * @throws The error of a file that declares wrongly, but only when no other file has `id`: a file someone is editing
 * does not stop the calls to functions in the others.
 */
export function findServerFunction(app: AppConfig, id: string): RegisteredFunction | undefined {
	let failure: unknown;
	for (const file of listSearchedFiles(app)) {
		try {
			const found = readServerFunctions(app, file).find((entry) => entry.id === id);
			if (found) return found;
		} catch (error) {
			failure ??= error;
		}
	}
	if (failure !== undefined) throw failure;
	return undefined;
}

/** Whether a declaration can be called from the browser: a function, or a part that can be refreshed. */
export const isCallable = ({ kind, refreshes }: DeclaredCall): boolean => kind === SERVER_FUNCTION || refreshes;

/**
 * Writes the module that maps the id of each function and refreshable part to its lazy import, and returns its path.
 *
 * @remarks
 * It is an entry of the server graph, so a function runs from the same module instance a Page imports, and a module
 * loads on the first call to it. Development does not use it.
 */
export function writeFunctionRegistry(app: AppConfig): string {
	const registry = path.join(app.absolutePaths.workDir, FUNCTION_REGISTRY_FILE);
	const entries = findServerFunctions(app).map(({ id, file, exportName }) => {
		const specifier = path.relative(path.dirname(registry), file);
		return `\t[${JSON.stringify(id)}, async () => (await import(${JSON.stringify(specifier)})).${exportName}],`;
	});
	const source = `export const serverFunctions = new Map([\n${entries.join('\n')}\n]);\n`;
	fileSystem.write(registry, source);
	return registry;
}
