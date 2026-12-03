import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, it, vi } from 'vitest';
import {
	createRouteModuleBuildKey,
	resolvePageModuleOutputFileName,
	shouldCacheRouteModuleBuild,
} from './route-module-build-manifest.ts';
import { RouteModuleBuildCache } from './route-module-build-cache.store.ts';
import { getSharedRouteModuleBuildCache } from './route-module-build-cache-registry.ts';
import { finalizeEcoPagesConfig } from '../../config/assembly/finalize-config.ts';
import { createPluginCacheKey } from '../../build/cache/cache-keys.ts';
import type { BuildOptions } from '../../build/build-adapter.ts';
import { RouteModuleDependencyHasher } from './route-module-dependency-hasher.ts';

function createTestDependencyHasher(): RouteModuleDependencyHasher {
	return new RouteModuleDependencyHasher({
		exists: () => true,
		hashFile: (filePath) => `hash:${path.basename(filePath)}`,
	});
}

function createBuildOptions(options: {
	filePath: string;
	rootDir: string;
	outdir: string;
	splitting?: boolean;
	externalPackages?: boolean;
	jsx?: BuildOptions['jsx'];
	plugins?: BuildOptions['plugins'];
}): BuildOptions {
	return {
		environment: 'server',
		entrypoints: [options.filePath],
		root: options.rootDir,
		outdir: options.outdir,
		target: 'node',
		format: 'esm',
		splitting: options.splitting ?? true,
		externalPackages: options.externalPackages ?? true,
		jsx: options.jsx,
		plugins: options.plugins,
	};
}

function withBuildOptions<T extends { filePath: string; rootDir: string; outdir: string }>(options: T) {
	return { ...options, buildOptions: createBuildOptions(options) };
}

