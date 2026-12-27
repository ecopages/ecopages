import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import { finalizeEcoPagesConfig } from '../../config/assembly/finalize-config.ts';
import type { IntegrationPlugin } from '../../plugins/integration-plugin.ts';
import { testIntegration } from '../../__fixtures__/test-integration.ts';
import { StringMarkupRenderer } from '../../route-renderer/orchestration/string-markup-renderer.ts';
import { DevTransformBundler } from './dev-transform-bundler.ts';
import { DevTransformVendorRegistry } from './dev-transform-vendor-registry.ts';
import { BrowserModuleGraph, collectBrowserGraphEntryFiles } from './dev-browser-module-graph.ts';
import { DevState } from './dev-state.ts';
import { getStylesheetKinds } from '../../plugins/stylesheet-kinds.ts';
import type { DevTransformBundleContributor } from './types.ts';
import { DevModuleAccess } from './dev-module-access.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';

function accessFor(appConfig: EcoPagesAppConfig): DevModuleAccess {
	return new DevModuleAccess({ srcDir: appConfig.absolutePaths.srcDir, workspaceRoot: appConfig.rootDir });
}

const tempRoots: string[] = [];

function createTempRoot(prefix: string): string {
	const root = path.fromNative(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`))));
	tempRoots.push(root);
	return root;
}

afterEach(() => {
	for (const root of tempRoots.splice(0)) {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

function writePackage(rootDir: string, name: string, files: Record<string, string> = {}): void {
	const packageDir = path.join(rootDir, 'node_modules', name);
	fs.mkdirSync(packageDir, { recursive: true });
	fs.writeFileSync(
		path.join(packageDir, 'package.json'),
		JSON.stringify({ name, version: '1.0.0', type: 'module', module: 'index.js' }),
	);
	fs.writeFileSync(path.join(packageDir, 'index.js'), `export const part = '${name}';\n`);
	for (const [file, source] of Object.entries(files)) fs.writeFileSync(path.join(packageDir, file), source);
}

function createAppRoot(prefix: string): string {
	const rootDir = createTempRoot(prefix);
	fs.writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ name: 'crawl-app', type: 'module' }));
	writePackage(rootDir, 'page-lib');
	return rootDir;
}

function write(rootDir: string, file: string, source: string): string {
	const filePath = path.join(rootDir, file);
	fs.mkdirSync(path.dirname(filePath), { recursive: true });
	fs.writeFileSync(filePath, source);
	return filePath;
}

/** A module graph over the compile the dev transform serves. */
function createGraph(
	appConfig: EcoPagesAppConfig,
	bundler: DevTransformBundler,
	isStylesheet: (modulePath: string) => boolean,
) {
	return new BrowserModuleGraph({
		projectRoot: appConfig.rootDir,
		state: new DevState(),
		access: accessFor(appConfig),
		compileModule: (file, variant, identity) => bundler.compileModule(file, variant, identity),
		compileStylesheet: async () => ({ code: '' }),
		isStylesheet,
	});
}

/** Crawls `entryFiles` with the compile the dev transform serves. */
async function crawl(
	rootDir: string,
	entryFiles: string[],
	options: { integrations?: IntegrationPlugin[]; contributors?: DevTransformBundleContributor[] } = {},
) {
	const appConfig = await finalizeEcoPagesConfig({ rootDir, integrations: options.integrations ?? [] });
	const bundler = new DevTransformBundler({
		appConfig,
		access: accessFor(appConfig),
		contributors: options.contributors,
		vendorRegistry: new DevTransformVendorRegistry({ appConfig }),
	});
	const stylesheets = getStylesheetKinds(appConfig);
	return createGraph(appConfig, bundler, (modulePath) => stylesheets.isStylesheet(modulePath)).crawl(
		entryFiles.map((file) => ({ path: file })),
	);
}

/** The crawled specifiers recorded from importers whose directory ends with `resolveDirTail`. */
function sourceLabels(result: Awaited<ReturnType<typeof crawl>>, resolveDirTail: string): string[] {
	return result.entrySources
		.filter((source) => source.resolveDir.replaceAll('\\', '/').endsWith(resolveDirTail))
		.map((source) => source.specifier)
		.sort();
}

class ExampleRenderer extends StringMarkupRenderer {
	name = 'kita-like';
}

describe('BrowserModuleGraph', () => {
	it('enumerates the bare imports of a script and the local modules it reaches', async () => {
		const rootDir = createAppRoot('dev-crawl-reachable');
		writePackage(rootDir, 'nested-lib');
		write(rootDir, 'tsconfig.json', '{"compilerOptions":{"baseUrl":".","paths":{"@/*":["./src/*"]}}}');
		const script = write(
			rootDir,
			'src/scripts/app.script.ts',
			"import { widget } from '@/lib/widget';\nimport { part } from 'page-lib';\nexport const run = () => widget(part);\n",
		);
		write(rootDir, 'src/lib/widget.ts', "import 'nested-lib';\nexport const widget = (part: string) => part;\n");

		const result = await crawl(rootDir, [script]);

		expect(sourceLabels(result, 'src/scripts')).toEqual(['page-lib']);
		expect(sourceLabels(result, 'src/lib')).toEqual(['nested-lib']);
		expect([...result.modules.keys()]).toEqual(
			expect.arrayContaining([script, path.join(rootDir, 'src/lib/widget.ts')]),
		);
		expect(result.unreadable).toEqual([]);
	});

	it('follows a project data file the server compiles, and skips type-only imports', async () => {
		const rootDir = createAppRoot('dev-crawl-server-only');
		writePackage(rootDir, 'types-only-lib');
		const script = write(
			rootDir,
			'src/app.script.ts',
			[
				"import data from './data.json';",
				"import type { Part } from 'types-only-lib';",
				"import { part } from 'page-lib';",
				'export const run = (input: Part) => [data, part, input];',
			].join('\n'),
		);
		write(rootDir, 'src/data.json', '{"count":1}');

		const result = await crawl(rootDir, [script]);

		expect(result.entrySources.map((source) => source.specifier)).toEqual(['page-lib']);
		expect([...result.modules.keys()]).toEqual([script, path.join(rootDir, 'src/data.json')]);
	});

	it('enumerates a bare import of a package data file, which the dev server vendors like any package file', async () => {
		const rootDir = createAppRoot('dev-crawl-package-files');
		writePackage(rootDir, 'kit', { 'data.json': '{"count":1}' });
		const script = write(
			rootDir,
			'src/app.script.ts',
			"import data from 'kit/data.json';\nexport const run = () => data;\n",
		);

		const result = await crawl(rootDir, [script]);

		expect(sourceLabels(result, 'src')).toEqual(['kit/data.json']);
	});

	it('stops at a server-only module, whose compile the browser build refuses', async () => {
		const rootDir = createAppRoot('dev-crawl-server-module');
		const script = write(
			rootDir,
			'src/app.script.ts',
			"import { secret } from './secret.server.ts';\nexport const run = () => secret;\n",
		);
		write(rootDir, 'src/secret.server.ts', "import { part } from 'page-lib';\nexport const secret = part;\n");

		const result = await crawl(rootDir, [script]);

		expect(result.entrySources).toEqual([]);
		expect([...result.modules.keys()]).not.toContain(path.join(rootDir, 'src/secret.server.ts'));
	});

	it('enumerates the JSX runtime the compile adds, from the tsconfig or a pragma', async () => {
		const rootDir = createAppRoot('dev-crawl-jsx-runtime');
		write(rootDir, 'tsconfig.json', '{"compilerOptions":{"jsx":"react-jsx","jsxImportSource":"page-lib"}}');
		const script = write(
			rootDir,
			'src/components/card.script.tsx',
			"import { badge } from './badge.tsx';\nexport const card = <div>{badge}</div>;\n",
		);
		write(
			rootDir,
			'src/components/badge.tsx',
			'/** @jsxImportSource other-lib */\nexport const badge = <span>badge</span>;\n',
		);

		const result = await crawl(rootDir, [script]);

		expect(sourceLabels(result, 'src/components')).toEqual(['other-lib/jsx-runtime', 'page-lib/jsx-runtime']);
	});

	it("enumerates the JSX runtime of the Integration that owns a module's extension", async () => {
		const rootDir = createAppRoot('dev-crawl-jsx-ownership');
		write(rootDir, 'tsconfig.json', '{"compilerOptions":{"jsx":"react-jsx","jsxImportSource":"react-lib"}}');
		const script = write(
			rootDir,
			'src/widget.script.ts',
			"import { badge } from './badge.kita.tsx';\nexport const widget = () => badge;\n",
		);
		write(rootDir, 'src/badge.kita.tsx', 'export const badge = <span />;\n');
		const kitaLike = () =>
			testIntegration({
				name: 'kita-like',
				extensions: ['.kita.tsx'],
				jsxImportSource: 'kita-lib',
				renderer: ExampleRenderer,
			});

		const result = await crawl(rootDir, [script], { integrations: [kitaLike()] });

		expect(sourceLabels(result, 'src')).toEqual(['kita-lib/jsx-runtime']);
	});

	it('enumerates the imports an Integration plugin adds, a dynamic import included', async () => {
		const rootDir = createAppRoot('dev-crawl-plugin-imports');
		const page = write(rootDir, 'src/pages/index.mdx', '# Title\n');
		const contributor: DevTransformBundleContributor = {
			ownsModule: (sourcePath) => sourcePath === page,
			getModulePlugins: async () => [
				{
					name: 'compiles-mdx-like',
					setup(build) {
						build.onLoad({ filter: /index\.mdx$/u }, () => ({
							contents: "export const load = () => import('lazy-lib');\nexport default () => 'Title';\n",
							loader: 'js',
						}));
					},
				},
			],
		};

		const result = await crawl(rootDir, [page], { contributors: [contributor] });

		expect(sourceLabels(result, 'src/pages')).toEqual(['lazy-lib']);
		expect(result.unreadable).toEqual([]);
	});

	it('follows a module Worker URL to the worker and enumerates its imports', async () => {
		const rootDir = createAppRoot('dev-crawl-worker');
		const script = write(
			rootDir,
			'src/resize.script.ts',
			"export const worker = new Worker(new URL('./resize.worker.ts', import.meta.url), { type: 'module' });\n",
		);
		const worker = write(
			rootDir,
			'src/resize.worker.ts',
			"import { part } from 'worker-lib';\npostMessage(part);\n",
		);

		const result = await crawl(rootDir, [script]);

		expect(result.entrySources.map((source) => source.specifier)).toEqual(['worker-lib']);
		expect([...result.modules.keys()]).toEqual(expect.arrayContaining([script, worker]));
	});

	it('stops at a workspace-linked package a bare import resolves to, which the vendor build bundles with its imports', async () => {
		const rootDir = createAppRoot('dev-crawl-workspace');
		const packageDir = path.join(rootDir, 'packages', 'shell');
		write(
			rootDir,
			'packages/shell/package.json',
			JSON.stringify({ name: '@scan/shell', version: '1.0.0', type: 'module', module: 'src/index.ts' }),
		);
		write(rootDir, 'packages/shell/src/index.ts', "import { part } from 'page-lib';\nexport const shell = part;\n");
		const script = write(
			rootDir,
			'src/app.script.ts',
			"import { shell } from '@scan/shell';\nexport default shell;\n",
		);
		fs.mkdirSync(path.join(rootDir, 'node_modules', '@scan'), { recursive: true });
		fs.symlinkSync(packageDir, path.join(rootDir, 'node_modules', '@scan', 'shell'), 'dir');

		const result = await crawl(rootDir, [script]);

		expect(result.entrySources.map((source) => source.specifier)).toEqual(['@scan/shell']);
		expect([...result.modules.keys()]).toEqual([script]);
	});

	it('reports a module that does not compile and records no imports for it', async () => {
		const rootDir = createAppRoot('dev-crawl-unreadable');
		const script = write(rootDir, 'src/broken.script.ts', "import { part } from 'page-lib';\nexport const = ;\n");

		const result = await crawl(rootDir, [script]);

		expect(result.unreadable.map(({ key }) => key)).toEqual([script]);
		expect(result.entrySources).toEqual([]);
	});

	it('reads a module that failed to compile again on the next crawl, so fixing an outside cause recovers', async () => {
		const rootDir = createAppRoot('dev-crawl-failed-reading');
		const flag = write(rootDir, 'flag.txt', 'bad');
		const script = write(rootDir, 'src/app.script.ts', 'export const app = 1;\n');
		const appConfig = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const contributor: DevTransformBundleContributor = {
			ownsModule: (sourcePath) => sourcePath === script,
			getModulePlugins: async () => [
				{
					name: 'reads-flag',
					setup(build) {
						build.onLoad({ filter: /app\.script\.ts$/u }, () => {
							if (fs.readFileSync(flag, 'utf8') === 'bad') throw new Error('flag is bad');
							return { contents: "export { part } from 'page-lib';\n", loader: 'ts' };
						});
					},
				},
			],
		};
		const bundler = new DevTransformBundler({
			appConfig,
			access: accessFor(appConfig),
			contributors: [contributor],
			vendorRegistry: new DevTransformVendorRegistry({ appConfig }),
		});
		const crawler = createGraph(appConfig, bundler, () => false);

		expect((await crawler.crawl([{ path: script }])).unreadable).toHaveLength(1);
		fs.writeFileSync(flag, 'good');
		const recovered = await crawler.crawl([{ path: script }]);

		expect(recovered.unreadable).toEqual([]);
		expect(recovered.entrySources.map((source) => source.specifier)).toEqual(['page-lib']);
	});

	it('keeps the inputs of a module that compiled before when a read of it fails, so its version does not go back', async () => {
		const rootDir = createAppRoot('dev-crawl-version-kept');
		const script = write(rootDir, 'src/app.script.ts', 'export const app = 1;\n');
		const data = write(rootDir, 'data.json', '{}');
		const state = new DevState();
		let failing = false;
		const graph = new BrowserModuleGraph({
			projectRoot: rootDir,
			state,
			access: new DevModuleAccess({ srcDir: path.join(rootDir, 'src'), workspaceRoot: rootDir }),
			compileModule: async () => {
				if (failing) throw new Error('data is bad');
				return { code: 'export const app = 1;\n', inputs: [script, data], plugins: [] };
			},
			compileStylesheet: async () => ({ code: '' }),
			isStylesheet: () => false,
		});
		await graph.crawl([{ path: script }]);
		state.fileChanged(data);
		failing = true;
		const afterChange = state.generation;

		expect((await graph.crawl([{ path: script }])).unreadable).toHaveLength(1);

		expect(graph.moduleVersion({ path: script })).toBe(afterChange);
	});

	it('follows every module the transform server compiles, such as a Markdown file an Integration owns', async () => {
		const rootDir = createAppRoot('dev-crawl-markdown');
		const script = write(
			rootDir,
			'src/app.script.ts',
			"import guide from './guide.md';\nexport const app = guide;\n",
		);
		const guide = write(rootDir, 'src/guide.md', '# Guide\n');
		const contributor: DevTransformBundleContributor = {
			ownsModule: (sourcePath) => sourcePath === guide,
			getModulePlugins: async () => [
				{
					name: 'compiles-markdown-like',
					setup(build) {
						build.onLoad({ filter: /guide\.md$/u }, () => ({
							contents: "import { part } from 'md-lib';\nexport default part;\n",
							loader: 'js',
						}));
					},
				},
			],
		};

		const result = await crawl(rootDir, [script], { contributors: [contributor] });

		expect([...result.modules.keys()]).toContain(guide);
		expect(sourceLabels(result, 'src')).toEqual(['md-lib']);
	});

	it('stops at a stylesheet, which the transform server compiles as CSS', async () => {
		const rootDir = createAppRoot('dev-crawl-stylesheet');
		const script = write(
			rootDir,
			'src/app.script.ts',
			"import styles from './card.css?inline';\nexport const app = styles;\n",
		);
		write(rootDir, 'src/card.css', '.card { color: red; }');

		const result = await crawl(rootDir, [script]);

		expect([...result.modules.keys()]).toEqual([script]);
	});
});

describe('BrowserModuleGraph under a file deleted while it is read', () => {
	it('records a module whose file vanished before it was hashed as missing, and compiles it once it is back', async () => {
		const rootDir = createAppRoot('dev-crawl-vanished');
		const script = write(rootDir, 'src/counter.script.ts', 'export const count = 1;\n');
		const state = new DevState();
		const graph = new BrowserModuleGraph({
			projectRoot: rootDir,
			state,
			access: new DevModuleAccess({ srcDir: path.join(rootDir, 'src'), workspaceRoot: rootDir }),
			compileModule: async (file) => ({
				code: 'export const count = 1;\n',
				inputs: [file.requestedPath],
				plugins: [],
			}),
			compileStylesheet: async () => ({ code: '' }),
			isStylesheet: () => false,
		});
		const hash = fileSystem.hash.bind(fileSystem);
		vi.spyOn(fileSystem, 'hash').mockImplementationOnce((file) => {
			fs.rmSync(file);
			return hash(file);
		});

		const vanished = await graph.get({ path: script });
		vi.mocked(fileSystem.hash).mockImplementation(hash);
		write(rootDir, 'src/counter.script.ts', 'export const count = 1;\n');
		state.fileChanged(script);
		const restored = await graph.get({ path: script });

		expect(vanished.compiled).toBeUndefined();
		expect(restored.compiled?.code).toContain('count = 1');
		vi.restoreAllMocks();
	});
});

describe('BrowserModuleGraph.evict', () => {
	function countingGraph(rootDir: string) {
		const compiles: string[] = [];
		const graph = new BrowserModuleGraph({
			projectRoot: rootDir,
			state: new DevState(),
			access: new DevModuleAccess({ srcDir: path.join(rootDir, 'src'), workspaceRoot: rootDir }),
			compileModule: async (file) => {
				compiles.push(file.requestedPath);
				return { code: 'export const count = 1;\n', inputs: [file.requestedPath], plugins: [] };
			},
			compileStylesheet: async () => ({ code: '' }),
			isStylesheet: () => false,
		});
		return { graph, compiles };
	}

	it('drops every compile of a module, in every variant, so the next reader compiles it again', async () => {
		const rootDir = createAppRoot('dev-graph-evict');
		const script = write(rootDir, 'src/counter.script.ts', 'export const count = 1;\n');
		const { graph, compiles } = countingGraph(rootDir);
		await graph.get({ path: script });
		await graph.get({ path: script, variant: 'boundary' });
		await graph.get({ path: script });
		expect(compiles).toHaveLength(2);

		graph.evict(script);
		await graph.get({ path: script });
		await graph.get({ path: script, variant: 'boundary' });

		expect(compiles).toHaveLength(4);
	});

	it('drops a compile keyed through a symlinked directory when given the real path', async () => {
		const rootDir = createAppRoot('dev-graph-evict-symlink');
		const script = write(rootDir, 'src/counter.script.ts', 'export const count = 1;\n');
		const linked = path.join(rootDir, 'linked-src');
		fs.symlinkSync(path.join(rootDir, 'src'), linked, 'dir');
		const throughLink = path.join(linked, 'counter.script.ts');
		const { graph, compiles } = countingGraph(rootDir);
		await graph.get({ path: throughLink });

		graph.evict(script);
		await graph.get({ path: throughLink });

		expect(compiles).toHaveLength(2);
	});
});

describe('collectBrowserGraphEntryFiles', () => {
	it('starts from every Browser Script and from no Page', () => {
		const rootDir = createAppRoot('dev-crawl-entries');
		const srcDir = path.join(rootDir, 'src');
		const script = write(rootDir, 'src/components/menu.script.ts', '');
		write(rootDir, 'src/pages/index.tsx', '');
		write(rootDir, 'src/components/counter.react.tsx', '');

		expect(collectBrowserGraphEntryFiles({ srcDir })).toEqual([script]);
	});
});
