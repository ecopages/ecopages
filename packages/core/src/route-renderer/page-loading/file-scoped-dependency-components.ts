import type { EcoComponent, EcoComponentConfig, EcoComponentDependencies } from '../../types/contracts.ts';
import type { PageDependenciesResult } from '../../types/contracts.ts';
import { contentHash } from '../../utils/content-hash.ts';
import type { SourceKeys } from '../../utils/source-key.ts';
import { bindComponentIdentity, getComponentIdentity, getComponentOwner } from '../../eco/component-identity.ts';
import { resolveDiscoveredWatchFiles } from '../../eco/discovered-dependency-paths.ts';
import {
	assertNoRemovedModules,
	listFileOwnedDependencyContributions,
} from '../../eco/page-dependency-contributions.ts';

/**
 * Attaches canonical file-backed identity to one component config.
 *
 * @remarks
 * A config the component meta transform attributed, as an MDX Page's `config` export, keeps the source key it holds,
 * so rendering it keys no file; any other is named by `ownerFile`.
 */
export function attachEcoFileMetadataToConfig(
	config: EcoComponentConfig,
	ownerFile: string,
	integrationName: string,
): EcoComponentConfig {
	const identity = getComponentIdentity(config);
	return bindComponentIdentity(
		{
			id: identity?.id ?? BigInt(`0x${contentHash(ownerFile, 16)}`).toString(36),
			file: identity?.file ?? ownerFile,
			integration: getComponentOwner(config, integrationName),
		},
		config,
	);
}

/**
 * Builds a synthetic component config rooted at one file so direct dependency
 * declarations can flow through the shared component dependency collector.
 */
export function createFileScopedDependencyComponent(options: {
	ownerFile: string;
	integrationName: string;
	dependencies: Pick<EcoComponentDependencies, 'scripts' | 'stylesheets'>;
}): Partial<EcoComponent> | undefined {
	assertNoRemovedModules(options.ownerFile, options.dependencies);
	const { scripts, stylesheets } = options.dependencies;
	if (!scripts?.length && !stylesheets?.length) {
		return undefined;
	}

	return {
		config: attachEcoFileMetadataToConfig(
			{ dependencies: { scripts, stylesheets } },
			options.ownerFile,
			options.integrationName,
		),
	};
}

/**
 * Expands one dependency bag into component roots understood by the shared collector.
 */
export function collectFileScopedDependencyComponents(options: {
	ownerFile: string;
	integrationName: string;
	dependencies: EcoComponentDependencies;
}): Array<EcoComponent | Partial<EcoComponent>> {
	const components: Array<EcoComponent | Partial<EcoComponent>> = [];

	if (options.dependencies.components?.length) {
		components.push(...options.dependencies.components);
	}

	const ownerComponent = createFileScopedDependencyComponent({
		ownerFile: options.ownerFile,
		integrationName: options.integrationName,
		dependencies: options.dependencies,
	});
	if (ownerComponent) {
		components.push(ownerComponent);
	}

	return components;
}

/**
 * Expands a page dependency result into collector roots, retaining each contribution's owner.
 */
export function collectPageDependencyComponents(options: {
	result: PageDependenciesResult;
	fallbackOwnerFile: string;
	integrationName: string;
}): Array<EcoComponent | Partial<EcoComponent>> {
	const components: Array<EcoComponent | Partial<EcoComponent>> = [];

	for (const contribution of listFileOwnedDependencyContributions(options.result)) {
		const { ownerFile, ...dependencies } = contribution;
		components.push(
			...collectFileScopedDependencyComponents({
				ownerFile: ownerFile ?? options.fallbackOwnerFile,
				integrationName: options.integrationName,
				dependencies,
			}),
		);
	}

	return components;
}

export type CollectComponentConfigFilePathsOptions = {
	/**
	 * Locates identity files and discovered paths; a file it cannot locate is one this process never compiled,
	 * which no edit reaches.
	 */
	keys: SourceKeys;
	includeLayouts?: boolean;
};

function visitNestedComponentConfigFilePaths(
	config: EcoComponentConfig,
	options: CollectComponentConfigFilePathsOptions,
	visit: (config: EcoComponentConfig | undefined) => void,
): void {
	for (const dependency of config.dependencies?.components ?? []) {
		visit(dependency?.config);
	}

	if (!options.includeLayouts) {
		return;
	}

	for (const layout of config.layouts ?? []) {
		visit(layout?.config);
	}
}

function visitComponentConfigFilePaths(
	config: EcoComponentConfig | undefined,
	options: CollectComponentConfigFilePathsOptions,
	files: Set<string>,
	visited: Set<EcoComponentConfig>,
	visit: (config: EcoComponentConfig | undefined) => void,
): void {
	const identityFile = getComponentIdentity(config)?.file;
	if (!identityFile || !config || visited.has(config)) {
		return;
	}

	visited.add(config);
	const { keys } = options;
	const file = keys.locate(keys.toKey(identityFile));
	if (file !== undefined) files.add(file);

	for (const watchFile of resolveDiscoveredWatchFiles(config, keys)) {
		files.add(watchFile);
	}

	visitNestedComponentConfigFilePaths(config, options, visit);
}

/** The identity file and the discovered barrel hops of each component and what it depends on. */
export function collectComponentConfigFilePaths(
	components: ReadonlyArray<EcoComponent | Partial<EcoComponent> | undefined>,
	options: CollectComponentConfigFilePathsOptions,
): Set<string> {
	const files = new Set<string>();
	const visited = new Set<EcoComponentConfig>();

	const visit = (config: EcoComponentConfig | undefined) => {
		visitComponentConfigFilePaths(config, options, files, visited, visit);
	};

	for (const component of components) {
		visit(component?.config);
	}

	return files;
}
