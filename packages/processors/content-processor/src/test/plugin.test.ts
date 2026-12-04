import { randomUUID } from 'node:crypto';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { finalizeEcoPagesConfig } from '@ecopages/core/config';
import { requireAppRuntime, type IClientBridge } from '@ecopages/core/integration';
import { BuildQueue, GENERATED_BASE_PATHS } from '@ecopages/core/build';
import type { BuildAdapter } from '@ecopages/core/build';
import type { EcoBuildPluginBuilder, ProcessorWatchChanges, ProcessorWatchConfig } from '@ecopages/core/processor';
import { fileSystem } from '@ecopages/file-system';
import { contentProcessorPlugin, ContentProcessorPlugin } from '../plugin.ts';
import { testContentSchema } from './test-schema.ts';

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
	collections: Record<string, { contentDir: string; entryType?: string }>,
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
	test('setup generates virtual modules and types, and finalization generates none', async () => {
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
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});

		const workDir = appConfig.absolutePaths.workDir;
		const cacheFile = path.join(workDir, GENERATED_BASE_PATHS.cache, plugin.name, 'docs.ts');
		const typesFile = path.join(rootDir, GENERATED_BASE_PATHS.types, plugin.name, 'virtual-module.d.ts');

		expect(fileSystem.exists(cacheFile)).toBe(false);
		expect(fileSystem.exists(typesFile)).toBe(false);

		await setupContentProcessor(plugin, appConfig);

		expect(fileSystem.exists(cacheFile)).toBe(true);
		expect(fileSystem.readFileSync(cacheFile)).toContain('export const entries = [');
		expect(fileSystem.readFileSync(cacheFile)).not.toContain('getComponent');
		const serverCacheFile = path.join(workDir, GENERATED_BASE_PATHS.cache, plugin.name, 'docs.server.ts');
		expect(fileSystem.exists(serverCacheFile)).toBe(true);
		expect(fileSystem.readFileSync(serverCacheFile)).toContain('export async function getComponent');
		expect(fileSystem.readFileSync(serverCacheFile)).toContain('export async function getEntryDependencies');
		const typesDir = path.join(rootDir, GENERATED_BASE_PATHS.types, plugin.name);
		expect(fileSystem.exists(typesFile)).toBe(true);
		expect(fileSystem.readFileSync(typesFile)).toContain('declare module "ecopages:content/docs"');
		expect(fileSystem.readFileSync(typesFile)).toContain('declare module "ecopages:content/docs/server"');
		expect(JSON.parse(fileSystem.readFileSync(path.join(typesDir, 'package.json')))).toMatchObject({
			name: '@types/ecopages-content-processor',
			types: './index.d.ts',
		});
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
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});

		await expect(setupContentProcessor(plugin, appConfig)).rejects.toThrow();
	});

	test('restoreProductionRuntime maps collections to emitted modules without writing cache', async () => {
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

		await plugin.restoreProductionRuntime();

		expect(plugin.collectionModules.docs).toBe(path.join(outdir, entriesOutput));
		expect(plugin.collectionServerModules.docs).toBe(path.join(outdir, serverOutput));
		expect(plugin.collectionServerCompiledModules.docs).toBe(path.join(outdir, serverOutput));
		expect(fileSystem.exists(path.join(workDir, GENERATED_BASE_PATHS.cache, plugin.name, 'docs.ts'))).toBe(false);
	});

	test('restoreProductionRuntime names a collection missing from the production map', async () => {
		const rootDir = createTempRoot('ecopages-content-processor-restore-missing-');
		tempRoots.push(rootDir);

		const plugin = createContentProcessorPlugin({
			docs: { contentDir: 'content/docs' },
		});
		const appConfig = await finalizeEcoPagesConfig({
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});
		plugin.setContext(appConfig);
		requireAppRuntime(appConfig).productionServerModules = {
			outdir: path.join(rootDir, 'dist', 'server'),
			modules: {},
		};

		await expect(plugin.restoreProductionRuntime()).rejects.toThrow(
			/No compiled server module for .+\. Run `ecopages build`/,
		);
	});

	test('co-located helper edits invalidate the compiled collection without rewriting entry modules', async () => {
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
		const typesFile = path.join(rootDir, GENERATED_BASE_PATHS.types, plugin.name, 'virtual-module.d.ts');
		const entriesBefore = fileSystem.readFileSync(cacheFile);
		const serverBefore = fileSystem.readFileSync(serverCacheFile);
		const typesBefore = fileSystem.readFileSync(typesFile);
		plugin.collectionServerCompiledModules.docs = '/tmp/stale-docs-server-collection.mjs';

		fileSystem.write(helperPath, 'export const surveyId = "updated";\n');

		const watchConfig = plugin.getWatchConfig();
		await applyWatchChanges(watchConfig, { changed: [helperPath] });

		expect(fileSystem.readFileSync(cacheFile)).toBe(entriesBefore);
		expect(fileSystem.readFileSync(serverCacheFile)).toBe(serverBefore);
		expect(fileSystem.readFileSync(typesFile)).toBe(typesBefore);
		expect(plugin.collectionServerCompiledModules.docs).toBeUndefined();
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
		const typesFile = path.join(rootDir, GENERATED_BASE_PATHS.types, plugin.name, 'virtual-module.d.ts');
		const entriesBefore = fileSystem.readFileSync(cacheFile);
		const serverBefore = fileSystem.readFileSync(serverCacheFile);
		const typesBefore = fileSystem.readFileSync(typesFile);
		plugin.collectionServerCompiledModules.docs = '/tmp/stale-docs-server-collection.mjs';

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
		expect(fileSystem.readFileSync(typesFile)).toBe(typesBefore);
		expect(plugin.collectionServerCompiledModules.docs).toBeUndefined();
	});

	test('setup generates virtual modules without compiling the collection artifact', async () => {
		const rootDir = createTempRoot('ecopages-content-processor-lazy-artifact-');
		tempRoots.push(rootDir);
		const contentDir = path.join(rootDir, 'src', 'content', 'docs');
		fileSystem.ensureDir(contentDir);
		fileSystem.write(
			path.join(contentDir, 'intro.mdx'),
			'---\ntitle: Intro\ndescription: Test\norder: 1\n---\n# Intro\n',
		);

		const plugin = createContentProcessorPlugin({ docs: { contentDir: 'content/docs' } });
		const appConfig = await finalizeEcoPagesConfig({
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});

		await setupContentProcessor(plugin, appConfig);

		expect(plugin.collectionServerCompiledModules.docs).toBeUndefined();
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
				resolve: async () => undefined,
			} as EcoBuildPluginBuilder);

		const resolver = resolvers.find(({ filter }) => filter.test('ecopages:content/docs'));
		const resolved = await resolver?.callback({ path: 'ecopages:content/docs' });

		expect(resolved).toEqual({
			path: path.join(appConfig.absolutePaths.workDir, GENERATED_BASE_PATHS.cache, plugin.name, 'docs.ts'),
		});
	});

	test('rebuilds the compiled collection once server source changes, without an invalidation hook', async () => {
		const rootDir = createTempRoot('ecopages-content-server-generation-');
		tempRoots.push(rootDir);

		const contentDir = path.join(rootDir, 'src', 'content', 'docs');
		fileSystem.ensureDir(contentDir);
		fileSystem.write(
			path.join(contentDir, 'intro.mdx'),
			'---\ntitle: Intro\ndescription: Test\norder: 1\n---\n# Intro\n',
		);

		const plugin = createContentProcessorPlugin({ docs: { contentDir: 'content/docs' } });
		const appConfig = await finalizeEcoPagesConfig({
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});
		const compiledOutputs: string[] = [];
		const adapter: BuildAdapter = {
			async build(options) {
				const entry = Object.values(options.entrypoints)[0] as string;
				const output = path.join(rootDir, `compiled-${compiledOutputs.length}.mjs`);
				compiledOutputs.push(output);
				return {
					success: true,
					outputs: [{ path: output }],
					warnings: [],
					dependencyGraph: { entrypoints: {} },
					entryOutputs: { [entry]: output },
					outputGraph: {},
				};
			},
			resolve: (specifier) => specifier,
		};
		appConfig.appRuntime!.buildAdapter = adapter;
		appConfig.appRuntime!.buildQueue = new BuildQueue(adapter);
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
				resolve: async () => undefined,
			} as EcoBuildPluginBuilder);
		const resolveServerModule = () =>
			resolvers
				.find(({ filter }) => filter.test('ecopages:content/docs/server'))
				?.callback({ path: 'ecopages:content/docs/server' });

		expect(await resolveServerModule()).toEqual({ path: compiledOutputs[0], external: true });
		expect(await resolveServerModule()).toEqual({ path: compiledOutputs[0], external: true });
		expect(compiledOutputs).toHaveLength(1);

		appConfig.appRuntime!.moduleLoader.invalidateDevelopmentGraph();

		expect(await resolveServerModule()).toEqual({ path: compiledOutputs[1], external: true });
		expect(compiledOutputs).toHaveLength(2);
	});

	test('inlines the generated /server module in a dev process whose server modules come from a server graph', async () => {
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
		appConfig.appRuntime!.buildAdapter = adapter;
		appConfig.appRuntime!.buildQueue = new BuildQueue(adapter);
		appConfig.appRuntime!.serverGraph = {
			dir: path.join(rootDir, '.eco/server-graph/1'),
			sourceConfig: path.join(rootDir, 'eco.config.ts'),
		};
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
				resolve: async () => undefined,
			} as EcoBuildPluginBuilder);

		const resolved = await resolvers
			.find(({ filter }) => filter.test('ecopages:content/docs/server'))
			?.callback({ path: 'ecopages:content/docs/server' });

		expect(resolved).toEqual({ path: plugin.collectionServerModules.docs });
		expect(compiled).not.toHaveBeenCalled();
	});

	test('resolves /component per graph: compiled server module on the server, browser loader in the Page Browser Graph', async () => {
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
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});
		const compiledOutput = path.join(rootDir, 'compiled.mjs');
		const adapter: BuildAdapter = {
			async build(options) {
				const entry = Object.values(options.entrypoints)[0] as string;
				return {
					success: true,
					outputs: [{ path: compiledOutput }],
					warnings: [],
					dependencyGraph: { entrypoints: {} },
					entryOutputs: { [entry]: compiledOutput },
					outputGraph: {},
				};
			},
			resolve: (specifier) => specifier,
		};
		appConfig.appRuntime!.buildAdapter = adapter;
		appConfig.appRuntime!.buildQueue = new BuildQueue(adapter);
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
					resolve: async () => undefined,
				} as EcoBuildPluginBuilder);
			}
			return resolvers.find(({ filter }) => filter.test(specifier))?.callback({ path: specifier });
		};
		const cacheDir = path.join(appConfig.absolutePaths.workDir, GENERATED_BASE_PATHS.cache, plugin.name);

		expect(await resolveIn('server', 'ecopages:content/docs/component')).toEqual({
			path: compiledOutput,
			external: true,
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

	test('edits that change frontmatter and body invalidate the compiled collection', async () => {
		const rootDir = createTempRoot('ecopages-content-processor-both-');
		tempRoots.push(rootDir);

		const contentDir = path.join(rootDir, 'src', 'content', 'docs');
		const introPath = path.join(contentDir, 'intro.mdx');
		fileSystem.ensureDir(contentDir);
		fileSystem.write(introPath, '---\ntitle: Intro\ndescription: Welcome\norder: 1\n---\n# Intro\n');

		const plugin = createContentProcessorPlugin({ docs: { contentDir: 'content/docs' } });
		const appConfig = await finalizeEcoPagesConfig({
			rootDir,
			baseUrl: 'http://localhost:3000',
			processors: [plugin],
		});
		await setupContentProcessor(plugin, appConfig);
		plugin.collectionServerCompiledModules.docs = '/tmp/stale-docs-server-collection.mjs';

		fileSystem.write(introPath, '---\ntitle: Intro Updated\ndescription: Welcome\norder: 1\n---\n# New body\n');
		await applyWatchChanges(plugin.getWatchConfig(), { changed: [introPath] });

		expect(plugin.collectionServerCompiledModules.docs).toBeUndefined();
	});
});
