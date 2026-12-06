import type { EcoComponent, EcoComponentConfig } from '@ecopages/core';

/**
 * Walks a component config tree once, including nested layout configs and
 * dependency component configs.
 *
 * The shared React integration code performs several different analyses over the
 * same config graph. Centralizing the traversal keeps cycle handling and graph
 * shape assumptions in one place instead of repeating them in the renderer and
 * services.
 */
export function walkConfigTree(
	config: EcoComponentConfig | undefined,
	visitor: (config: EcoComponentConfig) => void,
	visited = new Set<EcoComponentConfig>(),
): void {
	if (!config || visited.has(config)) {
		return;
	}

	visited.add(config);
	visitor(config);

	for (const layout of config.layouts ?? []) {
		if (layout?.config) {
			walkConfigTree(layout.config, visitor, visited);
		}
	}

	for (const component of config.dependencies?.components ?? []) {
		walkConfigTree(component.config, visitor, visited);
	}
}

/**
 * Walks a forest of root component configs using one shared visited set.
 *
 * This is useful when a page contributes multiple config roots, such as a page
 * config plus a resolved layout config, and duplicate nested nodes should still
 * be processed only once.
 */
export function walkConfigForest(
	configs: Iterable<EcoComponentConfig | undefined>,
	visitor: (config: EcoComponentConfig) => void,
): void {
	const visited = new Set<EcoComponentConfig>();

	for (const config of configs) {
		walkConfigTree(config, visitor, visited);
	}
}

/**
 * Collects values from multiple config roots with one shared visited set.
 */
export function collectFromConfigForest<T>(
	configs: Iterable<EcoComponentConfig | undefined>,
	collector: (config: EcoComponentConfig) => T[],
): T[] {
	const values: T[] = [];

	walkConfigForest(configs, (node) => {
		values.push(...collector(node));
	});

	return values;
}

/**
 * Reads config roots from partial components while tolerating undefined config.
 */
export function getComponentConfigs(components: Partial<EcoComponent>[]): Array<EcoComponentConfig | undefined> {
	return components.map((component) => component.config);
}
