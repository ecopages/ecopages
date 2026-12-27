import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it } from 'vitest';
import { createRequestPipelineMetricsState } from '@ecopages/core/build';
import type { EcoBuildOnLoadArgs, EcoBuildOnLoadResult, EcoBuildPluginBuilder } from '@ecopages/core/integration/build';
import { normalizeMdxPageModule } from '../ecopages-jsx-mdx.ts';
import { createMdxLoaderPlugin, resolveMdxCompilerOptions } from '../ecopages-jsx-mdx-loader.ts';

function createBuilderHarness() {
	let onLoadCallback:
		| ((args: EcoBuildOnLoadArgs) => EcoBuildOnLoadResult | undefined | Promise<EcoBuildOnLoadResult | undefined>)
		| undefined;

	const builder: EcoBuildPluginBuilder = {
		onResolve() {},
		onLoad(_options, callback) {
			onLoadCallback = callback;
		},
		module() {},
		transform() {},
		onEnd() {},
		addWatchFile() {},
		exposeImport: async () => {},
		resolve: async () => undefined,
	};

	return {
		builder,
		getOnLoadCallback() {
			if (!onLoadCallback) {
				throw new Error('Expected loader plugin to register an onLoad callback');
			}
			return onLoadCallback;
		},
	};
}

describe('ecopages-jsx-mdx', () => {
	const tempDirs: string[] = [];

	afterEach(() => {
		for (const tempDir of tempDirs.splice(0)) {
			rmSync(tempDir, { force: true, recursive: true });
		}
	});

	it('creates MDX loader plugin with ecopages-jsx integration and projectRoot', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'ecopages-jsx-mdx-test-')));
		tempDirs.push(tempDir);

		writeFileSync(
			path.join(tempDir, 'child.tsx'),
			"import { eco } from '@ecopages/core';\nexport const Child = eco.component({ render: () => '' });",
		);
		writeFileSync(path.join(tempDir, 'style.css'), '.test { color: red; }');

		const filePath = path.join(tempDir, 'post.mdx');
		writeFileSync(
			filePath,
			["import { Child } from './child';", "import './style.css';", '', '# JSX MDX'].join('\n'),
		);

		const compilerOptions = resolveMdxCompilerOptions({});
		const plugin = createMdxLoaderPlugin({
			compilerOptions,
			extensions: ['.mdx'],
			projectRoot: tempDir,
			requestPipelineMetrics: createRequestPipelineMetricsState(),
		});

		const { builder, getOnLoadCallback } = createBuilderHarness();
		plugin.setup(builder);
		const onLoad = getOnLoadCallback();

		const result = await onLoad({ path: filePath });
		expect(result?.contents).not.toContain("import './style.css';");
		expect(result?.contents).toContain('bindComponentIdentity');
		expect(result?.contents).toContain('attachDiscoveredDependencies');
		expect(result?.contents).toContain('integration: "ecopages-jsx"');
		expect(result?.contents).toContain('components: () => [Child]');
	});

	it('names the attributes of Markdown elements as HTML does, as @ecopages/jsx renders them', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'ecopages-jsx-mdx-test-')));
		tempDirs.push(tempDir);
		const filePath = path.join(tempDir, 'post.mdx');
		writeFileSync(filePath, '```ts\nconst x = 1;\n```\n');

		const plugin = createMdxLoaderPlugin({
			compilerOptions: resolveMdxCompilerOptions({}),
			extensions: ['.mdx'],
			projectRoot: tempDir,
			requestPipelineMetrics: createRequestPipelineMetricsState(),
		});
		const { builder, getOnLoadCallback } = createBuilderHarness();
		plugin.setup(builder);

		const result = await getOnLoadCallback()({ path: filePath });

		expect(result?.contents).toContain('class: "language-ts"');
		expect(result?.contents).not.toContain('className');
	});

	it('reuses loader-attributed config by reference', () => {
		const identity = { id: 'post', file: '/tmp/post.mdx', integration: 'ecopages-jsx' };
		const config = { identity, dependencies: { stylesheets: ['./post.css'] } };
		const Page = Object.assign(
			function MDXContent() {
				return null;
			},
			{ config },
		);

		const normalized = normalizeMdxPageModule('/tmp/post.mdx', {
			default: Page,
			config,
		});

		expect(normalized.config).toBe(config);
		expect(normalized.default.config).toBe(config);
	});

	it('throws when MDX page config is missing identity', () => {
		expect(() =>
			normalizeMdxPageModule('/tmp/post.mdx', {
				default: function MDXContent() {
					return null;
				},
			}),
		).toThrow(/missing component identity/);
	});
});