describe('RouteModuleBuildCache', () => {
	let tempDir: string;

	beforeEach(() => {
		tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'ecopages-route-module-build-cache-')));
		vi.stubEnv('NODE_ENV', undefined);
	});

	afterEach(() => {
		rmSync(tempDir, { recursive: true, force: true });
		vi.stubEnv('NODE_ENV', undefined);
	});

	function createCache(exists: (filePath: string) => boolean = (filePath) => filePath.endsWith('.mjs')) {
		return new RouteModuleBuildCache({
			exists,
			createDependencyHasher: () => createTestDependencyHasher(),
		});
	}

	it('resolves stable production output filenames from source hashes', () => {
		assert.equal(
			resolvePageModuleOutputFileName({
				filePath: '/app/pages/about.tsx',
				fileHash: 'abc123',
			}),
			'about-abc123.mjs',
		);
	});

	it('persists unchanged development and production route-module builds', () => {
		assert.equal(
			shouldCacheRouteModuleBuild({
				filePath: '/app/pages/about.tsx',
				rootDir: '/app',
				outdir: tempDir,
			}),
			false,
		);

		vi.stubEnv('NODE_ENV', 'development');
		assert.equal(
			shouldCacheRouteModuleBuild({
				filePath: '/app/pages/about.tsx',
				rootDir: '/app',
				outdir: tempDir,
			}),
			true,
		);

		vi.stubEnv('NODE_ENV', 'production');
		assert.equal(
			shouldCacheRouteModuleBuild({
				filePath: '/app/pages/about.tsx',
				rootDir: '/app',
				outdir: tempDir,
			}),
			true,
		);
	});

	it('persists scoped imports used only for probes or request metadata', () => {
		vi.stubEnv('NODE_ENV', 'production');
		assert.equal(
			shouldCacheRouteModuleBuild({
				filePath: '/app/pages/about.tsx',
				rootDir: '/app',
				outdir: tempDir,
			}),
			true,
		);
	});

	it('treats rootDir paths with and without trailing slashes as the same build key', () => {
		const withSlash = createRouteModuleBuildKey(
			createBuildOptions({
				filePath: '/app/pages/about.tsx',
				rootDir: '/app/',
				outdir: tempDir,
			}),
		);
		const withoutSlash = createRouteModuleBuildKey(
			createBuildOptions({
				filePath: '/app/pages/about.tsx',
				rootDir: '/app',
				outdir: tempDir,
			}),
		);

		assert.equal(withSlash, withoutSlash);
	});

	it('normalizes generation-only output names and keeps every other BuildOptions field in route identity', () => {
		const base = createBuildOptions({
			filePath: '/app/pages/about.tsx',
			rootDir: '/app',
			outdir: tempDir,
		});
		const generationZero = createRouteModuleBuildKey({ ...base, naming: 'about-hash123-0.[ext]' });
		const generationOne = createRouteModuleBuildKey({ ...base, naming: 'about-hash123-1.[ext]' });
		assert.equal(generationZero, generationOne);

		const fields = {
			environment: ['server', 'browser'],
			entrypoints: [['/app/pages/about.tsx'], { about: '/app/pages/about.tsx' }],
			outdir: [tempDir, path.join(tempDir, 'other')],
			conditions: [['browser'], ['node']],
			define: [{ A: '1' }, { A: '2' }],
			minify: [true, false],
			treeshaking: [true, false],
			target: ['node', 'browser'],
			format: ['esm', 'cjs'],
			sourcemap: ['none', 'linked'],
			splitting: [true, false],
			preserveModules: [true, false],
			preserveModulesRoot: ['/app', '/other'],
			root: ['/app', '/other'],
			externalPackages: [true, false],
			reportPackagesOutsideRoot: [true, false],
			runtimeOutdir: ['/runtime-a', '/runtime-b'],
			writeToDisk: [true, false],
			external: [['react'], ['react-dom']],
			jsx: [{ importSource: 'react' }, { importSource: 'preact' }],
			workerEntries: [true, false],
			importAttributes: [true, false],
			ssrScriptEntries: [true, false],
			deliveredStylesheets: [['/app/a.module.css'], ['/app/b.module.css']],
			deliveredStylesheetsByEntry: [
				{ '/app/a.ts': ['/app/a.module.css'] },
				{ '/app/a.ts': ['/app/b.module.css'] },
			],
			packageChunks: [{ minSize: 1 }, { minSize: 2 }],
			serverGraph: [
				{ entryPath: '/app/app.ts', appRoot: '/app', integrations: [] },
				{ entryPath: '/app/main.ts', appRoot: '/app', integrations: [] },
			],
			stylesheets: [
				{ extensions: ['.css'], compileModule: async () => '' },
				{ extensions: ['.css', '.scss'], compileModule: async () => '' },
			],
		} satisfies Record<Exclude<keyof BuildOptions, 'plugins' | 'naming'>, [unknown, unknown]>;

		for (const [field, [, right]] of Object.entries(fields)) {
			assert.notEqual(
				generationZero,
				createRouteModuleBuildKey({ ...base, naming: 'about-hash123-0.[ext]', [field]: right }),
				`expected different route identities for ${field}`,
			);
		}
	});

	it('returns a cache hit when rootDir trailing slashes differ between record and lookup', () => {
		vi.stubEnv('NODE_ENV', 'production');
		const outputPath = path.join(tempDir, 'about-abc123.mjs');
		const cache = createCache();
		const filePath = '/app/pages/about.tsx';

		cache.recordBuild(
			withBuildOptions({
				filePath,
				rootDir: '/app',
				outdir: tempDir,
				fileHash: 'abc123',
				outputPath,
				dependencyModulePaths: [filePath],
			}),
		);

		const lookup = cache.lookup(
			withBuildOptions({
				filePath,
				rootDir: '/app/',
				outdir: tempDir,
				fileHash: 'abc123',
			}),
		);

		assert.equal(lookup?.outputPath, outputPath);
	});

	it('returns a cache hit when the manifest, import graph, and output file all match', () => {
		vi.stubEnv('NODE_ENV', 'production');
		const outputPath = path.join(tempDir, 'about-abc123.mjs');
		const cache = createCache();
		const aboutPath = path.resolve('/app/pages/about.tsx');
		const sharedPath = path.resolve('/app/layouts/shared.tsx');
		const options = withBuildOptions({
			filePath: aboutPath,
			rootDir: '/app',
			outdir: tempDir,
			fileHash: 'abc123',
		});

		cache.recordBuild({
			...options,
			outputPath,
			dependencyModulePaths: [aboutPath, sharedPath],
		});

		const lookup = cache.lookup(options);
		assert.deepEqual(lookup?.entry.dependencyHashes, {
			[sharedPath]: 'hash:shared.tsx',
			[aboutPath]: 'abc123',
		});
		assert.equal(lookup?.outputPath, outputPath);
	});

	it('misses once a file the cached output imports is gone', () => {
		vi.stubEnv('NODE_ENV', 'production');
		const outputPath = path.join(tempDir, 'posts-abc123.mjs');
		const collectionPath = path.join(tempDir, '..', '.server-collections', 'posts-1.mjs');
		const present = new Set([
			outputPath,
			collectionPath,
			path.join(tempDir, 'chunk-a.js'),
			path.join(tempDir, 'lazy-b.js'),
		]);
		const cache = createCache((filePath) => present.has(filePath));
		const options = withBuildOptions({
			filePath: '/app/pages/posts.tsx',
			rootDir: '/app',
			outdir: tempDir,
			fileHash: 'abc123',
		});

		cache.recordBuild({
			...options,
			outputPath,
			dependencyModulePaths: ['/app/pages/posts.tsx'],
			outputImports: [collectionPath, path.join(tempDir, 'chunk-a.js'), path.join(tempDir, 'lazy-b.js')],
		});

		assert.deepEqual(
			cache.lookup(options)?.entry.outputImports.sort(),
			[path.join(tempDir, 'chunk-a.js'), path.join(tempDir, 'lazy-b.js'), collectionPath].sort(),
		);
		assert.equal(cache.lookup(options)?.outputPath, outputPath);

		present.delete(collectionPath);
		assert.equal(cache.lookup(options), undefined);
	});

	it('misses once a shared chunk reached through another output import is gone', () => {
		vi.stubEnv('NODE_ENV', 'production');
		const outputPath = path.join(tempDir, 'page-abc123.mjs');
		const srcChunk = path.join(tempDir, 'src-CLtpMCiA.js');
		const commonChunk = path.join(tempDir, 'common-C70_Ss5a.js');
		const present = new Set([outputPath, srcChunk, commonChunk]);
		const cache = createCache((filePath) => present.has(filePath));
		const options = withBuildOptions({
			filePath: '/app/pages/index.tsx',
			rootDir: '/app',
			outdir: tempDir,
			fileHash: 'abc123',
		});

		cache.recordBuild({
			...options,
			outputPath,
			dependencyModulePaths: ['/app/pages/index.tsx'],
			outputImports: [srcChunk, commonChunk],
		});

		assert.deepEqual(cache.lookup(options)?.entry.outputImports.sort(), [srcChunk, commonChunk].sort());
		assert.equal(cache.lookup(options)?.outputPath, outputPath);

		present.delete(commonChunk);
		assert.equal(cache.lookup(options), undefined);
	});

	it('misses when a tracked dependency hash changes', () => {
		vi.stubEnv('NODE_ENV', 'production');
		const outputPath = path.join(tempDir, 'about-abc123.mjs');
		const hashes = new Map<string, string>([
			['/app/pages/about.tsx', 'hash:about.tsx'],
			['/app/layouts/shared.tsx', 'hash:shared.tsx'],
		]);
		const hasher = new RouteModuleDependencyHasher({
			exists: () => true,
			hashFile: (filePath) => hashes.get(filePath) ?? 'missing',
		});
		const cache = new RouteModuleBuildCache({
			exists: () => true,
			createDependencyHasher: () => hasher,
		});
		const options = withBuildOptions({
			filePath: '/app/pages/about.tsx',
			rootDir: '/app',
			outdir: tempDir,
			fileHash: 'abc123',
		});

		cache.recordBuild({
			...options,
			outputPath,
			dependencyModulePaths: ['/app/pages/about.tsx', '/app/layouts/shared.tsx'],
		});

		hashes.set('/app/layouts/shared.tsx', 'hash:shared.tsx-v2');
		hasher.clearMemo();

		assert.equal(cache.lookup(options), undefined);
	});

	it('misses after the config module or a file it imports changes', () => {
		vi.stubEnv('NODE_ENV', 'production');
		let configHash = 'config-a';
		const cache = new RouteModuleBuildCache({
			exists: (filePath) => filePath.endsWith('.mjs'),
			createDependencyHasher: () => createTestDependencyHasher(),
			getConfigHash: () => configHash,
		});
		const options = withBuildOptions({
			filePath: '/app/pages/post.mdx',
			rootDir: '/app',
			outdir: tempDir,
			fileHash: 'abc123',
		});
		cache.recordBuild({
			...options,
			outputPath: path.join(tempDir, 'post-abc123.mjs'),
			dependencyModulePaths: ['/app/pages/post.mdx'],
		});
		assert.ok(cache.lookup(options));

		configHash = 'config-b';

		assert.equal(cache.lookup(options), undefined);
	});

	it('keys the shared app cache on the config module and the files it imports', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const configPath = path.join(tempDir, 'eco.config.ts');
		const optionsPath = path.join(tempDir, 'options.ts');
		writeFileSync(configPath, "import { options } from './options';\nexport default { options };\n");
		writeFileSync(optionsPath, 'export const options = { a: 1 };\n');
		const pagePath = path.join(tempDir, 'post.mdx');
		writeFileSync(pagePath, '# Post\n');
		const outputPath = path.join(tempDir, 'post-abc123.mjs');
		writeFileSync(outputPath, 'export default {};\n');
		const appConfig = await finalizeEcoPagesConfig({ rootDir: tempDir }, { configFilePath: configPath });
		const cache = getSharedRouteModuleBuildCache(tempDir, appConfig);
		const options = withBuildOptions({ filePath: pagePath, rootDir: tempDir, outdir: tempDir, fileHash: 'abc123' });
		cache.recordBuild({ ...options, outputPath, dependencyModulePaths: [pagePath] });
		assert.ok(cache.lookup(options));

		writeFileSync(optionsPath, 'export const options = { a: 2 };\n');
		assert.ok(cache.lookup(options), 'a running process keeps the options it loaded');
	});

	it('misses when the build key changes even if the source hash is unchanged', () => {
		vi.stubEnv('NODE_ENV', 'production');
		const outputPath = path.join(tempDir, 'about-abc123.mjs');
		const cache = createCache();
		const baseOptions = withBuildOptions({
			filePath: '/app/pages/about.tsx',
			rootDir: '/app',
			outdir: tempDir,
			fileHash: 'abc123',
		});

		cache.recordBuild({
			...baseOptions,
			outputPath,
			dependencyModulePaths: ['/app/pages/about.tsx'],
		});

		assert.equal(
			cache.lookup(
				withBuildOptions({
					...baseOptions,
					jsx: {
						importSource: 'react',
						runtime: 'automatic',
					},
				}),
			),
			undefined,
		);
	});

	it('does not key route builds on behavior-only diagnostics callbacks', () => {
		vi.stubEnv('NODE_ENV', 'production');
		const outputPath = path.join(tempDir, 'about-abc123.mjs');
		const cache = createCache();
		const options = withBuildOptions({
			filePath: '/app/pages/about.tsx',
			rootDir: '/app',
			outdir: tempDir,
			fileHash: 'abc123',
			transpileErrorMessage: (details: string) => `failed: ${details}`,
			noOutputMessage: (filePath: string) => `missing: ${filePath}`,
		});

		cache.recordBuild({
			...options,
			outputPath,
			dependencyModulePaths: ['/app/pages/about.tsx'],
		});

		assert.ok(
			cache.lookup({
				...options,
				transpileErrorMessage: () => 'different diagnostic',
				noOutputMessage: () => 'different missing output',
			}),
		);
	});

	it('changes the build key when a plugin cache key changes even if names stay the same', () => {
		const pluginA = {
			name: 'test-plugin',
			cacheKey: 'dir-a',
			setup() {},
		};
		const pluginB = {
			name: 'test-plugin',
			cacheKey: 'dir-b',
			setup() {},
		};

		const keyA = createRouteModuleBuildKey(
			createBuildOptions({
				filePath: '/app/pages/about.tsx',
				rootDir: '/app',
				outdir: tempDir,
				plugins: [pluginA],
			}),
		);
		const keyB = createRouteModuleBuildKey(
			createBuildOptions({
				filePath: '/app/pages/about.tsx',
				rootDir: '/app',
				outdir: tempDir,
				plugins: [pluginB],
			}),
		);

		assert.notEqual(keyA, keyB);
		assert.notEqual(createPluginCacheKey([pluginA]), createPluginCacheKey([pluginB]));
	});

	it('keeps entries in memory, so another cache instance starts empty', () => {
		vi.stubEnv('NODE_ENV', 'production');
		const cache = new RouteModuleBuildCache({
			createDependencyHasher: () => createTestDependencyHasher(),
		});
		const options = withBuildOptions({
			filePath: '/app/pages/about.tsx',
			rootDir: '/app',
			outdir: tempDir,
			fileHash: 'abc123',
		});
		const outputPath = path.join(tempDir, 'about-abc123.mjs');
		writeFileSync(outputPath, 'export default {};', 'utf8');

		cache.recordBuild({ ...options, outputPath, dependencyModulePaths: ['/app/pages/about.tsx'] });

		assert.equal(cache.lookup(options)?.outputPath, outputPath);
		assert.equal(
			new RouteModuleBuildCache({ createDependencyHasher: () => createTestDependencyHasher() }).lookup(options),
			undefined,
		);
	});

	it('forgets every entry after development invalidation', () => {
		vi.stubEnv('NODE_ENV', 'development');
		const cache = createCache();
		const options = withBuildOptions({
			filePath: '/app/pages/about.tsx',
			rootDir: '/app',
			outdir: tempDir,
			fileHash: 'abc123',
		});
		cache.recordBuild({
			...options,
			outputPath: path.join(tempDir, 'about-abc123.mjs'),
			dependencyModulePaths: ['/app/pages/about.tsx'],
		});
		assert.ok(cache.lookup(options));

		cache.clearDevelopmentEntries();

		assert.equal(cache.lookup(options), undefined);
	});
});
