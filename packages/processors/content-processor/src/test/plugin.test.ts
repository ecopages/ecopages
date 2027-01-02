import { randomUUID } from 'node:crypto';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { Logger } from '@ecopages/logger';
import { finalizeEcoPagesConfig } from '@ecopages/core/config';
import { requireAppRuntime, type IClientBridge } from '@ecopages/core/integration';
import { requireBuildRuntime } from '@ecopages/core/integration/build';
import { BuildQueue, GENERATED_BASE_PATHS } from '@ecopages/core/build';
import type { BuildAdapter } from '@ecopages/core/build';
import type { EcoBuildPluginBuilder, ProcessorWatchChanges, ProcessorWatchConfig } from '@ecopages/core/processor';
import { fileSystem } from '@ecopages/file-system';
import { contentProcessorPlugin, ContentProcessorPlugin } from '../plugin.ts';
import { z } from 'zod';
import { testContentSchema } from './test-schema.ts';
import { contentIntegration } from './content-integration.ts';

const tempRoots: string[] = [];
const watchBridge = {} as unknown as IClientBridge;

async function applyWatchChanges(
	watchConfig: ProcessorWatchConfig | undefined,
	changes: Partial<Omit<ProcessorWatchChanges, 'bridge'>>,
): Promise<void> {
	if (!watchConfig?.onChanges) {
		throw new Error('Expected content processor batched watch handler');
	}

	await watchConfig.onChanges({
		created: changes.created ?? [],
		changed: changes.changed ?? [],
		deleted: changes.deleted ?? [],
		bridge: watchBridge,
	});
}

function createTempRoot(prefix: string): string {
	const rootDir = path.join(os.tmpdir(), `${prefix}${randomUUID()}`);
	fileSystem.ensureDir(rootDir);
	return rootDir;
}

function createContentProcessorPlugin(
	collections: Record<string, { contentDir: string; entryType?: string; extensions?: string[] }>,
): ContentProcessorPlugin {
	return contentProcessorPlugin({
		options: {
			collections: Object.fromEntries(
				Object.entries(collections).map(([name, definition]) => [
					name,
					{ ...definition, schema: testContentSchema },
				]),
			),
		},
	});
}

async function setupContentProcessor(
	plugin: ContentProcessorPlugin,
	appConfig: Awaited<ReturnType<typeof finalizeEcoPagesConfig>>,
): Promise<void> {
	plugin.setContext(appConfig);
	await plugin.setup();
}

afterEach(() => {
	for (const root of tempRoots.splice(0)) {
		if (fileSystem.exists(root)) {
			fileSystem.remove(root);
		}
	}
});

