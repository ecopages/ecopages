import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import {
	chmodSync,
	lstatSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
	mkdirSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { rolldown, type RolldownPlugin } from 'rolldown';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import {
	createServerGraphPlugins,
	SHARED_ENTRY_MODULES_MESSAGE,
	type ServerGraphBuildOptions,
} from './server-graph-plugins.ts';

const roots: string[] = [];

function createRoot(): string {
	const root = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'server-graph-plugins-'))));
	roots.push(root);
	return root;
}

function write(root: string, relative: string, content: string): string {
	const file = path.join(root, relative);
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, content);
	return file;
}

function graphOptions(root: string, overrides: Partial<ServerGraphBuildOptions> = {}): ServerGraphBuildOptions {
	return {
		entryPath: path.join(root, 'app.ts'),
		appRoot: root,
		cwd: path.relative(path.join(root, 'dist/server'), root),
		integrations: [{ name: 'kitajs', extensions: ['.kita.tsx'], compilesPageModules: false }],
		entryGraph: new Set([path.join(root, 'app.ts')]),
		routeEntries: () => [],
		...overrides,
	};
}

/** Builds `input` with the server graph plugins and returns each emitted file name and source. */
async function buildGraph(
	root: string,
	input: Record<string, string>,
	options: ServerGraphBuildOptions,
	plugins: RolldownPlugin[] = [],
): Promise<Map<string, string>> {
	const outdir = path.join(root, 'out');
	rmSync(outdir, { recursive: true, force: true });
	const bundle = await rolldown({
		input,
		cwd: root,
		platform: 'node',
		moduleTypes: { '.md': 'text' },
		external: (id) =>
			id === '@ecopages/core/view-reference' ||
			id.startsWith('@ecopages/image-processor') ||
			id.startsWith('node:'),
		plugins: [...plugins, ...createServerGraphPlugins(options)],
	});
	await bundle.write({
		dir: outdir,
		format: 'esm',
		preserveModules: true,
		preserveModulesRoot: root,
		entryFileNames: '[name]-[hash].mjs',
		chunkFileNames: '[name]-[hash].mjs',
	});
	await bundle.close();
	const files = new Map<string, string>();
	const walk = (dir: string) => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const file = path.join(dir, entry.name);
			if (entry.isDirectory()) walk(file);
			else files.set(path.relative(outdir, file), readFileSync(file, 'utf8'));
		}
	};
	walk(outdir);
	return files;
}

function fileFor(files: Map<string, string>, stem: string): string {
	const name = [...files.keys()].find((file) => file.startsWith(`${stem}-`));
	if (!name) throw new Error(`No output for ${stem} in ${[...files.keys()].join(', ')}`);
	return name;
}

afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('createServerGraphPlugins', () => {
	function barrelApp(root: string): Record<string, string> {
		write(root, 'views/card.kita.tsx', 'export default eco.page({ render: () => "card" });\n');
		write(root, 'components/index.ts', "export { default as Card } from '../views/card.kita.tsx';\n");
		write(root, 'handler.ts', "import { Card } from './components/index.ts';\nexport const view = Card;\n");
		write(root, 'app.ts', "import { view } from './handler.ts';\nexport default view;\n");
		write(root, 'pages/index.ts', "import { Card } from '../components/index.ts';\nexport default Card;\n");
		return { app: path.join(root, 'app.ts'), index: path.join(root, 'pages/index.ts') };
	}

	it('keeps a View Reference for a view only modules of the server entry import, apart from the real view', async () => {
		const root = createRoot();
		write(root, 'views/page.kita.tsx', 'export default eco.page({ render: () => "page" });\n');
		write(root, 'handler.ts', "import Page from './views/page.kita.tsx';\nexport const view = Page;\n");
		write(root, 'app.ts', "import { view } from './handler.ts';\nexport default view;\n");
		write(root, 'pages/index.ts', "import Page from '../views/page.kita.tsx';\nexport default Page;\n");
		const views: string[] = [];
		const shared: Array<ReadonlyMap<string, string>> = [];

		const files = await buildGraph(
			root,
			{ app: path.join(root, 'app.ts'), index: path.join(root, 'pages/index.ts') },
			graphOptions(root, {
				entryGraph: new Set([path.join(root, 'app.ts'), path.join(root, 'handler.ts')]),
				routeEntries: () => [path.join(root, 'pages/index.ts')],
				onEntryGraphView: (file) => views.push(file),
				onSharedModules: (modules) => shared.push(modules),
			}),
		);

		const handler = files.get(fileFor(files, 'handler'))!;
		const route = files.get(fileFor(files, 'index'))!;
		expect([...files.values()].some((source) => source.includes('createViewReference("views/page.kita.tsx"'))).toBe(
			true,
		);
		expect(handler).toMatch(/from "\.\/_virtual\/[^"]+"/u);
		expect(handler).not.toMatch(/from "\.\/views\/page\.kita-/u);
		expect(route).toMatch(/from "\.\/views\/page\.kita-[^"]+\.mjs"/u);
		expect([...files.keys()].filter((file) => /^views\/page\.kita-[^/]+\.mjs$/u.test(file))).toHaveLength(1);
		expect(views).toEqual([path.join(root, 'views/page.kita.tsx')]);
		expect(shared).toEqual([]);
	});

	it('reports each module of the entry graph that imports a view as a View Reference', async () => {
		const root = createRoot();
		write(root, 'views/page.kita.tsx', 'export default eco.page({ render: () => "page" });\n');
		write(root, 'handler.ts', "import Page from './views/page.kita.tsx';\nexport const view = Page;\n");
		write(root, 'app.ts', "import { view } from './handler.ts';\nexport default view;\n");
		const importers: string[] = [];

		await buildGraph(
			root,
			{ app: path.join(root, 'app.ts') },
			graphOptions(root, {
				entryGraph: new Set([path.join(root, 'app.ts'), path.join(root, 'handler.ts')]),
				onEntryGraphViewImporter: (file) => importers.push(file),
			}),
		);

		expect([...new Set(importers)]).toEqual([path.join(root, 'handler.ts')]);
	});

	it('imports a module of reuseModules from its emitted file, builds the rest, and reports each one reused', async () => {
		const root = createRoot();
		write(root, 'lib/layout.ts', "import { widget } from './widget.ts';\nexport const layout = widget;\n");
		write(root, 'lib/widget.ts', 'export const widget = 1;\n');
		write(root, 'lib/fresh.ts', 'export const fresh = 2;\n');
		write(
			root,
			'pages/index.ts',
			"import { layout } from '../lib/layout.ts';\nimport { fresh } from '../lib/fresh.ts';\nexport default [layout, fresh];\n",
		);
		const reused: string[] = [];

		const files = await buildGraph(
			root,
			{ index: path.join(root, 'pages/index.ts') },
			graphOptions(root, {
				reuseModules: new Map([[path.join(root, 'lib/layout.ts'), 'lib/layout-abc123.mjs']]),
				onReusedModule: (file) => reused.push(file),
			}),
		);

		expect(files.get(fileFor(files, 'index'))).toMatch(/from "\.\/lib\/layout-abc123\.mjs"/u);
		expect([...files.keys()].some((file) => file.startsWith('lib/layout-') || file.startsWith('lib/widget-'))).toBe(
			false,
		);
		expect([...files.keys()].some((file) => file.startsWith('lib/fresh-'))).toBe(true);
		expect(reused).toEqual([path.join(root, 'lib/layout.ts')]);
	});

	it('finds a module of the entry graph a route reaches through a virtual module', async () => {
		const root = createRoot();
		const input = barrelApp(root);
		write(root, 'pages/index.ts', "import { Card } from 'virtual:cards';\nexport default Card;\n");
		const barrel = path.join(root, 'components/index.ts');
		const virtualCards: RolldownPlugin = {
			name: 'virtual-cards',
			resolveId: (source) => (source === 'virtual:cards' ? '\0virtual:cards' : null),
			load: (id) => (id === '\0virtual:cards' ? `export { Card } from ${JSON.stringify(barrel)};\n` : null),
		};
		const shared: Array<ReadonlyMap<string, string>> = [];

		await expect(
			buildGraph(
				root,
				input,
				graphOptions(root, {
					entryGraph: new Set([input.app!, path.join(root, 'handler.ts'), barrel]),
					routeEntries: () => [input.index!],
					onSharedModules: (modules) => shared.push(modules),
				}),
				[virtualCards],
			),
		).rejects.toThrow(SHARED_ENTRY_MODULES_MESSAGE);
		expect(shared).toEqual([new Map([[barrel, input.index]])]);
	});

	it('stops the build before it emits anything when a route reaches a module of the entry graph, and names it', async () => {
		const root = createRoot();
		const input = barrelApp(root);
		const shared: Array<ReadonlyMap<string, string>> = [];

		await expect(
			buildGraph(
				root,
				input,
				graphOptions(root, {
					entryGraph: new Set([
						input.app!,
						path.join(root, 'handler.ts'),
						path.join(root, 'components/index.ts'),
					]),
					routeEntries: () => [input.index!],
					onSharedModules: (modules) => shared.push(modules),
				}),
			),
		).rejects.toThrow(SHARED_ENTRY_MODULES_MESSAGE);
		expect(shared).toEqual([new Map([[path.join(root, 'components/index.ts'), input.index]])]);
		expect(() => readdirSync(path.join(root, 'out'))).toThrow();
	});

	it('imports the real view in a module marked shared, such as a barrel a Page also imports', async () => {
		const root = createRoot();
		const input = barrelApp(root);
		const views: string[] = [];

		const files = await buildGraph(
			root,
			input,
			graphOptions(root, {
				entryGraph: new Set([
					input.app!,
					path.join(root, 'handler.ts'),
					path.join(root, 'components/index.ts'),
				]),
				sharedModules: new Map([[path.join(root, 'components/index.ts'), input.index!]]),
				routeEntries: () => [input.index!],
				onEntryGraphView: (file) => views.push(file),
			}),
		);

		expect(files.get(fileFor(files, 'components/index'))).toMatch(/from "\.\.\/views\/card\.kita-[^"]+\.mjs"/u);
		expect([...files.values()].some((source) => source.includes('createViewReference('))).toBe(false);
		expect(views).toEqual([path.join(root, 'views/card.kita.tsx')]);
	});

	it('names, as shared, a module a route reaches only through a view a shared module will import', async () => {
		const root = createRoot();
		write(root, 'views/badge.kita.tsx', 'export default eco.page({ render: () => "badge" });\n');
		write(root, 'lib/helper.ts', "import Badge from '../views/badge.kita.tsx';\nexport const helper = Badge;\n");
		write(root, 'lib/plain.ts', 'export const plain = 1;\n');
		write(
			root,
			'views/card.kita.tsx',
			"import '../lib/helper.ts';\nimport '../lib/plain.ts';\nexport default eco.page({ render: () => 'card' });\n",
		);
		write(root, 'components/index.ts', "export { default as Card } from '../views/card.kita.tsx';\n");
		write(
			root,
			'app.ts',
			"import './lib/helper.ts';\nimport './lib/plain.ts';\nexport { Card } from './components/index.ts';\n",
		);
		write(root, 'pages/index.ts', "export { Card as default } from '../components/index.ts';\n");
		const shared: Array<ReadonlyMap<string, string>> = [];

		await expect(
			buildGraph(
				root,
				{ app: path.join(root, 'app.ts'), index: path.join(root, 'pages/index.ts') },
				graphOptions(root, {
					entryGraph: new Set(
						['app.ts', 'lib/helper.ts', 'lib/plain.ts', 'components/index.ts'].map((file) =>
							path.join(root, file),
						),
					),
					routeEntries: () => [path.join(root, 'pages/index.ts')],
					onSharedModules: (modules) => shared.push(modules),
				}),
			),
		).rejects.toThrow(SHARED_ENTRY_MODULES_MESSAGE);
		expect([...shared[0]!.keys()].sort()).toEqual([
			path.join(root, 'components/index.ts'),
			path.join(root, 'lib/helper.ts'),
		]);
	});

	/** A View Reference whose view imports a barrel of the server entry's graph and renders the view it exports. */
	function viewImportsEntryBarrelApp(root: string): { app: string; barrel: string; featured: string } {
		write(root, 'views/post.kita.tsx', 'export default eco.page({ render: () => "post" });\n');
		write(root, 'views/registry.ts', "export { default as Post } from './post.kita.tsx';\n");
		const featured = write(
			root,
			'views/featured.kita.tsx',
			"import { Post } from './registry.ts';\nexport default eco.page({ render: () => Post });\n",
		);
		write(
			root,
			'app.ts',
			"import Featured from './views/featured.kita.tsx';\nimport { Post } from './views/registry.ts';\nexport default [Featured, Post];\n",
		);
		return { app: path.join(root, 'app.ts'), barrel: path.join(root, 'views/registry.ts'), featured };
	}

	it('names, as shared, a module of the entry graph that a View Reference view imports', async () => {
		const root = createRoot();
		const { app, barrel, featured } = viewImportsEntryBarrelApp(root);
		const shared: Array<ReadonlyMap<string, string>> = [];

		await expect(
			buildGraph(
				root,
				{ app },
				graphOptions(root, {
					entryGraph: new Set([app, barrel]),
					onSharedModules: (modules) => shared.push(modules),
				}),
			),
		).rejects.toThrow(SHARED_ENTRY_MODULES_MESSAGE);
		expect(shared).toEqual([new Map([[barrel, featured]])]);
	});

	it('gives a View Reference view the real view that a shared module of the entry graph exports', async () => {
		const root = createRoot();
		const { app, barrel, featured } = viewImportsEntryBarrelApp(root);

		const files = await buildGraph(
			root,
			{ app },
			graphOptions(root, { entryGraph: new Set([app, barrel]), sharedModules: new Map([[barrel, featured]]) }),
		);

		expect(files.get(fileFor(files, 'views/registry'))).toMatch(/from "\.\/post\.kita-[^"]+\.mjs"/u);
		expect(files.get(fileFor(files, 'views/featured.kita'))).not.toMatch(/view-ref/u);
	});

	it("collects the server entry's graph in scan mode, stopping at the views it imports", async () => {
		const root = createRoot();
		write(
			root,
			'views/page.kita.tsx',
			"import './view-only.ts';\nexport default eco.page({ render: () => 'page' });\n",
		);
		write(root, 'views/view-only.ts', 'export const viewOnly = true;\n');
		write(root, 'handler.ts', "import Page from './views/page.kita.tsx';\nexport const view = Page;\n");
		write(root, 'app.ts', "import { view } from './handler.ts';\nexport default view;\n");
		const { scan } = await import('rolldown/experimental');
		const collected: string[] = [];

		await scan({
			input: { app: path.join(root, 'app.ts') },
			cwd: root,
			platform: 'node',
			external: (id) => id === '@ecopages/core/view-reference' || id.startsWith('node:'),
			plugins: createServerGraphPlugins(graphOptions(root, { scanEntryGraph: (file) => collected.push(file) })),
		});

		expect(collected.sort()).toEqual([path.join(root, 'app.ts'), path.join(root, 'handler.ts')]);
	});

	it('fails, naming the module, the view and a route, when a shared module imports a view its Integration compiles itself', async () => {
		const root = createRoot();
		write(root, 'views/latest.html', '<h1>Latest</h1>\n');
		write(root, 'components/index.ts', "export { default as Latest } from '../views/latest.html';\n");
		write(root, 'app.ts', "export { Latest } from './components/index.ts';\n");
		write(root, 'pages/index.ts', "export { Latest as default } from '../components/index.ts';\n");

		await expect(
			buildGraph(
				root,
				{ app: path.join(root, 'app.ts'), index: path.join(root, 'pages/index.ts') },
				graphOptions(root, {
					entryGraph: new Set([path.join(root, 'app.ts'), path.join(root, 'components/index.ts')]),
					sharedModules: new Map([
						[path.join(root, 'components/index.ts'), path.join(root, 'pages/index.ts')],
					]),
					routeEntries: () => [path.join(root, 'pages/index.ts')],
					integrations: [{ name: 'html-pages', extensions: ['.html'], compilesPageModules: true }],
				}),
			),
		).rejects.toThrow(/components\/index\.ts imports views\/latest\.html.*app\.ts.*pages\/index\.ts/su);
	});

	it('fails when a module outside the server entry graph imports a view its Integration compiles itself', async () => {
		const root = createRoot();
		write(root, 'views/latest.html', '<h1>Latest</h1>\n');
		write(root, 'pages/index.ts', "export { default } from '../views/latest.html';\n");
		write(root, 'app.ts', 'export const ready = true;\n');

		await expect(
			buildGraph(
				root,
				{ app: path.join(root, 'app.ts'), index: path.join(root, 'pages/index.ts') },
				graphOptions(root, {
					integrations: [{ name: 'html-pages', extensions: ['.html'], compilesPageModules: true }],
				}),
			),
		).rejects.toThrow(/pages\/index\.ts imports views\/latest\.html.*server entry/su);
	});

	/** An app whose server entry renders a View Reference outside the Pages, which imports `viewImport`. */
	function viewReferenceApp(root: string, viewImport: string): { app: string; index: string } {
		write(
			root,
			'node_modules/@ecopages/image-processor/package.json',
			JSON.stringify({
				name: '@ecopages/image-processor',
				exports: { '.': { default: './src/index.ts' }, './runtime': { default: './src/runtime.ts' } },
			}),
		);
		write(root, 'node_modules/@ecopages/image-processor/src/index.ts', "export * from 'sharp';\n");
		write(root, 'node_modules/@ecopages/image-processor/src/runtime.ts', 'export const encode = 1;\n');
		write(
			root,
			'src/views/gallery.kita.tsx',
			`import * as images from '${viewImport}';\nexport default eco.page({ render: () => String(images) });\n`,
		);
		write(root, 'src/pages/index.ts', "export default 'home';\n");
		write(
			root,
			'app.ts',
			"import Gallery from './src/views/gallery.kita.tsx';\nexport const render = (ctx: { render: (view: unknown) => unknown }) => ctx.render(Gallery);\n",
		);
		return { app: path.join(root, 'app.ts'), index: path.join(root, 'src/pages/index.ts') };
	}

	it('fails, naming the view, when a View Reference reaches a build-only package as a Page would', async () => {
		const root = createRoot();
		const input = viewReferenceApp(root, '@ecopages/image-processor');

		await expect(
			buildGraph(
				root,
				input,
				graphOptions(root, {
					routeEntries: () => [input.index],
					serveConfigSource: 'export default {};\n',
				}),
			),
		).rejects.toThrow(
			'src/views/gallery.kita.tsx imports @ecopages/image-processor, which imports sharp. A production start loads every module app code imports, so it would load this build-only package.',
		);
	});

	it('builds a View Reference that imports only a runtime export', async () => {
		const root = createRoot();
		const input = viewReferenceApp(root, '@ecopages/image-processor/runtime');

		const files = await buildGraph(
			root,
			input,
			graphOptions(root, { routeEntries: () => [input.index], serveConfigSource: 'export default {};\n' }),
		);

		expect(files.get(fileFor(files, 'src/views/gallery.kita'))).toContain('@ecopages/image-processor/runtime');
	});

	it('turns an HTML view a handler of the server entry imports into a View Reference', async () => {
		const root = createRoot();
		write(root, 'views/latest.html', '<h1>Latest</h1>\n');
		write(root, 'handler.ts', "export { default } from './views/latest.html';\n");
		write(root, 'app.ts', "export const load = () => import('./handler.ts');\n");

		const files = await buildGraph(
			root,
			{ app: path.join(root, 'app.ts') },
			graphOptions(root, {
				entryGraph: new Set([path.join(root, 'app.ts'), path.join(root, 'handler.ts')]),
				integrations: [{ name: 'html-pages', extensions: ['.html'], compilesPageModules: true }],
			}),
		);

		expect([...files.values()].some((source) => source.includes('createViewReference("views/latest.html"'))).toBe(
			true,
		);
	});

	it('turns a view of a linked package outside the app root into a View Reference named by its package', async () => {
		const workspace = createRoot();
		const root = path.join(workspace, 'app');
		write(workspace, 'packages/ui/package.json', JSON.stringify({ name: '@acme/ui', version: '1.0.0' }));
		const view = write(
			workspace,
			'packages/ui/card.kita.tsx',
			'export default eco.page({ render: () => "card" });\n',
		);
		mkdirSync(path.join(root, 'node_modules/@acme'), { recursive: true });
		symlinkSync(path.join(workspace, 'packages/ui'), path.join(root, 'node_modules/@acme/ui'), 'dir');
		write(root, 'app.ts', "import Card from '@acme/ui/card.kita.tsx';\nexport default Card;\n");
		const views: string[] = [];

		const files = await buildGraph(
			root,
			{ app: path.join(root, 'app.ts') },
			graphOptions(root, { onEntryGraphView: (file) => views.push(file) }),
		);

		expect(
			[...files.values()].some((source) =>
				source.includes('createViewReference("package:@acme/ui@1.0.0/card.kita.tsx", "kitajs")'),
			),
		).toBe(true);
		expect(views).toEqual([view]);
	});

	it('names the View Reference module of a linked package view by its source key, not its path', async () => {
		const workspace = createRoot();
		const root = path.join(workspace, 'app');
		write(workspace, 'packages/ui/package.json', JSON.stringify({ name: '@acme/ui', version: '1.0.0' }));
		write(workspace, 'packages/ui/card.kita.tsx', 'export default eco.page({ render: () => "card" });\n');
		mkdirSync(path.join(root, 'node_modules/@acme'), { recursive: true });
		symlinkSync(path.join(workspace, 'packages/ui'), path.join(root, 'node_modules/@acme/ui'), 'dir');
		write(root, 'app.ts', "import Card from '@acme/ui/card.kita.tsx';\nexport default Card;\n");

		const bundle = await rolldown({
			input: { app: path.join(root, 'app.ts') },
			cwd: root,
			platform: 'node',
			external: (id) => id === '@ecopages/core/view-reference',
			plugins: createServerGraphPlugins(graphOptions(root)),
		});
		const { output } = await bundle.generate({ format: 'esm', preserveModules: true, preserveModulesRoot: root });
		await bundle.close();

		expect(output.map((chunk) => (chunk.type === 'chunk' ? chunk.facadeModuleId : undefined))).toContain(
			'\0ecopages:view-ref:package:@acme/ui@1.0.0/card.kita.tsx',
		);
	});

	it('fails the build for an HTML view of a linked package the server entry imports', async () => {
		const workspace = createRoot();
		const root = path.join(workspace, 'app');
		write(workspace, 'packages/ui/package.json', JSON.stringify({ name: '@acme/ui', version: '1.0.0' }));
		write(workspace, 'packages/ui/card.html', '<h1>card</h1>\n');
		mkdirSync(path.join(root, 'node_modules/@acme'), { recursive: true });
		symlinkSync(path.join(workspace, 'packages/ui'), path.join(root, 'node_modules/@acme/ui'), 'dir');
		write(root, 'app.ts', "import Card from '@acme/ui/card.html';\nexport default Card;\n");

		await expect(
			buildGraph(
				root,
				{ app: path.join(root, 'app.ts') },
				graphOptions(root, {
					integrations: [{ name: 'html-pages', extensions: ['.html'], compilesPageModules: true }],
				}),
			),
		).rejects.toThrow(/app\.ts imports .*packages\/ui\/card\.html, a \.html view of a package/su);
	});

	it.each([
		['an HTML', 'page.html', 'html-pages', true],
		['an MDX', 'page.mdx', 'mdx', false],
	])(
		'fails the build for %s view of a package the server entry imports, naming the fixes',
		async (_label, name, integration, compiles) => {
			const root = createRoot();
			write(
				root,
				'node_modules/@acme/shop/package.json',
				JSON.stringify({ name: '@acme/shop', version: '2.0.0' }),
			);
			write(root, `node_modules/@acme/shop/${name}`, '<h1>shop</h1>\n');
			write(root, 'app.ts', `import Page from '@acme/shop/${name}';\nexport default Page;\n`);
			const extension = path.extname(name);

			await expect(
				buildGraph(
					root,
					{ app: path.join(root, 'app.ts') },
					graphOptions(root, {
						integrations: [{ name: integration, extensions: [extension], compilesPageModules: compiles }],
					}),
				),
			).rejects.toThrow(
				new RegExp(
					`app\\.ts imports node_modules/@acme/shop/${name.replace('.', '\\.')}, a ${extension} view of a package.*Move the view into the app, or declare it with eco\\.page in a script module`,
					'su',
				),
			);
		},
	);

	it('turns a view of a package installed in node_modules into a View Reference named by its package', async () => {
		const root = createRoot();
		write(root, 'node_modules/@acme/shop/package.json', JSON.stringify({ name: '@acme/shop', version: '2.0.0' }));
		const view = write(
			root,
			'node_modules/@acme/shop/cart.kita.tsx',
			'export default eco.page({ render: () => "cart" });\n',
		);
		write(root, 'app.ts', "import Cart from '@acme/shop/cart.kita.tsx';\nexport default Cart;\n");
		const views: string[] = [];

		const files = await buildGraph(
			root,
			{ app: path.join(root, 'app.ts') },
			graphOptions(root, { onEntryGraphView: (file) => views.push(file) }),
		);

		expect(
			[...files.values()].some((source) =>
				source.includes('createViewReference("package:@acme/shop@2.0.0/cart.kita.tsx", "kitajs")'),
			),
		).toBe(true);
		expect(views).toEqual([view]);
	});

	it('refuses to bundle a module of Ecopages by its path, and leaves an import of one to the runtime', async () => {
		const root = createRoot();
		const core = path.resolve(path.dirname(path.fromFileUrl(import.meta.url)), '../../utils/source-key.ts');
		write(root, 'app.ts', "import 'core-file';\nexport default 1;\n");
		write(root, 'late.ts', "export default () => import('core-file');\n");
		const build = (id: string, external: boolean, entry = 'app.ts') =>
			buildGraph(root, { app: path.join(root, entry) }, graphOptions(root), [
				{ name: 'core-file', resolveId: (specifier) => (specifier === 'core-file' ? { id, external } : null) },
			]);

		await expect(build(core, false)).rejects.toThrow(
			`app.ts imports ${core}, a module of @ecopages/core, by its path`,
		);
		await expect(build(core, false, 'late.ts')).rejects.toThrow(
			`late.ts imports ${core}, a module of @ecopages/core`,
		);
		await expect(build(path.relative(path.cwd(), core), true)).resolves.toBeDefined();
	});

	it('imports a default-exported plain component of a package as itself, by a barrel or by its file', async () => {
		const root = createRoot();
		write(root, 'node_modules/@acme/ui/package.json', JSON.stringify({ name: '@acme/ui', version: '1.0.0' }));
		write(
			root,
			'node_modules/@acme/ui/button.kita.tsx',
			'export default function Button() { return "plain-button"; }\n',
		);
		write(root, 'node_modules/@acme/ui/index.ts', "export { default as Button } from './button.kita.tsx';\n");
		write(
			root,
			'app.ts',
			"import { Button } from '@acme/ui/index.ts';\nimport ButtonFile from '@acme/ui/button.kita.tsx';\nexport default [Button, ButtonFile];\n",
		);
		const views: string[] = [];

		const files = await buildGraph(
			root,
			{ app: path.join(root, 'app.ts') },
			graphOptions(root, { onEntryGraphView: (file) => views.push(file) }),
		);

		expect([...files.values()].some((source) => source.includes('createViewReference'))).toBe(false);
		expect([...files.values()].some((source) => source.includes('plain-button'))).toBe(true);
		expect(views).toEqual([]);
	});

	it('imports a default-exported plain component of the app as itself, by a barrel or by its file', async () => {
		const root = createRoot();
		write(root, 'components/button.kita.tsx', 'export default function Button() { return "plain-button"; }\n');
		write(root, 'components/index.ts', "export { default as Button } from './button.kita.tsx';\n");
		write(
			root,
			'app.ts',
			"import { Button } from './components/index.ts';\nimport ButtonFile from './components/button.kita.tsx';\nexport default [Button, ButtonFile];\n",
		);
		const views: string[] = [];

		const files = await buildGraph(
			root,
			{ app: path.join(root, 'app.ts') },
			graphOptions(root, { onEntryGraphView: (file) => views.push(file) }),
		);

		expect([...files.values()].some((source) => source.includes('createViewReference'))).toBe(false);
		expect([...files.values()].some((source) => source.includes('plain-button'))).toBe(true);
		expect(views).toEqual([]);
	});

	it('keeps an unchanged module on the same file when another module starts using more of its exports', async () => {
		const root = createRoot();
		write(root, 'shared.ts', 'export const alpha = { a: 1 };\nexport function beta() { return alpha; }\n');
		write(root, 'other.ts', "import { alpha } from './shared.ts';\nexport default alpha;\n");
		write(root, 'app.ts', "import { alpha } from './shared.ts';\nexport default alpha;\n");
		const input = { app: path.join(root, 'app.ts'), other: path.join(root, 'other.ts') };

		const before = await buildGraph(root, input, graphOptions(root));
		write(root, 'app.ts', "import { alpha, beta } from './shared.ts';\nexport default [alpha, beta];\n");
		const after = await buildGraph(root, input, graphOptions(root));

		expect(fileFor(after, 'shared')).toBe(fileFor(before, 'shared'));
		expect(fileFor(after, 'other')).toBe(fileFor(before, 'other'));
		expect(fileFor(after, 'app')).not.toBe(fileFor(before, 'app'));
	});

	it('binds every createApp and loadEcoPagesConfig the graph imports to the graph itself, under every published spelling', async () => {
		const root = createRoot();
		write(
			root,
			'node_modules/@ecopages/core/package.json',
			JSON.stringify({
				name: '@ecopages/core',
				type: 'module',
				exports: {
					'./create-app': './create-app.js',
					'./create-app.ts': './create-app.js',
					'./serve': './serve.js',
					'./config': './config.js',
				},
			}),
		);
		write(
			root,
			'node_modules/@ecopages/core/create-app.js',
			"export const createApp = () => { throw new Error('the source-mode entry'); };\n",
		);
		write(
			root,
			'node_modules/@ecopages/core/serve.js',
			"export const createAppFromServerGraph = (graph, options) => ({ graph, options });\nexport const loadServeConfigFromServerGraph = (graph, options) => ({ graph, options });\nexport const EcopagesApp = 'EcopagesApp';\n",
		);
		write(
			root,
			'node_modules/@ecopages/core/config.js',
			"export const loadEcoPagesConfig = () => { throw new Error('the source-mode loader'); };\n",
		);
		write(
			root,
			'app.ts',
			[
				"import { createApp, EcopagesApp } from '@ecopages/core/create-app.ts';",
				"import { loadEcoPagesConfig } from '@ecopages/core/config';",
				'export default { app: await createApp({ port: 1 }), config: await loadEcoPagesConfig({ cwd: "." }), EcopagesApp };',
				'',
			].join('\n'),
		);

		const files = await buildGraph(
			root,
			{ app: path.join(root, 'app.ts') },
			graphOptions(root, { sourceConfig: '../config#staging/site.config.ts' }),
		);
		const app = await import(path.toFileUrl(path.join(root, 'out', fileFor(files, 'app'))).href);

		const graph = {
			url: path.toFileUrl(`${path.join(root, 'out')}/`).href,
			cwd: '../..',
			sourceConfig: '../config#staging/site.config.ts',
		};
		expect(app.default).toEqual({
			app: { graph, options: { port: 1 } },
			config: { graph, options: { cwd: '.' } },
			EcopagesApp: 'EcopagesApp',
		});
	});

	it('leaves a browser Worker the global constructor starts to the browser build', async () => {
		const root = createRoot();
		write(root, 'ui.worker.ts', "import { data } from './generated-browser-data.ts';\nexport default data;\n");
		write(
			root,
			'app.ts',
			"export const start = () => typeof window !== 'undefined' && new Worker(new URL('./ui.worker.ts', import.meta.url), { type: 'module' });\n",
		);

		const files = await buildGraph(root, { app: path.join(root, 'app.ts') }, graphOptions(root));

		expect(files.get(fileFor(files, 'app'))).toMatch(/new URL\(["']\.\/ui\.worker\.ts["'], import\.meta\.url\)/u);
		expect([...files.keys()].some((file) => file.startsWith('ui.worker'))).toBe(false);
	});

	it('builds a server Worker URL as an entry and passes Node a URL object', async () => {
		const root = createRoot();
		write(root, 'worker.ts', 'export const ready = true;\n');
		write(
			root,
			'app.ts',
			"import { Worker } from 'node:worker_threads';\nexport const start = () => new Worker(new URL('./worker.ts', import.meta.url), { execArgv: [] });\n",
		);

		const files = await buildGraph(root, { app: path.join(root, 'app.ts') }, graphOptions(root));

		expect(files.get(fileFor(files, 'app'))).toMatch(
			/new Worker\(new URL\(new URL\("worker-[^"]+\.mjs", import\.meta\.url\)/u,
		);
		expect([...files.keys()].some((file) => file.startsWith('worker-'))).toBe(true);
	});

	describe('files a module names from its own location', () => {
		type AppSetup = {
			/** Symbolic links, by their path, with their target. */
			links?: Record<string, string>;
			/** The files `serverFiles` declares. */
			serverFiles?: string[];
			entry?: string;
			/** Runs once the files and links are written, before the build. */
			prepare?: (root: string) => void | Promise<void>;
			plugins?: RolldownPlugin[];
		};

		async function buildApp(files: Record<string, string>, setup: AppSetup = {}) {
			const { links = {}, serverFiles = [], entry = 'app.ts', prepare, plugins } = setup;
			const root = createRoot();
			write(root, 'package.json', '{}');
			for (const [name, content] of Object.entries(files)) write(root, name, content);
			for (const [name, target] of Object.entries(links)) symlinkSync(target, path.join(root, name));
			await prepare?.(root);
			const warnings: string[] = [];
			const entryPath = path.join(root, entry);
			const output = await buildGraph(
				root,
				{ app: entryPath },
				graphOptions(root, {
					entryPath,
					entryGraph: new Set([entryPath]),
					serveConfigSource: 'export default {};\n',
					moduleFiles: {
						serverFiles: serverFiles.map((file) => path.join(root, file)),
						onProblem: (problem) => warnings.push(problem),
					},
				}),
				plugins,
			);
			const file = path.join(root, 'out', fileFor(output, 'app'));
			return {
				root,
				output,
				warnings,
				app: readFileSync(file, 'utf8'),
				/** The URLs the emitted app exports, as the built server sees them. */
				urls: async () => (await import(path.toFileUrl(file).href)) as Record<string, URL>,
				/** Where a relative URL of the emitted app leads. */
				beside: (url: string) => new URL(url, path.toFileUrl(file)).href,
			};
		}

		const exportUrls = (urls: Record<string, string>) =>
			Object.entries(urls)
				.map(([name, url]) => `export const ${name} = new URL('${url}', import.meta.url);`)
				.join('\n');

		it('copies the file of a literal URL beside the graph and points the URL at the copy', async () => {
			const { output, app, urls, warnings } = await buildApp({
				'assets/my font.txt': 'glyphs',
				'app.ts': exportUrls({ font: './assets/my%20font.txt' }),
			});

			expect([...output.values()]).toContain('glyphs');
			expect(readFileSync((await urls()).font!, 'utf8')).toBe('glyphs');
			expect(app).not.toContain('./assets/my%20font.txt');
			expect(warnings).toEqual([]);
		});

		it('copies the file a variant of a module names', async () => {
			const variants: RolldownPlugin = {
				name: 'variants',
				resolveId: (source, importer) =>
					importer && source.endsWith('?variant') ? path.resolve(path.dirname(importer), source) : null,
				load: (id) =>
					id.endsWith('?variant')
						? { code: readFileSync(id.replace('?variant', ''), 'utf8'), moduleType: 'ts' }
						: null,
			};
			const { urls, warnings } = await buildApp(
				{
					'note.txt': 'the note',
					'panel.ts': exportUrls({ note: './note.txt' }),
					'app.ts': `export * from './panel.ts?variant';`,
				},
				{ plugins: [variants] },
			);

			expect(readFileSync((await urls()).note!, 'utf8')).toBe('the note');
			expect(warnings).toEqual([]);
		});

		it.each([
			['./note.txt', ''],
			['note.txt', ''],
			['./note.txt?v=1', '?v=1'],
			['./note.txt#part', '#part'],
		])('copies the file of %s and keeps its query and hash', async (url, suffix) => {
			const { urls, beside, warnings } = await buildApp({
				'note.txt': 'the note',
				'app.ts': exportUrls({ note: url }),
			});

			const { note } = await urls();

			expect(readFileSync(note!, 'utf8')).toBe('the note');
			expect(note!.href).not.toBe(beside(url));
			expect(`${note!.search}${note!.hash}`).toBe(suffix);
			expect(warnings).toEqual([]);
		});

		it('copies the file a link leads to, under the name of the link', async () => {
			const { urls, warnings } = await buildApp(
				{ 'data/v1': '{"version":1}', 'app.ts': exportUrls({ data: './latest.json' }) },
				{ links: { 'latest.json': 'data/v1' } },
			);

			const { data } = await urls();

			expect(lstatSync(data!).isFile()).toBe(true);
			expect(readFileSync(data!, 'utf8')).toBe('{"version":1}');
			expect(data!.pathname).toMatch(/\/latest-[^/]+\.json$/u);
			expect(warnings).toEqual([]);
		});

		it('copies the file it checked when a link changes after the check', async () => {
			const { urls } = await buildApp(
				{ 'checked.txt': 'checked', 'later.txt': 'later', 'app.ts': exportUrls({ note: './note.txt' }) },
				{
					links: { 'note.txt': 'checked.txt' },
					prepare: (root) => {
						const link = path.join(root, 'note.txt');
						const lstat = fileSystem.lstat;
						vi.spyOn(fileSystem, 'lstat').mockImplementation((file) => {
							const stats = lstat(file);
							if (file === link) {
								rmSync(link);
								symlinkSync('later.txt', link);
							}
							return stats;
						});
					},
				},
			);

			expect(readFileSync((await urls()).note!, 'utf8')).toBe('checked');
		});

		it('leaves a missing file and a package as written', async () => {
			const written = { missing: './missing.txt', remote: 'https://example.com/x' };
			const { output, app, warnings } = await buildApp({ 'app.ts': exportUrls(written) });

			for (const url of Object.values(written)) expect(app).toContain(url);
			expect([...output.keys()].filter((file) => file.endsWith('.txt'))).toEqual([]);
			expect(warnings).toEqual([]);
		});

		it('points the URL of a file serverFiles declares at that copy, whatever folder it lies in', async () => {
			const { output, urls, beside, warnings } = await buildApp(
				{
					'near.txt': 'near',
					'certs/my ca.pem': 'CA',
					'src/query.ts': 'export const text = 1;',
					'app.ts': exportUrls({
						near: './near.txt',
						ca: './certs/my%20ca.pem',
						source: './src/query.ts?raw',
					}),
				},
				{ serverFiles: ['near.txt', 'certs/my ca.pem', 'src/query.ts'] },
			);

			const { near, ca, source } = await urls();

			expect(near!.href).toBe(beside('./near.txt'));
			expect(ca!.href).toBe(beside('./my%20ca.pem'));
			expect(source!.href).toBe(beside('./query.ts?raw'));
			expect([...output.values()].filter((content) => ['near', 'CA'].includes(content))).toEqual([]);
			expect(warnings).toEqual([]);
		});

		it.each([
			{ declared: ['target.txt'], named: './link.txt', copy: './target.txt' },
			{ declared: ['link.txt'], named: './target.txt', copy: './link.txt' },
			{ declared: ['link.txt'], named: './other.txt', copy: './link.txt' },
			{ declared: ['target.txt', 'link.txt'], named: './link.txt', copy: './link.txt' },
			{ declared: ['link.txt', 'target.txt'], named: './target.txt', copy: './target.txt' },
		])('finds the copy $copy of $named when serverFiles declares $declared', async ({ declared, named, copy }) => {
			const { urls, beside, warnings } = await buildApp(
				{ 'target.txt': 'text', 'app.ts': exportUrls({ note: named }) },
				{ links: { 'link.txt': 'target.txt', 'other.txt': 'target.txt' }, serverFiles: declared },
			);

			expect((await urls()).note!.href).toBe(beside(copy));
			expect(warnings).toEqual([]);
		});

		it('copies the file beside the module though serverFiles copies another of the same name', async () => {
			const { output, warnings } = await buildApp(
				{
					'src/data.json': 'declared',
					'src/lib/data.json': 'beside',
					'src/lib/app.ts': [
						"import { join } from 'node:path';",
						"export const url = new URL('./data.json', import.meta.url);",
						"export const joined = join(import.meta.dirname, 'data.json');",
					].join('\n'),
				},
				{ entry: 'src/lib/app.ts', serverFiles: ['src/data.json'] },
			);

			expect([...output.values()]).toContain('beside');
			expect(warnings.map((warning) => warning.split(': ')[0])).toEqual(['src/lib/app.ts:3']);
		});

		it('refuses a denied file, a link to one or from one, a file outside the workspace and a source file', async () => {
			const outside = createRoot();
			write(outside, 'other.txt', 'outside');
			const urls = {
				env: './.env',
				link: './settings.txt',
				key: './server.pem',
				outside: `../${path.basename(outside)}/other.txt`,
				source: './worker.ts',
			};

			const { output, warnings } = await buildApp(
				{
					'env/production': 'TOKEN=1',
					'server.pem': 'KEY',
					'worker.ts': 'export const source = 1;',
					'app.ts': exportUrls(urls),
				},
				{ links: { '.env': 'env/production', 'settings.txt': '.env' } },
			);

			const contents = ['TOKEN=1', 'KEY', 'outside', 'export const source = 1;'];
			expect([...output.values()].filter((content) => contents.includes(content))).toEqual([]);
			expect(warnings.map((warning) => warning.split(': ')[0])).toEqual(
				Object.keys(urls).map((_, index) => `app.ts:${index + 1}`),
			);
			for (const warning of warnings) expect(warning).toContain('serverFiles');
			expect(warnings[2]).toContain('key or certificate');
			expect(warnings[3]).toContain('outside the workspace');
			expect(warnings[4]).toContain('Import the module instead');
			expect(warnings[4]).toContain('new Worker(new URL(');
		});

		/** Windows has neither these files nor a mode that keeps the owner from reading, and root reads every file. */
		describe.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('a file it cannot copy', () => {
			it('leaves the URL of a socket as written and says so', async () => {
				const server = createServer();
				onTestFinished(() => void server.close());

				const { app, warnings } = await buildApp(
					{ 'app.ts': exportUrls({ socket: './app.sock' }) },
					{
						prepare: async (root) => {
							server.listen(path.join(root, 'app.sock'));
							await once(server, 'listening');
						},
					},
				);

				expect(app).toContain('./app.sock');
				expect(warnings).toEqual([expect.stringMatching(/^app\.ts:1: .*not a regular file/u)]);
			});

			it('leaves the URL of a pipe as written and says so', async () => {
				const { app, warnings } = await buildApp(
					{ 'app.ts': exportUrls({ pipe: './app.pipe' }) },
					{ prepare: (root) => void execFileSync('mkfifo', [path.join(root, 'app.pipe')]) },
				);

				expect(app).toContain('./app.pipe');
				expect(warnings).toEqual([expect.stringMatching(/^app\.ts:1: .*not a regular file/u)]);
			});

			it('warns about a file it may not read, and builds the rest', async () => {
				const { urls, warnings } = await buildApp(
					{
						'locked.txt': 'locked',
						'note.txt': 'note',
						'app.ts': exportUrls({ a: './locked.txt', b: './note.txt' }),
					},
					{ prepare: (root) => chmodSync(path.join(root, 'locked.txt'), 0o000) },
				);

				expect(warnings).toEqual([expect.stringMatching(/^app\.ts:1: .*could not copy \(EACCES\)/u)]);
				expect(readFileSync((await urls()).b!, 'utf8')).toBe('note');
			});
		});

		it('names the module and line of a path the built server will not find', async () => {
			const { warnings } = await buildApp({
				'content/a.md': 'a',
				'app.ts': [
					"import { readFileSync, readdirSync } from 'node:fs';",
					"import { dirname, join } from 'node:path';",
					"import { fileURLToPath } from 'node:url';",
					'const here = dirname(fileURLToPath(import.meta.url));',
					"export const byDirname = () => readFileSync(join(import.meta.dirname, 'content/a.md'));",
					"export const byName = () => readdirSync(join(here, 'content'));",
					'export const computed = (name: string) => new URL(`./content/${name}.md`, import.meta.url);',
					'export const unknown = (name: string) => readFileSync(join(here, name));',
					'export const template = `${import.meta.dirname}/content/a.md`;',
					"export const added = import.meta.dirname + '/content/' + 'a.md';",
					"export const byFilename = join(dirname(import.meta.filename), 'content/a.md');",
					"export const bare = (name: string) => new URL('content/' + name, import.meta.url);",
				].join('\n'),
			});

			expect(warnings.map((warning) => warning.split(': ')[0])).toEqual(
				[5, 6, 7, 8, 9, 10, 11, 12].map((line) => `app.ts:${line}`),
			);
			expect(warnings[0]).toContain("join(import.meta.dirname, 'content/a.md')");
			expect(warnings[0]).toContain('serverFiles');
		});

		it('warns once about one expression, and about an escape no path can hold', async () => {
			const { warnings } = await buildApp({
				'content/a.md': 'a',
				'app.ts': [
					"export const joined = `${import.meta.dirname}/content/` + 'a.md';",
					"export const added = import.meta.dirname + '/content/' + `a.md`;",
					"export const escaped = new URL('./100%.txt', import.meta.url);",
				].join('\n'),
			});

			expect(warnings.map((warning) => warning.split(': ')[0])).toEqual(['app.ts:1', 'app.ts:2', 'app.ts:3']);
			expect(warnings[2]).toContain('%25');
		});

		it('reads script modules only, not text that mentions the form', async () => {
			const text = "Write `new URL('./a.txt', import.meta.url)` in {braces.\n";
			const { output, warnings } = await buildApp({
				'a.txt': 'copied',
				'guide.md': text,
				'app.ts': "import guide from './guide.md' with { type: 'text' };\nexport default guide;\n",
			});

			expect([...output.values()]).not.toContain('copied');
			expect(warnings).toEqual([]);
		});

		it('stays silent about ordinary uses of the module location', async () => {
			const { warnings } = await buildApp({
				'items/one.txt': 'one',
				'app.ts': [
					"import { join, resolve } from 'node:path';",
					"import { copyText, openDatabase, statusOf } from './helpers.ts';",
					'export const isMain = process.argv[1] === import.meta.filename;',
					"export const root = resolve(import.meta.dirname, '../..');",
					"export const cache = join(import.meta.dirname, '.cache/data.json');",
					'export const name = (key: string) => join(import.meta.dirname, key);',
					"export const base = new URL('.', import.meta.url);",
					'export const link = (id: string) => new URL(`/items/${id}`, import.meta.url);',
					'export const label = `${import.meta.dirname}: ready`;',
					'export const calls = (name: string) => [openDatabase(join(import.meta.dirname, name)), statusOf(join(import.meta.dirname, name)), copyText(join(import.meta.dirname, name))];',
				].join('\n'),
				'helpers.ts':
					'export const openDatabase = String;\nexport const statusOf = String;\nexport const copyText = String;\n',
			});

			expect(warnings).toEqual([]);
		});
	});
});
