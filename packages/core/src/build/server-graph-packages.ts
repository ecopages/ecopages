import { fileSystem } from '@ecopages/file-system';
import { parseModuleSource } from '../cache/module-parse-cache.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { toPackageRootSpecifier } from '../plugins/package-specifier.ts';

const CORE_PACKAGE = '@ecopages/core';

type SourceNode = { type?: string; source?: { value?: unknown } | null };

function isBareSpecifier(specifier: string): boolean {
	return !/^(?:\.|\/|[a-z]+:)/u.test(specifier);
}

function importedPackages(file: string): string[] {
	const program = parseModuleSource(file, fileSystem.readFileSync(file).toString(), { sourceType: 'module' }).program;
	const packages: string[] = [];
	for (const node of program.body as SourceNode[]) {
		if (
			node.type !== 'ImportDeclaration' &&
			node.type !== 'ExportNamedDeclaration' &&
			node.type !== 'ExportAllDeclaration'
		) {
			continue;
		}
		const specifier = node.source?.value;
		if (typeof specifier === 'string' && isBareSpecifier(specifier))
			packages.push(toPackageRootSpecifier(specifier));
	}
	return packages;
}

/**
 * The packages the server graph bundles even when they are installed compiled: core and the packages the config
 * module imports to build the app, its Integrations and Processors.
 *
 * @remarks
 * Bundling core gives the graph its own copy, which carries the graph's metadata (`emitted-deployment.ts`). An
 * Integration imports core, so it must be bundled with it: left external, it would load a second, native core. The
 * set comes from the config module and the project files it imports, not from a package-name rule.
 */
export function collectServerGraphBundlePackages(
	appConfig: EcoPagesAppConfig,
	configPath: string | undefined,
): string[] {
	const packages = new Set<string>([CORE_PACKAGE]);
	const configFiles = [configPath, ...(appConfig.absolutePaths.configModuleFiles ?? [])].filter(
		(file): file is string => typeof file === 'string' && fileSystem.exists(file),
	);
	for (const file of new Set(configFiles)) {
		for (const name of importedPackages(file)) packages.add(name);
	}
	return [...packages];
}
