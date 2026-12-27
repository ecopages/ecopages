import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compile } from '@mdx-js/mdx';
import sourceMap from 'source-map';
import { createRequestPipelineMetricsState } from '@ecopages/core/build';
import { getStylesheetKinds, type StylesheetKinds } from '@ecopages/core/integration';
import { Processor } from '@ecopages/core/processor';
import type { EcoBuildOnLoadArgs, EcoBuildOnLoadResult, EcoBuildPluginBuilder } from '@ecopages/core/integration/build';
import {
	createMdxLoaderPlugin as createMdxLoaderPluginWithMetrics,
	type MdxLoaderPluginOptions,
} from '../mdx-loader-plugin.ts';
import { resolveMdxCompilerOptions, type MdxCompilerOptionsInput } from '../core/mdx-utils.ts';

vi.mock('@mdx-js/mdx', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@mdx-js/mdx')>();
	return { ...actual, compile: vi.fn(actual.compile) };
});

function createMdxLoaderPlugin(options: Omit<MdxLoaderPluginOptions, 'requestPipelineMetrics'>) {
	return createMdxLoaderPluginWithMetrics({
		...options,
		requestPipelineMetrics: createRequestPipelineMetricsState(),
	});
}

function createBuilderHarness() {
	let onLoadCallback:
		| ((args: EcoBuildOnLoadArgs) => EcoBuildOnLoadResult | undefined | Promise<EcoBuildOnLoadResult | undefined>)
		| undefined;
	let onLoadFilter: RegExp | undefined;

	const builder: EcoBuildPluginBuilder = {
		onResolve() {},
		onLoad(options, callback) {
			onLoadFilter = options.filter;
			onLoadCallback = callback;
		},
		module() {},
		transform() {},
		onEnd() {},
		addWatchFile() {},
		async exposeImport() {},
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
		getOnLoadFilter() {
			if (!onLoadFilter) {
				throw new Error('Expected loader plugin to register an onLoad filter');
			}

			return onLoadFilter;
		},
	};
}

