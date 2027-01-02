import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { finalizeEcoPagesConfig } from '@ecopages/core/config';
import type { EcoBuildOnLoadResult, EcoBuildPlugin, EcoBuildPluginBuilder } from '@ecopages/core/integration/build';
import * as SolidWeb from '@solidjs/web';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveMdxComponents } from '../mdx-runtime.ts';
import { solidPlugin } from '../solid.plugin.ts';

type TransformResult = { code: string; map?: unknown } | string | undefined;

async function runLoad(plugin: EcoBuildPlugin, filePath: string): Promise<EcoBuildOnLoadResult | undefined> {
	let result: EcoBuildOnLoadResult | undefined;
	let matched = false;
	const builder: EcoBuildPluginBuilder = {
		onResolve() {},
		onLoad({ filter, exclude }, callback) {
			if (matched || !filter.test(filePath) || exclude?.test(filePath)) return;
			matched = true;
			result = callback({ path: filePath }) as EcoBuildOnLoadResult | undefined;
		},
		module() {},
		transform() {},
		onEnd() {},
		addWatchFile() {},
		async exposeImport() {},
		resolve: async () => undefined,
	};
	await plugin.setup(builder);
	return await result;
}

async function runTransforms(
	plugins: readonly EcoBuildPlugin[],
	code: string,
	id: string,
): Promise<{ code: string; map?: unknown }> {
	let current = code;
	let lastMap: unknown;
	for (const plugin of plugins) {
		const handlers: Array<{
			filter: RegExp;
			exclude?: RegExp;
			callback: (code: string, id: string) => TransformResult | Promise<TransformResult>;
		}> = [];
		const builder: EcoBuildPluginBuilder = {
			onResolve() {},
			onLoad() {},
			module() {},
			transform({ filter, exclude }, callback) {
				handlers.push({ filter, exclude, callback });
			},
			onEnd() {},
			addWatchFile() {},
			async exposeImport() {},
			resolve: async () => undefined,
		};
		await plugin.setup(builder);
		for (const handler of handlers) {
			if (!handler.filter.test(id) || handler.exclude?.test(id)) continue;
			const transformed = await handler.callback(current, id);
			if (transformed === undefined) continue;
			if (typeof transformed === 'string') {
				current = transformed;
			} else {
				current = transformed.code;
				if (transformed.map !== undefined) lastMap = transformed.map;
			}
		}
	}
	return { code: current, map: lastMap };
}

