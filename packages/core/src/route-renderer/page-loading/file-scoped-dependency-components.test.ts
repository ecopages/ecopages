import { path } from '@ecopages/file-system/path';
import { describe, expect, test } from 'vitest';
import type { EcoComponent } from '../../types/contracts.ts';
import {
	attachEcoFileMetadataToConfig,
	collectComponentConfigFilePaths,
	collectDependencyWatchPaths,
	collectFileScopedDependencyComponents,
	collectPageDependencyComponents,
	createFileScopedDependencyComponent,
} from './file-scoped-dependency-components.ts';
import { SourceKeys } from '../../utils/source-key.ts';

describe('createFileScopedDependencyComponent', () => {
	test('returns undefined when no direct assets are declared', () => {
		expect(
			createFileScopedDependencyComponent({
				ownerFile: path.resolve('/app/pages/demo.tsx'),
				integrationName: 'react',
				dependencies: {},
			}),
		).toBeUndefined();
	});

	test('attaches owner file metadata for direct scripts', () => {
		const component = createFileScopedDependencyComponent({
			ownerFile: path.resolve('/app/pages/demo.tsx'),
			integrationName: 'react',
			dependencies: {
				scripts: ['./demo.client.ts'],
			},
		});

		expect(component?.config?.identity).toEqual(
			expect.objectContaining({
				file: path.resolve('/app/pages/demo.tsx'),
				integration: 'react',
			}),
		);
		expect(component?.config?.dependencies?.scripts).toEqual(['./demo.client.ts']);
	});
});

describe('collectFileScopedDependencyComponents', () => {
	test('keeps declared components and adds a file-scoped owner for direct assets', () => {
		const child = (() => null) as EcoComponent;
		child.config = {
			identity: { id: 'child', file: path.resolve('/app/components/child.tsx'), integration: 'react' },
		};

		const components = collectFileScopedDependencyComponents({
			ownerFile: path.resolve('/app/pages/demo.tsx'),
			integrationName: 'react',
			dependencies: {
				components: [child],
				scripts: ['./table.script.ts'],
			},
		});

		expect(components).toHaveLength(2);
		expect(components[0]).toBe(child);
		expect(components[1]?.config?.identity?.file).toBe(path.resolve('/app/pages/demo.tsx'));
		expect(components[1]?.config?.dependencies?.scripts).toEqual(['./table.script.ts']);
	});
});

describe('collectPageDependencyComponents', () => {
	test('resolves each contribution against its owner or the fallback page file', () => {
		const components = collectPageDependencyComponents({
			result: {
				contributions: [
					{ stylesheets: ['./page.css'] },
					{ stylesheets: ['./post.css'], ownerFile: path.resolve('/app/content/post.mdx') },
				],
			},
			fallbackOwnerFile: path.resolve('/app/pages/posts/[slug].tsx'),
			integrationName: 'react',
		});

		expect(components.map((component) => component.config?.identity?.file)).toEqual([
			path.resolve('/app/pages/posts/[slug].tsx'),
			path.resolve('/app/content/post.mdx'),
		]);
	});
});

describe('attachEcoFileMetadataToConfig', () => {
	test('keeps the source key the component meta transform gave the config', () => {
		const config = attachEcoFileMetadataToConfig(
			{ identity: { id: 'demo', file: 'src/pages/demo.mdx', integration: 'mdx' } },
			path.resolve('/app/src/pages/demo.mdx'),
			'mdx',
		);

		expect(config.identity).toEqual({ id: 'demo', file: 'src/pages/demo.mdx', integration: 'mdx' });
	});

	test('attaches owner file metadata to one config', () => {
		const config = attachEcoFileMetadataToConfig(
			{ dependencies: { scripts: ['./demo.ts'] } },
			path.resolve('/app/pages/demo.tsx'),
			'react',
		);

		expect(config.identity).toEqual(
			expect.objectContaining({
				file: path.resolve('/app/pages/demo.tsx'),
				integration: 'react',
			}),
		);
	});
});

describe('collectComponentConfigFilePaths', () => {
	test('walks nested dependency components and optional layouts', () => {
		const layout = (() => null) as EcoComponent;
		layout.config = {
			identity: { id: 'layout', file: path.resolve('/app/layouts/docs.tsx'), integration: 'ecopages-jsx' },
		};
		const child = (() => null) as EcoComponent;
		child.config = {
			identity: { id: 'child', file: 'components/demo.tsx', integration: 'ecopages-jsx' },
		};
		const page = (() => null) as EcoComponent;
		page.config = {
			identity: { id: 'page', file: path.resolve('/app/pages/docs/index.tsx'), integration: 'ecopages-jsx' },
			dependencies: { components: [child] },
			layouts: [layout],
		};

		const withoutLayouts = collectComponentConfigFilePaths([page], { keys: new SourceKeys(path.resolve('/app')) });
		expect(withoutLayouts.has(path.resolve('/app/pages/docs/index.tsx'))).toBe(true);
		expect(withoutLayouts.has(path.resolve('/app/components/demo.tsx'))).toBe(true);
		expect(withoutLayouts.has(path.resolve('/app/layouts/docs.tsx'))).toBe(false);

		const withLayouts = collectComponentConfigFilePaths([page], {
			keys: new SourceKeys(path.resolve('/app')),
			includeLayouts: true,
		});
		expect(withLayouts.has(path.resolve('/app/layouts/docs.tsx'))).toBe(true);
	});
});

describe('collectDependencyWatchPaths', () => {
	test('includes owner file and nested dependency component files', () => {
		const watchPaths = collectDependencyWatchPaths(
			path.resolve('/app/content/demo.mdx'),
			[
				{
					config: {
						identity: {
							id: 'demo-component',
							file: path.resolve('/app/components/demo.tsx'),
							integration: 'ecopages-jsx',
						},
					},
				},
			],
			new SourceKeys(path.resolve('/app')),
		);

		expect(watchPaths).toEqual(
			expect.arrayContaining([path.resolve('/app/content/demo.mdx'), path.resolve('/app/components/demo.tsx')]),
		);
		expect(watchPaths).toHaveLength(2);
	});
});