describe('ContentProcessorPlugin', () => {
	test('setup generates virtual modules, and finalization generates none', async () => {
		const rootDir = createTempRoot('ecopages-content-processor-');
		tempRoots.push(rootDir);

		const contentDir = path.join(rootDir, 'src', 'content', 'docs');
		fileSystem.ensureDir(contentDir);
		fileSystem.write(
			path.join(contentDir, 'intro.mdx'),
			`---
title: Intro
description: Welcome
order: 1
---
# Intro
`,
		);

		const plugin = createContentProcessorPlugin({
			docs: { contentDir: 'content/docs' },
		});

		const appConfig = await finalizeEcoPagesConfig({
			integrations: [contentIntegration()],
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});

		const workDir = appConfig.absolutePaths.workDir;
		const cacheFile = path.join(workDir, GENERATED_BASE_PATHS.cache, plugin.name, 'docs.ts');

		expect(fileSystem.exists(cacheFile)).toBe(false);

		await setupContentProcessor(plugin, appConfig);

		expect(fileSystem.exists(cacheFile)).toBe(true);
		expect(fileSystem.readFileSync(cacheFile)).toContain('export const entries = [');
		expect(fileSystem.readFileSync(cacheFile)).not.toContain('getComponent');
		const serverCacheFile = path.join(workDir, GENERATED_BASE_PATHS.cache, plugin.name, 'docs.server.ts');
		expect(fileSystem.exists(serverCacheFile)).toBe(true);
		expect(fileSystem.readFileSync(serverCacheFile)).toContain('export async function getComponent');
		expect(fileSystem.readFileSync(serverCacheFile)).toContain('export async function getEntryDependencies');
		expect(plugin.collectionModules.docs).toBe(cacheFile);
		expect(plugin.collectionServerModules.docs).toBe(serverCacheFile);
		expect(plugin.listProductionServerModuleEntries().sort()).toEqual([cacheFile, serverCacheFile].sort());
	});

	test('setup rejects a collection whose frontmatter fails the schema', async () => {
		const rootDir = createTempRoot('ecopages-content-processor-invalid-');
		tempRoots.push(rootDir);

		const contentDir = path.join(rootDir, 'src', 'content', 'docs');
		fileSystem.ensureDir(contentDir);
		fileSystem.write(path.join(contentDir, 'intro.mdx'), '---\ndescription: Missing title\n---\n# Intro\n');

		const plugin = createContentProcessorPlugin({
			docs: { contentDir: 'content/docs' },
		});
		const appConfig = await finalizeEcoPagesConfig({
			integrations: [contentIntegration()],
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});

		await expect(setupContentProcessor(plugin, appConfig)).rejects.toThrow();
	});

	test('a build names the content file whose image does not exist', async () => {
		const rootDir = fileSystem.realpath(createTempRoot('ecopages-content-processor-image-'));
		tempRoots.push(rootDir);
		const contentFile = path.join(rootDir, 'src/content/posts/first.mdx');
		const entry = path.join(rootDir, 'src/list.ts');
		fileSystem.ensureDir(path.dirname(contentFile));
		fileSystem.write(contentFile, '---\ntitle: First\ncover: ./gone.jpg\n---\n# First\n');
		fileSystem.write(entry, "import { entries } from 'ecopages:content/posts';\nconsole.log(entries);\n");
		const plugin = contentProcessorPlugin({
			options: {
				collections: {
					posts: {
						contentDir: 'content/posts',
						schema: z.object({ title: z.string(), cover: z.string() }),
						images: ['cover'],
					},
				},
			},
		});
		const appConfig = await finalizeEcoPagesConfig({
			integrations: [contentIntegration()],
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});
		await setupContentProcessor(plugin, appConfig);

		const messagesOf = async () => {
			const result = await requireBuildRuntime(appConfig).buildAdapter.build({
				entrypoints: { list: entry },
				root: rootDir,
				outdir: path.join(rootDir, 'out'),
				environment: 'server',
				writeToDisk: false,
				plugins: plugin.plugins(),
				assets: { extensions: ['.jpg'], loads: () => true, load: async () => null },
			});
			return result.success ? [] : result.logs.map(({ message }) => message);
		};
		const missing = `${contentFile} names the image ${path.join(path.dirname(contentFile), 'gone.jpg')}, which does not exist.`;

		expect(await messagesOf()).toEqual([missing]);

		fileSystem.write(contentFile, '---\ntitle: First\ncover: ./plant.jpg\n---\n# First\n');
		await applyWatchChanges(plugin.getWatchConfig(), { changed: [contentFile] });
		fileSystem.write(entry, "import gone from './content/posts/gone.jpg';\nconsole.log(gone);\n");
		expect(await messagesOf()).not.toContain(missing);
	});

	test('checks the images of content files only when a collection lists image fields', () => {
		const checks = (images: string[]) =>
			contentProcessorPlugin({
				options: { collections: { posts: { contentDir: 'content/posts', schema: testContentSchema, images } } },
			})
				.plugins()
				.some(({ name }) => name === 'ecopages:content-images');

		expect([checks([]), checks(['cover'])]).toEqual([false, true]);
	});

	test('a build takes content files whose names hold a quote, a backslash or a line break', async () => {
		const names = process.platform === 'win32' ? ["it's-new"] : ["it's-new", 'back\\slash', 'line\nbreak'];
		const rootDir = createTempRoot('ecopages-content-processor-names-');
		tempRoots.push(rootDir);
		const contentDir = path.join(rootDir, 'src/content/docs');
		const entry = path.join(rootDir, 'src/load.ts');
		fileSystem.ensureDir(contentDir);
		names.forEach((name, index) =>
			fileSystem.write(path.join(contentDir, `${name}.js`), `export default () => 'entry-${index}';\n`),
		);
		fileSystem.write(
			entry,
			"import { getComponent } from 'ecopages:content/docs/server';\nconsole.log(getComponent);\n",
		);
		const plugin = contentProcessorPlugin({
			options: {
				collections: { docs: { contentDir: 'content/docs', schema: z.object({}) } },
			},
		});
		const appConfig = await finalizeEcoPagesConfig({
			integrations: [contentIntegration(['.js'])],
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});
		await setupContentProcessor(plugin, appConfig);
		const outdir = path.join(rootDir, 'out');

		const result = await requireBuildRuntime(appConfig).buildAdapter.build({
			entrypoints: { load: entry },
			root: rootDir,
			outdir,
			environment: 'server',
			plugins: plugin.plugins(),
		});

		expect(result.success ? [] : result.logs.map(({ message }) => message)).toEqual([]);
		const outputs = await fileSystem.glob(['**/*.*js'], { cwd: outdir });
		const code = outputs.map((file) => fileSystem.readFileSync(path.join(outdir, file))).join('\n');
		expect(names.filter((_, index) => !code.includes(`entry-${index}`))).toEqual([]);
	});

	test('restoreBuildOutputs maps collections to emitted modules without writing cache', async () => {
		const rootDir = createTempRoot('ecopages-content-processor-restore-');
		tempRoots.push(rootDir);

		const contentDir = path.join(rootDir, 'src', 'content', 'docs');
		fileSystem.ensureDir(contentDir);
		fileSystem.write(
			path.join(contentDir, 'intro.mdx'),
			`---
title: Intro
description: Welcome
order: 1
---
# Intro
`,
		);

		const plugin = createContentProcessorPlugin({
			docs: { contentDir: 'content/docs' },
		});
		const appConfig = await finalizeEcoPagesConfig({
			integrations: [contentIntegration()],
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});
		plugin.setContext(appConfig);

		const workDir = appConfig.absolutePaths.workDir;
		const entriesKey = path
			.relative(rootDir, path.join(workDir, GENERATED_BASE_PATHS.cache, plugin.name, 'docs.ts'))
			.split('/')
			.join('/');
		const serverKey = path
			.relative(rootDir, path.join(workDir, GENERATED_BASE_PATHS.cache, plugin.name, 'docs.server.ts'))
			.split('/')
			.join('/');
		const outdir = path.join(rootDir, 'dist', 'server');
		const entriesOutput = 'docs-entries.mjs';
		const serverOutput = 'docs-server.mjs';
		requireAppRuntime(appConfig).productionServerModules = {
			outdir,
			modules: {
				[entriesKey]: entriesOutput,
				[serverKey]: serverOutput,
			},
		};

		await plugin.restoreBuildOutputs();

		expect(plugin.collectionModules.docs).toBe(path.join(outdir, entriesOutput));
		expect(plugin.collectionServerModules.docs).toBe(path.join(outdir, serverOutput));
		expect(fileSystem.exists(path.join(workDir, GENERATED_BASE_PATHS.cache, plugin.name, 'docs.ts'))).toBe(false);
	});

	test('restoreBuildOutputs names a collection missing from the production map', async () => {
		const rootDir = createTempRoot('ecopages-content-processor-restore-missing-');
		tempRoots.push(rootDir);

		const plugin = createContentProcessorPlugin({
			docs: { contentDir: 'content/docs' },
		});
		const appConfig = await finalizeEcoPagesConfig({
			integrations: [contentIntegration()],
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});
		plugin.setContext(appConfig);
		requireAppRuntime(appConfig).productionServerModules = {
			outdir: path.join(rootDir, 'dist', 'server'),
			modules: {},
		};

		await expect(plugin.restoreBuildOutputs()).rejects.toThrow(
			/No compiled server module for .+\. Run `ecopages build`/,
		);
	});

	test('co-located helper edits do not rewrite generated collection modules', async () => {
		const rootDir = createTempRoot('ecopages-content-processor-colocated-');
		tempRoots.push(rootDir);

		const contentDir = path.join(rootDir, 'src', 'content', 'docs');
		const introPath = path.join(contentDir, 'intro.mdx');
		const helperPath = path.join(contentDir, 'survey-form.config.ts');
		fileSystem.ensureDir(contentDir);
		fileSystem.write(
			introPath,
			`---
title: Intro
description: Welcome
order: 1
---
# Intro
`,
		);
		fileSystem.write(helperPath, 'export const surveyId = "demo";\n');

		const plugin = createContentProcessorPlugin({
			docs: { contentDir: 'content/docs' },
		});

		const appConfig = await finalizeEcoPagesConfig({
			integrations: [contentIntegration()],
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});
		await setupContentProcessor(plugin, appConfig);

		const cacheFile = path.join(
			appConfig.absolutePaths.workDir,
			GENERATED_BASE_PATHS.cache,
			plugin.name,
			'docs.ts',
		);
		const serverCacheFile = path.join(
			appConfig.absolutePaths.workDir,
			GENERATED_BASE_PATHS.cache,
			plugin.name,
			'docs.server.ts',
		);
		const entriesBefore = fileSystem.readFileSync(cacheFile);
		const serverBefore = fileSystem.readFileSync(serverCacheFile);

		fileSystem.write(helperPath, 'export const surveyId = "updated";\n');

		const watchConfig = plugin.getWatchConfig();
		await applyWatchChanges(watchConfig, { changed: [helperPath] });

		expect(fileSystem.readFileSync(cacheFile)).toBe(entriesBefore);
		expect(fileSystem.readFileSync(serverCacheFile)).toBe(serverBefore);
	});

	test('body-only MDX edits do not rewrite generated collection modules', async () => {
		const rootDir = createTempRoot('ecopages-content-processor-body-');
		tempRoots.push(rootDir);

		const contentDir = path.join(rootDir, 'src', 'content', 'docs');
		const introPath = path.join(contentDir, 'intro.mdx');
		fileSystem.ensureDir(contentDir);
		fileSystem.write(
			introPath,
			`---
title: Intro
description: Welcome
order: 1
---
# Intro
`,
		);

		const plugin = createContentProcessorPlugin({
			docs: { contentDir: 'content/docs' },
		});

		const appConfig = await finalizeEcoPagesConfig({
			integrations: [contentIntegration()],
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});
		await setupContentProcessor(plugin, appConfig);

		const cacheFile = path.join(
			appConfig.absolutePaths.workDir,
			GENERATED_BASE_PATHS.cache,
			plugin.name,
			'docs.ts',
		);
		const serverCacheFile = path.join(
			appConfig.absolutePaths.workDir,
			GENERATED_BASE_PATHS.cache,
			plugin.name,
			'docs.server.ts',
		);
		const entriesBefore = fileSystem.readFileSync(cacheFile);
		const serverBefore = fileSystem.readFileSync(serverCacheFile);

		fileSystem.write(
			introPath,
			`---
title: Intro
description: Welcome
order: 1
---
# Intro updated body
`,
		);

		const watchConfig = plugin.getWatchConfig();
		await applyWatchChanges(watchConfig, { changed: [introPath] });

		expect(fileSystem.readFileSync(cacheFile)).toBe(entriesBefore);
		expect(fileSystem.readFileSync(serverCacheFile)).toBe(serverBefore);
	});

	test('frontmatter edits rewrite the entries module but not the server barrel', async () => {
		const rootDir = createTempRoot('ecopages-content-processor-frontmatter-');
		tempRoots.push(rootDir);

		const contentDir = path.join(rootDir, 'src', 'content', 'docs');
		const introPath = path.join(contentDir, 'intro.mdx');
		fileSystem.ensureDir(contentDir);
		fileSystem.write(
			introPath,
			`---
title: Intro
description: Welcome
order: 1
---
# Intro
`,
		);

		const plugin = createContentProcessorPlugin({
			docs: { contentDir: 'content/docs' },
		});

		const appConfig = await finalizeEcoPagesConfig({
			integrations: [contentIntegration()],
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});
		await setupContentProcessor(plugin, appConfig);

		const cacheFile = path.join(
			appConfig.absolutePaths.workDir,
			GENERATED_BASE_PATHS.cache,
			plugin.name,
			'docs.ts',
		);
		const serverCacheFile = path.join(
			appConfig.absolutePaths.workDir,
			GENERATED_BASE_PATHS.cache,
			plugin.name,
			'docs.server.ts',
		);
		const entriesBefore = fileSystem.readFileSync(cacheFile);
		const serverBefore = fileSystem.readFileSync(serverCacheFile);

		fileSystem.write(
			introPath,
			`---
title: Intro Updated
description: Welcome
order: 1
---
# Intro
`,
		);

		const watchConfig = plugin.getWatchConfig();
		await applyWatchChanges(watchConfig, { changed: [introPath] });

		expect(fileSystem.readFileSync(cacheFile)).not.toBe(entriesBefore);
		expect(fileSystem.readFileSync(cacheFile)).toContain('Intro Updated');
		expect(fileSystem.readFileSync(serverCacheFile)).toBe(serverBefore);
	});

	test('create, delete, and rename events regenerate collection modules', async () => {
		const rootDir = createTempRoot('ecopages-content-processor-mutations-');
		tempRoots.push(rootDir);

		const contentDir = path.join(rootDir, 'src', 'content', 'docs');
		const introPath = path.join(contentDir, 'intro.mdx');
		const guidePath = path.join(contentDir, 'guide.mdx');
		const renamedGuidePath = path.join(contentDir, 'getting-started', 'guide.mdx');
		fileSystem.ensureDir(contentDir);
		fileSystem.write(
			introPath,
			`---
title: Intro
description: Welcome
order: 1
---
# Intro
`,
		);

		const plugin = createContentProcessorPlugin({
			docs: { contentDir: 'content/docs' },
		});
		const appConfig = await finalizeEcoPagesConfig({
			integrations: [contentIntegration()],
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});
		await setupContentProcessor(plugin, appConfig);
		const cacheFile = path.join(
			appConfig.absolutePaths.workDir,
			GENERATED_BASE_PATHS.cache,
			plugin.name,
			'docs.ts',
		);
		const watchConfig = plugin.getWatchConfig();
		if (!watchConfig?.onChanges) {
			throw new Error('Expected content processor batched watch handler');
		}

		fileSystem.write(
			guidePath,
			`---
title: Guide
description: Welcome
order: 2
---
# Guide
`,
		);
		await applyWatchChanges(watchConfig, { created: [guidePath] });
		expect(fileSystem.readFileSync(cacheFile)).toContain('"slug":"guide"');

		fileSystem.ensureDir(path.dirname(renamedGuidePath));
		fileSystem.write(renamedGuidePath, fileSystem.readFileSync(guidePath));
		fileSystem.remove(guidePath);
		await applyWatchChanges(watchConfig, { created: [renamedGuidePath], deleted: [guidePath] });
		expect(fileSystem.readFileSync(cacheFile)).toContain('"slug":"getting-started/guide"');
		expect(fileSystem.readFileSync(cacheFile)).not.toContain('"slug":"guide"');

		fileSystem.remove(introPath);
		await applyWatchChanges(watchConfig, { deleted: [introPath] });
		expect(fileSystem.readFileSync(cacheFile)).not.toContain('"slug":"intro"');
	});

	test('a created file with the slug of another fails the change, and the collection recovers once it is removed', async () => {
		const rootDir = createTempRoot('ecopages-content-processor-duplicate-');
		tempRoots.push(rootDir);
		const contentDir = path.join(rootDir, 'src', 'content', 'docs');
		const introPath = path.join(contentDir, 'intro.mdx');
		const duplicatePath = path.join(contentDir, 'intro.react.mdx');
		const guidePath = path.join(contentDir, 'guide.mdx');
		const frontmatter = '---\ntitle: Title\ndescription: Test\norder: 1\n---\n';
		fileSystem.ensureDir(contentDir);
		fileSystem.write(introPath, frontmatter);
		const plugin = createContentProcessorPlugin({
			docs: { contentDir: 'content/docs' },
		});
		const appConfig = await finalizeEcoPagesConfig({
			integrations: [contentIntegration(['.mdx', '.react.mdx'])],
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});
		await setupContentProcessor(plugin, appConfig);
		const watchConfig = plugin.getWatchConfig();

		fileSystem.write(duplicatePath, frontmatter);
		await expect(applyWatchChanges(watchConfig, { created: [duplicatePath] })).rejects.toThrow(
			`${introPath} and ${duplicatePath}`,
		);
		await expect(applyWatchChanges(watchConfig, { changed: [introPath] })).rejects.toThrow(duplicatePath);

		fileSystem.remove(duplicatePath);
		fileSystem.write(guidePath, frontmatter);
		await applyWatchChanges(watchConfig, { created: [guidePath], deleted: [duplicatePath] });
		expect(fileSystem.readFileSync(plugin.collectionModules.docs!)).toContain('"slug":"guide"');
		await expect(plugin.readEntrySource('docs', 'intro')).resolves.toMatchObject({ filePath: introPath });
	});

	test('resolving a collection before setup waits for the generated modules', async () => {
		const rootDir = createTempRoot('ecopages-content-resolve-before-setup-');
		tempRoots.push(rootDir);

		const contentDir = path.join(rootDir, 'src', 'content', 'docs');
		fileSystem.ensureDir(contentDir);
		fileSystem.write(
			path.join(contentDir, 'intro.mdx'),
			'---\ntitle: Intro\ndescription: Test\norder: 1\n---\n# Intro\n',
		);

		const plugin = createContentProcessorPlugin({ docs: { contentDir: 'content/docs' } });
		const appConfig = await finalizeEcoPagesConfig({
			integrations: [contentIntegration()],
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});
		plugin.setContext(appConfig);
		const resolvers: Array<{ filter: RegExp; callback: (args: { path: string }) => unknown }> = [];
		await plugin
			.plugins()
			.find((candidate) => candidate.environments?.includes('server'))
			?.setup({
				onResolve(options, callback) {
					resolvers.push({
						filter: options.filter,
						callback: callback as (args: { path: string }) => unknown,
					});
				},
				onLoad() {},
				module() {},
				transform() {},
				onEnd() {},
				addWatchFile() {},
				async exposeImport() {},
				resolve: async () => undefined,
			} as EcoBuildPluginBuilder);

		const resolver = resolvers.find(({ filter }) => filter.test('ecopages:content/docs'));
		const resolved = await resolver?.callback({ path: 'ecopages:content/docs' });

		expect(resolved).toEqual({
			path: path.join(appConfig.absolutePaths.workDir, GENERATED_BASE_PATHS.cache, plugin.name, 'docs.ts'),
		});
	});

	test('resolves /server to the generated server module, which the server graph builds without a separate compile', async () => {
		const rootDir = createTempRoot('ecopages-content-dev-server-graph-');
		tempRoots.push(rootDir);
		const contentDir = path.join(rootDir, 'src', 'content', 'docs');
		fileSystem.ensureDir(contentDir);
		fileSystem.write(
			path.join(contentDir, 'intro.mdx'),
			'---\ntitle: Intro\ndescription: Test\norder: 1\n---\n# Intro\n',
		);
		const plugin = createContentProcessorPlugin({ docs: { contentDir: 'content/docs' } });
		const appConfig = await finalizeEcoPagesConfig({
			integrations: [contentIntegration()],
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});
		const compiled = vi.fn();
		const adapter: BuildAdapter = {
			async build() {
				compiled();
				return { success: false, logs: [] };
			},
			resolve: (specifier) => specifier,
		};
		appConfig.appRuntime!.build!.buildAdapter = adapter;
		appConfig.appRuntime!.build!.buildQueue = new BuildQueue(adapter);
		await setupContentProcessor(plugin, appConfig);
		const resolvers: Array<{ filter: RegExp; callback: (args: { path: string }) => unknown }> = [];
		await plugin
			.plugins()
			.find((candidate) => candidate.environments?.includes('server'))
			?.setup({
				onResolve(options, callback) {
					resolvers.push({
						filter: options.filter,
						callback: callback as (args: { path: string }) => unknown,
					});
				},
				onLoad() {},
				module() {},
				transform() {},
				onEnd() {},
				addWatchFile() {},
				async exposeImport() {},
				resolve: async () => undefined,
			} as EcoBuildPluginBuilder);

		const resolved = await resolvers
			.find(({ filter }) => filter.test('ecopages:content/docs/server'))
			?.callback({ path: 'ecopages:content/docs/server' });

		expect(resolved).toEqual({ path: plugin.collectionServerModules.docs });
		expect(compiled).not.toHaveBeenCalled();
	});

	test('resolves /component per graph: generated server module on the server, browser loader in the Page Browser Graph', async () => {
		const rootDir = createTempRoot('ecopages-content-component-graphs-');
		tempRoots.push(rootDir);

		const contentDir = path.join(rootDir, 'src', 'content', 'docs');
		fileSystem.ensureDir(contentDir);
		fileSystem.write(
			path.join(contentDir, 'intro.mdx'),
			'---\ntitle: Intro\ndescription: Test\norder: 1\n---\n# Intro\n',
		);

		const plugin = createContentProcessorPlugin({ docs: { contentDir: 'content/docs' } });
		const appConfig = await finalizeEcoPagesConfig({
			integrations: [contentIntegration()],
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});
		await setupContentProcessor(plugin, appConfig);

		const resolveIn = async (environment: 'server' | 'browser', specifier: string) => {
			const resolvers: Array<{ filter: RegExp; callback: (args: { path: string }) => unknown }> = [];
			for (const candidate of plugin.plugins().filter((entry) => entry.environments?.includes(environment))) {
				await candidate.setup({
					onResolve(options, callback) {
						resolvers.push({
							filter: options.filter,
							callback: callback as (args: { path: string }) => unknown,
						});
					},
					onLoad() {},
					module() {},
					transform() {},
					onEnd() {},
					addWatchFile() {},
					async exposeImport() {},
					resolve: async () => undefined,
				} as EcoBuildPluginBuilder);
			}
			return resolvers.find(({ filter }) => filter.test(specifier))?.callback({ path: specifier });
		};
		const cacheDir = path.join(appConfig.absolutePaths.workDir, GENERATED_BASE_PATHS.cache, plugin.name);

		expect(await resolveIn('server', 'ecopages:content/docs/component')).toEqual({
			path: path.join(cacheDir, 'docs.server.ts'),
		});
		expect(await resolveIn('browser', 'ecopages:content/docs/component')).toEqual({
			path: path.join(cacheDir, 'docs.browser.ts'),
		});
		await expect(resolveIn('browser', 'ecopages:content/docs/server')).rejects.toThrow(
			'Server-only content module',
		);
	});

	test('setup adds collection pathnames to the app devPrewarmPaths', async () => {
		const rootDir = createTempRoot('ecopages-content-prewarm-');
		tempRoots.push(rootDir);

		const contentDir = path.join(rootDir, 'src', 'content', 'docs');
		fileSystem.ensureDir(contentDir);
		fileSystem.write(
			path.join(contentDir, 'intro.mdx'),
			`---
title: Intro
description: Welcome
order: 1
---
# Intro
`,
		);

		const plugin = contentProcessorPlugin({
			options: {
				collections: {
					docs: {
						contentDir: 'content/docs',
						schema: testContentSchema,
						routePrefix: '/docs',
						devPrewarm: 'first',
					},
					unprefixed: {
						contentDir: 'content/docs',
						schema: testContentSchema,
						devPrewarm: 'all',
					},
				},
			},
		});
		const userPaths = ['/'];

		const appConfig = await finalizeEcoPagesConfig({
			integrations: [contentIntegration()],
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
			devPrewarmPaths: userPaths,
		});

		expect(appConfig.devPrewarmPaths).toEqual(['/']);

		await setupContentProcessor(plugin, appConfig);
		await setupContentProcessor(plugin, appConfig);

		expect(appConfig.devPrewarmPaths).toEqual(['/', '/docs/intro']);
		expect(userPaths).toEqual(['/']);
	});

	test('generates separate client and server collection modules', async () => {
		const rootDir = createTempRoot('ecopages-content-processor-split-');
		tempRoots.push(rootDir);

		const contentDir = path.join(rootDir, 'src', 'content', 'docs');
		fileSystem.ensureDir(contentDir);
		for (let index = 0; index < 5; index += 1) {
			fileSystem.write(
				path.join(contentDir, `entry-${index}.mdx`),
				`---
title: Entry ${index}
description: Test
order: ${index}
---
# Entry ${index}
`,
			);
		}

		const plugin = createContentProcessorPlugin({
			docs: { contentDir: 'content/docs' },
		});

		const appConfig = await finalizeEcoPagesConfig({
			integrations: [contentIntegration()],
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});
		await setupContentProcessor(plugin, appConfig);

		const workDir = appConfig.absolutePaths.workDir;
		const clientCacheFile = path.join(workDir, GENERATED_BASE_PATHS.cache, plugin.name, 'docs.ts');
		const serverCacheFile = path.join(workDir, GENERATED_BASE_PATHS.cache, plugin.name, 'docs.server.ts');

		expect(fileSystem.exists(clientCacheFile)).toBe(true);
		expect(fileSystem.exists(serverCacheFile)).toBe(true);
		expect(fileSystem.readFileSync(clientCacheFile)).not.toContain('export async function getComponent');
		expect(fileSystem.readFileSync(serverCacheFile)).toContain('export async function getComponent');
		expect(fileSystem.readFileSync(serverCacheFile).match(/import\(/g)?.length ?? 0).toBe(5);
	});

	test('saving a fixed entry recovers a collection whose create event failed validation', async () => {
		const rootDir = createTempRoot('ecopages-content-processor-recover-');
		tempRoots.push(rootDir);

		const contentDir = path.join(rootDir, 'src', 'content', 'docs');
		const introPath = path.join(contentDir, 'intro.mdx');
		const draftPath = path.join(contentDir, 'draft.mdx');
		fileSystem.ensureDir(contentDir);
		fileSystem.write(introPath, '---\ntitle: Intro\ndescription: Welcome\norder: 1\n---\n# Intro\n');

		const plugin = createContentProcessorPlugin({ docs: { contentDir: 'content/docs' } });
		const appConfig = await finalizeEcoPagesConfig({
			integrations: [contentIntegration()],
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});
		await setupContentProcessor(plugin, appConfig);

		const cacheFile = path.join(
			appConfig.absolutePaths.workDir,
			GENERATED_BASE_PATHS.cache,
			plugin.name,
			'docs.ts',
		);
		const watchConfig = plugin.getWatchConfig();

		fileSystem.write(draftPath, '---\ndescription: Missing title\n---\n# Draft\n');
		await expect(applyWatchChanges(watchConfig, { created: [draftPath] })).rejects.toThrow();

		fileSystem.write(draftPath, '---\ntitle: Draft\ndescription: Fixed\norder: 2\n---\n# Draft\n');
		await applyWatchChanges(watchConfig, { changed: [draftPath] });

		expect(fileSystem.readFileSync(cacheFile)).toContain('draft');
	});

	const frontmatter = '---\ntitle: Title\ndescription: Test\norder: 1\n---\n';

	async function setupDocs(
		definition: { extensions?: string[] },
		integrations: ReturnType<typeof contentIntegration>[],
	) {
		const rootDir = createTempRoot('ecopages-content-processor-endings-');
		tempRoots.push(rootDir);
		const contentDir = path.join(rootDir, 'src', 'content', 'docs');
		fileSystem.ensureDir(contentDir);
		fileSystem.write(path.join(contentDir, 'markdown.md'), frontmatter);
		fileSystem.write(path.join(contentDir, 'component.mdx'), frontmatter);
		const plugin = createContentProcessorPlugin({ docs: { contentDir: 'content/docs', ...definition } });
		const appConfig = await finalizeEcoPagesConfig({
			integrations,
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});
		await setupContentProcessor(plugin, appConfig);
		return { plugin, entries: () => fileSystem.readFileSync(plugin.collectionModules.docs!) };
	}

	/** Resolves one collection specifier as the server build does. */
	async function resolveSpecifier(plugin: ContentProcessorPlugin, specifier: string): Promise<unknown> {
		const resolvers: Array<{ filter: RegExp; callback: (args: { path: string }) => unknown }> = [];
		await plugin
			.plugins()
			.find((candidate) => candidate.environments?.includes('server'))
			?.setup({
				onResolve: (options: { filter: RegExp }, callback: (args: { path: string }) => unknown) =>
					resolvers.push({ filter: options.filter, callback }),
			} as unknown as EcoBuildPluginBuilder);
		return resolvers.find(({ filter }) => filter.test(specifier))?.callback({ path: specifier });
	}

	test('a collection reads every file ending the Integrations compile, and renders them', async () => {
		const { plugin, entries } = await setupDocs({}, [contentIntegration(['.mdx', '.md'])]);

		expect(entries()).toContain('"slug":"markdown"');
		expect(entries()).toContain('"slug":"component"');
		await expect(resolveSpecifier(plugin, 'ecopages:content/docs/server')).resolves.toBeDefined();
	});

	test('a collection that names its endings is read as data with no Integration, and cannot be rendered', async () => {
		const { plugin, entries } = await setupDocs({ extensions: ['.md'] }, []);

		expect(entries()).toContain('"slug":"markdown"');
		await expect(plugin.readEntrySource('docs', 'markdown')).resolves.toMatchObject({ source: frontmatter });
		await expect(resolveSpecifier(plugin, 'ecopages:content/docs')).resolves.toBeDefined();
		for (const specifier of ['ecopages:content/docs/server', 'ecopages:content/docs/component']) {
			await expect(resolveSpecifier(plugin, specifier)).rejects.toThrow(
				/no Integration compiles src\/content\/docs\/markdown\.md\..*`mdx\.extensions`.*collection's `extensions`/u,
			);
		}
		expect(fileSystem.readFileSync(plugin.collectionServerModules.docs!)).not.toContain('markdown.md');
	});

	test('warns about the Markdown files of its folder that a collection does not read', async () => {
		const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined as never);
		onTestFinished(() => warn.mockRestore());

		await setupDocs({}, [contentIntegration(['.mdx'])]);

		expect(warn).toHaveBeenCalledWith(
			expect.stringMatching(/"docs" does not read markdown\.md: its endings are \.mdx\..*`extensions`/u),
		);
	});

	test('fails a collection with no endings when no Integration compiles any', async () => {
		await expect(setupDocs({}, [])).rejects.toThrow(/no Integration compiles any.*`extensions` on the collection/u);
	});
});
