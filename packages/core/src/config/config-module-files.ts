import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import { rolldown } from 'rolldown';
import { appLogger } from '../global/app-logger.ts';
import { fromRolldownModuleId } from '../build/rolldown/rolldown-module-id.ts';
import { isPathStrictlyInside } from '../utils/path-containment.ts';

const SCRIPT_MODULE_PATTERN = /\.(?:[cm]?[jt]sx?|json)$/;

/**
 * `id`, a module path as a build names it, in the spelling of `root`, or `undefined` when it is no project file: a
 * package module, or a file outside `root`.
 */
export function toProjectPath(id: string, realRoot: string, root: string): string | undefined {
	if (!path.isAbsolute(id) || id.split('/').includes('node_modules')) {
		return undefined;
	}
	const relativePath = path.relative(realRoot, id);
	if (!isPathStrictlyInside(id, realRoot)) {
		return undefined;
	}
	return path.join(root, relativePath);
}

/**
 * Collects the config module and the project files it imports, directly or transitively.
 *
 * @remarks
 * Only script and JSON files under `rootDir` and outside `node_modules` are followed. Packages, files outside
 * `rootDir`, imports that do not resolve and other file types stay external, so one unusual import does not
 * hide the rest. Paths use the spelling of `rootDir`, even when it contains a symlink. If the scan still
 * fails, only the config module is returned and a warning is logged; loading the config reports any real
 * error.
 */
export async function collectConfigModuleFiles(configFilePath: string, rootDir: string): Promise<string[]> {
	const root = path.resolve(rootDir);
	const realRoot = fileSystem.exists(root) ? fileSystem.realpath(root) : root;
	const configFile = path.resolve(configFilePath);
	const realConfigFile = fileSystem.exists(configFile) ? fileSystem.realpath(configFile) : configFile;
	const moduleFiles = new Set([configFile]);
	try {
		const bundle = await rolldown({
			input: configFile,
			cwd: root,
			platform: 'node',
			logLevel: 'silent',
			external: (rolldownId, _importer, isResolved) => {
				const id = fromRolldownModuleId(rolldownId);
				return (
					isResolved &&
					id !== realConfigFile &&
					(!SCRIPT_MODULE_PATTERN.test(id) || !toProjectPath(id, realRoot, root))
				);
			},
			plugins: [
				{
					name: 'ecopages-config-module-files',
					async resolveId(source, importer, options) {
						const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
						return resolved ?? { id: source, external: true };
					},
					moduleParsed(moduleInfo) {
						const projectPath = toProjectPath(fromRolldownModuleId(moduleInfo.id), realRoot, root);
						if (projectPath) moduleFiles.add(projectPath);
					},
				},
			],
		});
		try {
			await bundle.generate({ format: 'esm' });
		} finally {
			await bundle.close();
		}
	} catch (error) {
		appLogger.warn(
			`Could not collect the files imported by ${configFilePath}; only the config file is tracked.\n${error instanceof Error ? error.stack : String(error)}`,
		);
		return [configFile];
	}

	return Array.from(moduleFiles);
}
