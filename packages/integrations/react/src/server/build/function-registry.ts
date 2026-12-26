import { resolveWorkspacePackageWatchRoots } from '@ecopages/core/build';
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

const SKIPPED_FOLDERS = new Set(['node_modules', 'dist']);

/** The folders the build looks for functions in: the app's sources and each package linked to it, such as a workspace's. */
export function functionRoots(app: AppConfig): string[] {
	const linked = resolveWorkspacePackageWatchRoots(app.rootDir).filter((root) => !isEcopagesPackage(root));
	return [app.absolutePaths.srcDir, ...linked.sort()];
}

function isEcopagesPackage(root: string): boolean {
	const { name } = JSON.parse(fileSystem.readFileSync(path.join(root, 'package.json'))) as { name?: string };
	return name?.startsWith('@ecopages/') === true;
}

function listSourceFiles(folder: string): string[] {
	return fileSystem.readdir(folder).flatMap(({ name, isDirectory, isFile }) => {
		if (isDirectory) {
			return name.startsWith('.') || SKIPPED_FOLDERS.has(name) ? [] : listSourceFiles(path.join(folder, name));
		}
		return isFile && /\.[cm]?[jt]sx?$/.test(name) && !/\.(?:test|spec)\./.test(name)
			? [path.join(folder, name)]
			: [];
	});
}

/** Every `serverFunction()` and every part with `refresh` in {@link functionRoots}, in a stable order. */
export function findServerFunctions(app: AppConfig): RegisteredFunction[] {
	const { sourceKeys } = requireAppRuntime(app);
	return functionRoots(app)
		.flatMap(listSourceFiles)
		.sort()
		.flatMap((file) => {
			const source = fileSystem.readFileSync(file);
			if (!source.includes(SERVER_PACKAGE)) return [];
			const sourceKey = sourceKeys.key(file);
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
		});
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