describe('createMdxLoaderPlugin', () => {
	const tempDirs: string[] = [];

	beforeEach(() => {
		vi.mocked(compile).mockClear();
	});

	afterEach(() => {
		for (const tempDir of tempDirs.splice(0)) {
			rmSync(tempDir, { force: true, recursive: true });
		}
	});

	it('treats opted-in .md files as MDX so ESM config is preserved', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'ecopages-mdx-loader-')));
		tempDirs.push(tempDir);

		const layoutsDir = path.join(tempDir, 'layouts', 'base-layout');
		mkdirSync(layoutsDir, { recursive: true });
		writeFileSync(path.join(layoutsDir, 'base-layout.kita.ts'), 'export const BaseLayout = () => "";');

		const pagesDir = path.join(tempDir, 'pages');
		mkdirSync(pagesDir, { recursive: true });
		const filePath = path.join(pagesDir, 'docs.md');
		writeFileSync(
			filePath,
			[
				"import { BaseLayout } from '../layouts/base-layout/base-layout.kita';",
				'',
				'export const config = {',
				'  layout: BaseLayout,',
				'};',
				'',
				'# Hello',
			].join('\n'),
		);

		const { builder, getOnLoadCallback } = createBuilderHarness();
		const plugin = createMdxLoaderPlugin({
			projectRoot: tempDir,
			compilerOptions: {
				jsxImportSource: '@kitajs/html',
				mdExtensions: ['.md'],
			},
		});

		plugin.setup(builder);

		const result = await getOnLoadCallback()({ path: filePath });

		expect(result?.contents).toContain("import {BaseLayout} from '../layouts/base-layout/base-layout.kita';");
		expect(result?.contents).toContain('export const config =');
		expect(result?.contents).toContain('Hello');
	});

	it('writes root-relative links under basePath and spells Page links, after the app remark plugins', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'ecopages-mdx-loader-')));
		tempDirs.push(tempDir);
		const filePath = path.join(tempDir, 'intro.mdx');
		writeFileSync(
			filePath,
			'[llms.txt](/llms.txt) [site](https://example.com/x) [top](#top) <a href="/about">About</a> ![logo](/logo)',
		);
		const remarkAddedLink = () => (tree: { children: unknown[] }) => {
			tree.children.push({ type: 'paragraph', children: [{ type: 'link', url: '/added', children: [] }] });
		};

		const { builder, getOnLoadCallback } = createBuilderHarness();
		const plugin = createMdxLoaderPlugin({
			projectRoot: tempDir,
			compilerOptions: { jsxImportSource: '@kitajs/html', remarkPlugins: [remarkAddedLink] },
			basePath: '/handbook',
		});
		plugin.setup(builder);
		const contents = String((await getOnLoadCallback()({ path: filePath }))?.contents);

		expect(contents).toContain('href: "/handbook/llms.txt"');
		expect(contents).toContain('href: "/handbook/added/"');
		expect(contents).toContain('href: "/handbook/about/"');
		expect(contents).toContain('src: "/handbook/logo"');
		expect(contents).toContain('href: "https://example.com/x"');
		expect(contents).toContain('href: "#top"');
	});

	it('spells Page links with a trailing slash and keys its cache on basePath', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'ecopages-mdx-loader-')));
		tempDirs.push(tempDir);
		const filePath = path.join(tempDir, 'intro.mdx');
		writeFileSync(filePath, '[intro](/docs/intro#a)');
		const options = { projectRoot: tempDir, compilerOptions: { jsxImportSource: '@kitajs/html' } };

		const { builder, getOnLoadCallback } = createBuilderHarness();
		const plugin = createMdxLoaderPlugin(options);
		plugin.setup(builder);
		const contents = String((await getOnLoadCallback()({ path: filePath }))?.contents);

		expect(contents).toContain('href: "/docs/intro/#a"');
		expect(plugin.cacheKey).not.toBe(createMdxLoaderPlugin({ ...options, basePath: '/handbook' }).cacheKey);
	});

	it('does not register .mdx in the standalone loader filter when only .md is configured', () => {
		const { builder, getOnLoadFilter } = createBuilderHarness();
		const plugin = createMdxLoaderPlugin({
			projectRoot: '/tmp',
			compilerOptions: {
				jsxImportSource: '@kitajs/html',
				mdxExtensions: [],
				mdExtensions: ['.md'],
			},
		});

		plugin.setup(builder);

		const filter = getOnLoadFilter();

		expect(filter.test('/tmp/docs.md')).toBe(true);
		expect(filter.test('/tmp/react-content.mdx')).toBe(false);
	});

	it('claims only integration-declared extensions when compiler options are resolved from mdx.extensions', () => {
		const { builder, getOnLoadFilter } = createBuilderHarness();
		const plugin = createMdxLoaderPlugin({
			projectRoot: '/tmp',
			compilerOptions: resolveMdxCompilerOptions({ extensions: ['.react.mdx'] }, { jsxImportSource: 'react' }),
		});

		plugin.setup(builder);

		const filter = getOnLoadFilter();

		expect(filter.test('/tmp/shared-demo-react.react.mdx')).toBe(true);
		expect(filter.test('/tmp/shared-demo.mdx')).toBe(false);
	});

	it('lets declared mdx.extensions replace compilerOptions.mdxExtensions instead of merging them', () => {
		const compilerOptions = resolveMdxCompilerOptions(
			{
				extensions: ['.react.mdx'],
				compilerOptions: { mdxExtensions: ['.mdx'] },
			},
			{ jsxImportSource: 'react' },
		);

		expect(compilerOptions.mdxExtensions).toEqual(['.react.mdx']);

		const { builder, getOnLoadFilter } = createBuilderHarness();
		const plugin = createMdxLoaderPlugin({
			projectRoot: '/tmp',
			compilerOptions,
		});

		plugin.setup(builder);

		const filter = getOnLoadFilter();

		expect(filter.test('/tmp/shared-demo-react.react.mdx')).toBe(true);
		expect(filter.test('/tmp/shared-demo.mdx')).toBe(false);
	});

	it('reuses compiled output for unchanged MDX source', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'ecopages-mdx-loader-cache-')));
		tempDirs.push(tempDir);

		const filePath = path.join(tempDir, 'page.mdx');
		writeFileSync(filePath, '# Hello\n');

		const { builder, getOnLoadCallback } = createBuilderHarness();
		const plugin = createMdxLoaderPlugin({ projectRoot: tempDir });
		plugin.setup(builder);
		const onLoad = getOnLoadCallback();

		const first = await onLoad({ path: filePath });
		await onLoad({ path: filePath });

		expect(compile).toHaveBeenCalledTimes(1);
		expect(first?.contents).toContain('bindComponentIdentity');
	});

	it('reuses compiled output across builds that share one loader', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'ecopages-mdx-loader-shared-')));
		tempDirs.push(tempDir);

		const filePath = path.join(tempDir, 'page.mdx');
		writeFileSync(filePath, '# Hello\n');

		const plugin = createMdxLoaderPlugin({ projectRoot: tempDir });
		for (let build = 0; build < 2; build += 1) {
			const { builder, getOnLoadCallback } = createBuilderHarness();
			plugin.setup(builder);
			await getOnLoadCallback()({ path: filePath });
		}

		expect(compile).toHaveBeenCalledTimes(1);
	});

	it('recompiles when the MDX source changes', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'ecopages-mdx-loader-edit-')));
		tempDirs.push(tempDir);

		const filePath = path.join(tempDir, 'page.mdx');
		writeFileSync(filePath, '# Before\n');

		const { builder, getOnLoadCallback } = createBuilderHarness();
		createMdxLoaderPlugin({ projectRoot: tempDir }).setup(builder);
		const onLoad = getOnLoadCallback();

		await onLoad({ path: filePath });
		writeFileSync(filePath, '# After\n');
		const edited = await onLoad({ path: filePath });

		expect(compile).toHaveBeenCalledTimes(2);
		expect(edited?.contents).toContain('After');
	});

	it('recompiles when compiler plugin functions change and the source does not', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'ecopages-mdx-loader-plugins-')));
		tempDirs.push(tempDir);

		const filePath = path.join(tempDir, 'page.mdx');
		writeFileSync(filePath, '# Hello\n');

		const loadWithPlugins = async (remarkPlugins: Array<() => void>) => {
			const { builder, getOnLoadCallback } = createBuilderHarness();
			const plugin = createMdxLoaderPlugin({
				projectRoot: tempDir,
				compilerOptions: { remarkPlugins },
			});
			plugin.setup(builder);
			return getOnLoadCallback()({ path: filePath });
		};

		await loadWithPlugins([
			function remarkPluginAlpha() {
				return;
			},
		]);
		await loadWithPlugins([
			function remarkPluginBeta() {
				return;
			},
		]);

		expect(compile).toHaveBeenCalledTimes(2);
	});

	it('applies one shared top-level remark plugin once in both React and JSX pipelines', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'ecopages-mdx-loader-plugin-options-')));
		tempDirs.push(tempDir);

		const filePath = path.join(tempDir, 'page.mdx');
		writeFileSync(filePath, '# Hello\n');

		let pluginRuns = 0;
		const mdxOptions = {
			remarkPlugins: [
				function countRemarkRuns() {
					return () => {
						pluginRuns += 1;
					};
				},
			],
		} satisfies MdxCompilerOptionsInput;
		for (const jsxImportSource of ['react', '@ecopages/jsx'] as const) {
			const compilerOptions = resolveMdxCompilerOptions(mdxOptions, { jsxImportSource });
			const { builder, getOnLoadCallback } = createBuilderHarness();
			createMdxLoaderPlugin({ projectRoot: tempDir, compilerOptions }).setup(builder);
			await getOnLoadCallback()({ path: filePath });
		}

		expect(pluginRuns).toBe(2);
		expect(compile).toHaveBeenCalledTimes(2);
	});

	it('rejects plugin lists inside a shared compilerOptions variable', () => {
		const compilerOptionsWithPlugins = { remarkPlugins: [] };
		const mdxOptions = {
			// @ts-expect-error Shared options allow plugin lists only at the top level.
			compilerOptions: compilerOptionsWithPlugins,
		} satisfies MdxCompilerOptionsInput;

		expect(mdxOptions.compilerOptions).toBe(compilerOptionsWithPlugins);
	});

	it('discovers component and CSS imports and strips bare CSS in compiled MDX', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'ecopages-mdx-loader-deps-')));
		tempDirs.push(tempDir);

		writeFileSync(
			path.join(tempDir, 'tsconfig.json'),
			JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '@/*': ['./*'] } } }),
		);
		writeFileSync(
			path.join(tempDir, 'child.ts'),
			`import { eco } from '@ecopages/core';\nexport const Child = eco.component({ render: () => '' });`,
		);
		writeFileSync(path.join(tempDir, 'post.css'), '.post { color: blue; }');

		const filePath = path.join(tempDir, 'post.mdx');
		writeFileSync(
			filePath,
			[
				"import { Child } from './child';",
				"import './post.css';",
				'',
				'# Post Title',
				'',
				'```tsx',
				"import './ignored.css';",
				'```',
			].join('\n'),
		);

		const { builder, getOnLoadCallback } = createBuilderHarness();
		const plugin = createMdxLoaderPlugin({ projectRoot: tempDir });
		plugin.setup(builder);
		const onLoad = getOnLoadCallback();

		const result = await onLoad({ path: filePath });

		expect(result?.contents).not.toContain("import './post.css';");
		expect(result?.contents).toContain("import {Child} from './child';");
		expect(result?.contents).toContain('bindComponentIdentity');
		expect(result?.contents).toContain('attachDiscoveredDependencies');
		expect(result?.contents).not.toContain('bindMdxComponentIdentity');
		expect(result?.contents).toContain('components: () => [Child]');
		expect(result?.contents).toContain('post.css');
		expect(result?.contents).not.toContain('ignored.css"]');
		expect(result?.contents).toContain("import './ignored.css';");
		expect(result?.contents).not.toContain('sourceMappingURL=');
		const code = result?.contents as string;
		const contentColumn = code.indexOf('Post Title');
		const codeBeforePosition = code.slice(0, contentColumn);
		const serializedMap = JSON.stringify(result?.map);
		expect(serializedMap).toBeDefined();
		const original = await sourceMap.SourceMapConsumer.with(serializedMap!, null, (consumer) =>
			consumer.originalPositionFor({
				line: codeBeforePosition.split('\n').length,
				column: contentColumn - codeBeforePosition.lastIndexOf('\n') - 1,
			}),
		);
		expect(original).toMatchObject({ line: 4, source: expect.stringContaining('post.mdx') });
		expect(result?.map).toMatchObject({ sourcesContent: [expect.stringContaining('Post Title')] });
	});

	it('discovers the stylesheet extensions its creator passes, and only those', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'ecopages-mdx-loader-kinds-')));
		tempDirs.push(tempDir);
		const filePath = path.join(tempDir, 'post.mdx');
		writeFileSync(path.join(tempDir, 'card.scss'), '.card {}');
		writeFileSync(filePath, ["import './card.scss';", '', '# Post'].join('\n'));

		class SassProcessor extends Processor {
			async setup(): Promise<void> {}
		}
		const sass = new SassProcessor({
			name: 'sass',
			capabilities: [{ kind: 'stylesheet', extensions: ['*.scss'] }],
		});
		const load = async (stylesheets?: StylesheetKinds) => {
			const { builder, getOnLoadCallback } = createBuilderHarness();
			createMdxLoaderPlugin({ projectRoot: tempDir, stylesheets }).setup(builder);
			return (await getOnLoadCallback()({ path: filePath }))?.contents as string;
		};

		const delivered = await load(getStylesheetKinds({ processors: new Map([['sass', sass]]) }));
		expect(delivered).not.toContain("import './card.scss';");
		expect(delivered).toContain('card.scss');
		expect(await load()).toContain("import './card.scss';");
	});

	it('omits maps when includeSourceMap is disabled', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'ecopages-mdx-loader-no-map-')));
		tempDirs.push(tempDir);

		const filePath = path.join(tempDir, 'page.mdx');
		writeFileSync(filePath, '# Hello\n');
		const { builder, getOnLoadCallback } = createBuilderHarness();
		createMdxLoaderPlugin({ projectRoot: tempDir, includeSourceMap: false }).setup(builder);

		const result = await getOnLoadCallback()({ path: filePath });

		expect(result?.map).toBeUndefined();
	});

	it('re-runs discovery and reflects imported child changes even when MDX compile is cache-hit', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'ecopages-mdx-loader-dyn-')));
		tempDirs.push(tempDir);

		const childPath = path.join(tempDir, 'child.ts');
		// Initially child is just a helper function, not an eco.component
		writeFileSync(childPath, 'export const Child = () => "";');

		const filePath = path.join(tempDir, 'post.mdx');
		writeFileSync(filePath, ["import { Child } from './child';", '', '# Dynamic Test'].join('\n'));

		const { builder, getOnLoadCallback } = createBuilderHarness();
		const plugin = createMdxLoaderPlugin({ projectRoot: tempDir });
		plugin.setup(builder);
		const onLoad = getOnLoadCallback();

		const firstResult = await onLoad({ path: filePath });
		expect(compile).toHaveBeenCalledTimes(1);
		// Not an eco.component initially
		expect(firstResult?.contents).not.toContain('components: () => [Child]');

		// Now upgrade child to an eco.component
		writeFileSync(
			childPath,
			"import { eco } from '@ecopages/core';\nexport const Child = eco.component({ render: () => '' });",
		);

		// Second load: MDX file was NOT changed, so compile is cached!
		const secondResult = await onLoad({ path: filePath });
		expect(compile).toHaveBeenCalledTimes(1);
		// Attribution ran post-cache, so it dynamically discovered Child!
		expect(secondResult?.contents).toContain('components: () => [Child]');
	});

	it('keys the loader identity on the options that change its output', () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'ecopages-mdx-loader-')));
		tempDirs.push(tempDir);
		function remarkNamed() {}
		const withPlugin = { projectRoot: tempDir, compilerOptions: { remarkPlugins: [remarkNamed] } };

		expect(createMdxLoaderPlugin(withPlugin).cacheKey).toBe(createMdxLoaderPlugin(withPlugin).cacheKey);
		expect(createMdxLoaderPlugin({ projectRoot: tempDir }).cacheKey).not.toBe(
			createMdxLoaderPlugin(withPlugin).cacheKey,
		);
		expect(createMdxLoaderPlugin({ projectRoot: tempDir }).cacheKey).not.toBe(
			createMdxLoaderPlugin({ projectRoot: tempDir, includeSourceMap: false }).cacheKey,
		);
		expect(createMdxLoaderPlugin({ projectRoot: tempDir }).cacheKey).not.toBe(
			createMdxLoaderPlugin({ projectRoot: tempDir, compilerOptions: { jsxImportSource: 'react' } }).cacheKey,
		);
	});

	it('keys the loader identity the same in two project roots, holding no absolute path', () => {
		const first = createMdxLoaderPlugin({ projectRoot: '/builds/one/app' }).cacheKey;

		expect(createMdxLoaderPlugin({ projectRoot: '/srv/two/app' }).cacheKey).toBe(first);
		expect(first).not.toContain('/builds/one/app');
	});

	it('gives the script a document compiles to, with what its plugins add', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'ecopages-mdx-loader-')));
		tempDirs.push(tempDir);
		const file = path.join(tempDir, 'note.mdx');
		writeFileSync(file, '# Note');
		const remarkMore = () => (tree: { children: unknown[] }) => {
			tree.children.push({ type: 'heading', depth: 2, children: [{ type: 'text', value: 'More' }] });
		};
		const plugin = createMdxLoaderPlugin({
			projectRoot: tempDir,
			compilerOptions: { remarkPlugins: [remarkMore] },
		});

		expect(await plugin.compile(file)).toMatch(/Note[^]*More/);
	});

	it('throws if projectRoot is missing when creating the loader plugin', async () => {
		const { createMdxLoaderPlugin: createCore } = await import('../core/mdx-loader-plugin.ts');
		expect(() =>
			createCore({
				name: 'mdx-loader',
				projectRoot: '',
				requestPipelineMetrics: createRequestPipelineMetricsState(),
			}),
		).toThrow(/projectRoot is required/);
		expect(() => createMdxLoaderPlugin({ projectRoot: '' })).toThrow(/projectRoot is required/);
	});
});
