import { describe, expect, it } from 'vitest';
import type { EcoComponentConfig } from '@ecopages/core';
import { collectFromConfigForest, walkConfigForest } from './component-config-traversal.ts';

describe('component-config-traversal', () => {
	it('walks each config node only once across nested cycles', () => {
		const leaf: EcoComponentConfig = { dependencies: { scripts: ['./leaf.script.ts'] } };
		const child: EcoComponentConfig = { dependencies: { components: [{ config: leaf }] } };
		const root: EcoComponentConfig = {
			dependencies: {
				components: [{ config: child }, { config: leaf }],
			},
		};

		leaf.layouts = [{ config: child }];

		const visited: EcoComponentConfig[] = [];
		walkConfigForest([root], (config) => {
			visited.push(config);
		});

		expect(visited).toEqual([root, child, leaf]);
	});

	it('collects values from multiple roots with shared dedupe traversal', () => {
		const shared: EcoComponentConfig = { dependencies: { scripts: ['./shared.script.ts'] } };
		const first: EcoComponentConfig = { dependencies: { components: [{ config: shared }] } };
		const second: EcoComponentConfig = {
			dependencies: { components: [{ config: shared }], scripts: ['./second.script.ts'] },
		};

		const values = collectFromConfigForest([first, second], (config) =>
			(config.dependencies?.scripts ?? []).map(String),
		);

		expect(values).toEqual(['./shared.script.ts', './second.script.ts']);
	});
});