/** Evaluates compiled Solid SSR MDX output against the real `@solidjs/web` runtime. */
function evaluateSolidSsrModule(
	code: string,
	extraBindings: Record<string, unknown> = {},
): { default: (props?: Record<string, unknown>) => unknown; config?: Record<string, unknown> } {
	const withoutImports = code
		.replace(/^import\s+\{[^}]*\}\s+from\s+['"]@solidjs\/web['"];?\s*$/gm, '')
		.replace(/^import\s+\{[^}]*\}\s+from\s+['"]@ecopages\/solid\/mdx-runtime['"];?\s*$/gm, '')
		.replace(/^import\s+\{[^}]*\}\s+from\s+['"]@ecopages\/core['"];?\s*$/gm, '')
		.replace(/^export\s+default\s+function\s+(\w+)/gm, 'function $1')
		.replace(/^export\s+const\s+/gm, 'const ');

	const bindComponentIdentity = (identity: Record<string, unknown>, target: Record<string, unknown>) => ({
		...target,
		identity,
	});
	const attachDiscoveredDependencies = () => {};
	const solidBindings = Object.entries(SolidWeb);
	const aliases: string[] = [];
	for (const match of code.matchAll(/^import\s+\{([^}]*)\}\s+from\s+['"]@solidjs\/web['"];?$/gm)) {
		for (const part of match[1]!.split(',')) {
			const trimmed = part.trim();
			if (!trimmed) continue;
			const [imported, local = imported] = trimmed.split(/\s+as\s+/).map((item) => item.trim());
			aliases.push(`const ${local} = __SolidWeb[${JSON.stringify(imported)}];`);
		}
	}
	for (const match of code.matchAll(/^import\s+\{([^}]*)\}\s+from\s+['"]@ecopages\/solid\/mdx-runtime['"];?$/gm)) {
		for (const part of match[1]!.split(',')) {
			const trimmed = part.trim();
			if (!trimmed) continue;
			const [imported, local = imported] = trimmed.split(/\s+as\s+/).map((item) => item.trim());
			aliases.push(`const ${local} = __MdxRuntime[${JSON.stringify(imported)}];`);
		}
	}

	const fn = new Function(
		'__SolidWeb',
		'__MdxRuntime',
		'bindComponentIdentity',
		'attachDiscoveredDependencies',
		...Object.keys(extraBindings),
		`${aliases.join('\n')}\n${withoutImports}\nreturn { default: MDXContent, config: typeof config !== 'undefined' ? config : undefined };`,
	);
	return fn(
		Object.fromEntries(solidBindings),
		{ resolveMdxComponents },
		bindComponentIdentity,
		attachDiscoveredDependencies,
		...Object.values(extraBindings),
	);
}

describe('Solid MDX compilation pipeline', () => {
	const tempDirs: string[] = [];

	afterEach(() => {
		for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
	});

	async function compileMdx(
		source: string,
		options: {
			fileName?: string;
			plugin?: ReturnType<typeof solidPlugin>;
			environment?: 'server' | 'browser';
			basePath?: string;
		} = {},
	) {
		const dir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'solid-mdx-')));
		tempDirs.push(dir);
		const filePath = path.join(dir, options.fileName ?? 'post.mdx');
		writeFileSync(filePath, source);
		const plugin = options.plugin ?? solidPlugin({ mdx: {} });
		const appConfig = await finalizeEcoPagesConfig({
			rootDir: dir,
			basePath: options.basePath,
			integrations: [plugin],
		});
		const plugins = plugin.plugins(appConfig);
		const loader = plugins.find((entry) => entry.name === 'solid-mdx-loader');
		if (!loader) throw new Error('Expected solid-mdx-loader plugin');
		const loaded = await runLoad(loader, filePath);
		if (!loaded || typeof loaded.contents !== 'string') throw new Error('Expected MDX loader output');
		const env = options.environment ?? 'server';
		const envPlugins = plugins.filter(
			(entry) => entry !== loader && (!entry.environments || entry.environments.includes(env)),
		);
		const transformed = await runTransforms(envPlugins, loaded.contents, filePath);
		return { filePath, loaded, transformed };
	}

	it('compiles markdown, HTML attributes, SVG casing, and CSS styles to hydratable Solid SSR and DOM', async () => {
		const mdx = [
			'# Hello **Solid**',
			'',
			'<div class="hero" tabindex="0" style={{ "background-color": "red" }}>',
			'  <svg viewBox="0 0 10 10"><path stroke-width="2" d="M0 0" /></svg>',
			'</div>',
		].join('\n');

		const { transformed: server } = await compileMdx(mdx, { environment: 'server' });
		const { transformed: browser } = await compileMdx(mdx, { environment: 'browser' });

		expect(server.code).toContain('ssrHydrationKey');
		expect(browser.code).toContain('getNextElement');

		const mod = evaluateSolidSsrModule(server.code);
		const html = SolidWeb.renderToString(() => mod.default({}), { noScripts: true });

		expect(html).toContain('<h1');
		expect(html).toContain('Hello ');
		expect(html).toContain('<strong');
		expect(html).toContain('Solid</strong></h1>');
		expect(html).toContain('class="hero"');
		expect(html).toContain('tabindex="0"');
		expect(html).toContain('background-color:red');
		expect(html).toContain('viewBox="0 0 10 10"');
		expect(html).toContain('stroke-width="2"');
	});

	it('renders rehype-injected HTML attributes and inline styles with HTML/CSS casing', async () => {
		const rehypeAnnotate = () => (tree: { children?: Array<Record<string, unknown>> }) => {
			tree.children?.push({
				type: 'element',
				tagName: 'div',
				properties: {
					className: ['table-scroll'],
					tabIndex: 0,
					style: 'background-color: navy; font-size: 14px',
				},
				children: [{ type: 'text', value: 'Scrollable' }],
			});
		};

		const { transformed } = await compileMdx('# Notes\n', {
			plugin: solidPlugin({ mdx: { rehypePlugins: [rehypeAnnotate] } }),
		});

		const mod = evaluateSolidSsrModule(transformed.code);
		const html = SolidWeb.renderToString(() => mod.default({}), { noScripts: true });

		expect(html).toContain('class="table-scroll"');
		expect(html).toContain('tabindex="0"');
		expect(html).toContain('background-color:navy');
		expect(html).toContain('font-size:14px');
		expect(html).not.toContain('className');
		expect(html).not.toContain('backgroundColor');
	});

	it('supports components prop overrides with Solid components, string tags, and wrapper', async () => {
		const { transformed } = await compileMdx('# Title\n\nBody text\n');
		const mod = evaluateSolidSsrModule(transformed.code);

		const CustomHeading = (props: { children?: unknown }) =>
			SolidWeb.ssrElement('h2', { class: 'custom-h', children: props.children }, undefined, true);
		const CustomWrapper = (props: { children?: unknown }) =>
			SolidWeb.ssrElement('section', { 'data-wrap': 'yes', children: props.children }, undefined, true);

		const withComponents = SolidWeb.renderToString(
			() => mod.default({ components: { h1: CustomHeading, p: 'blockquote', wrapper: CustomWrapper } }),
			{ noScripts: true },
		);

		expect(withComponents).toContain('<section');
		expect(withComponents).toContain('data-wrap="yes"');
		expect(withComponents).toContain('<h2');
		expect(withComponents).toContain('class="custom-h"');
		expect(withComponents).toContain('Title</h2>');
		expect(withComponents).toContain('<blockquote');
		expect(withComponents).toContain('Body text</blockquote>');

		const withStringWrapper = SolidWeb.renderToString(() => mod.default({ components: { wrapper: 'article' } }), {
			noScripts: true,
		});
		expect(withStringWrapper).toContain('<article');
		expect(withStringWrapper).toContain('</article>');

		const { transformed: destructuredOnly } = await compileMdx('<Callout>Hi</Callout>\n');
		const destructuredMod = evaluateSolidSsrModule(destructuredOnly.code);
		const withDestructuredString = SolidWeb.renderToString(
			() => destructuredMod.default({ components: { Callout: 'aside' } }),
			{ noScripts: true },
		);
		expect(withDestructuredString).toContain('<aside');
		expect(withDestructuredString).toContain('Hi</aside>');
	});

	it('rewrites root-relative markdown links under basePath and supports custom extensions', async () => {
		const { transformed, filePath } = await compileMdx('Read [Guide](/guide)\n', {
			fileName: 'entry.solid.mdx',
			basePath: '/docs',
			plugin: solidPlugin({ extensions: ['.solid.tsx'], mdx: { extensions: ['.solid.mdx'] } }),
		});

		const mod = evaluateSolidSsrModule(transformed.code);
		const html = SolidWeb.renderToString(() => mod.default({}), { noScripts: true });

		expect(html).toContain('href="/docs/guide/"');
		expect(transformed.map).toBeDefined();
		const parsedMap =
			typeof transformed.map === 'string'
				? (JSON.parse(transformed.map) as { sources?: string[] })
				: (transformed.map as { sources?: string[] });
		expect(parsedMap.sources).toEqual([filePath]);
	});

	it('declares Solid JSX module types in appTypes() only when mdx is enabled', () => {
		expect(solidPlugin().appTypes()).toEqual({});

		const defaultMdx = solidPlugin({ mdx: {} }).appTypes();
		expect(Object.keys(defaultMdx.fileTypes ?? {})).toEqual(['.mdx']);
		expect(defaultMdx.fileTypes?.['.mdx']).toContain("from '@solidjs/web'");
		expect(defaultMdx.fileTypes?.['.mdx']).toContain('JSX.Element');

		const customMdx = solidPlugin({ mdx: { extensions: ['.solid.mdx', '.md'] } }).appTypes();
		expect(Object.keys(customMdx.fileTypes ?? {})).toEqual(['.solid.mdx', '.md']);
	});
});

describe('solidPlugin content extensions', () => {
	it('names the MDX endings, and none without MDX', () => {
		expect(solidPlugin({ mdx: { extensions: ['.mdx', '.md'] } }).contentExtensions()).toEqual(['.mdx', '.md']);
		expect(solidPlugin().contentExtensions()).toEqual([]);
	});
});
