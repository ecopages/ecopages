import { path } from '@ecopages/file-system/path';
import { describe, expect, test, beforeEach, afterEach, vi } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import { NodeModuleScriptProcessor } from './node-module-script.processor';
import { createAppRuntime } from '../../../../config/assembly/app-runtime';
import type { EcoPagesAppConfig } from '../../../../config/internal-types';
import type { NodeModuleScriptAsset } from '../../assets.types';
import type { IHmrManager } from '../../../../config/internal-types';
import { attachBuildRuntime } from '../../../../config/assembly/build-runtime.ts';

const originalExists = fileSystem.exists;
const originalReadFileAsBuffer = fileSystem.readFileAsBuffer;
const originalReadFileSync = fileSystem.readFileSync;
const originalRealpath = fileSystem.realpath;

/** Serves `package.json` files with these identities, by folder, so the processor keys a module by its package. */
function stubPackageManifests(identities: Record<string, { name: string; version?: string }>): void {
	fileSystem.readFileSync = ((file: string) => {
		const identity = identities[path.dirname(file)];
		if (path.basename(file) === 'package.json' && identity) return JSON.stringify(identity);
		throw new Error(`ENOENT: ${file}`);
	}) as typeof fileSystem.readFileSync;
}

/** The fixture's root, resolved, so on Windows it carries the drive every path the code resolves carries. */
const testDir = path.resolve('/test');

const createMockConfig = (): EcoPagesAppConfig => {
	const config = {
		rootDir: `${testDir}/project`,
		srcDir: 'src',
		distDir: '.eco/public',
		absolutePaths: {
			distDir: `${testDir}/project/.eco/public`,
			srcDir: `${testDir}/project/src`,
		},
		processors: new Map(),
		loaders: new Map(),
		integrations: [],
	} as unknown as EcoPagesAppConfig;
	createAppRuntime(config);
	attachBuildRuntime(config);
	return config;
};

describe('NodeModuleScriptProcessor', () => {
	let existsMock: any;
	let readFileAsBufferMock: any;

	beforeEach(() => {
		existsMock = vi.fn(() => true);
		readFileAsBufferMock = vi.fn(() => Buffer.from('// module content'));
		fileSystem.exists = existsMock;
		fileSystem.readFileAsBuffer = readFileAsBufferMock;
		fileSystem.realpath = ((file: string) => file) as typeof fileSystem.realpath;
		stubPackageManifests({});
	});

	afterEach(() => {
		fileSystem.exists = originalExists;
		fileSystem.readFileAsBuffer = originalReadFileAsBuffer;
		fileSystem.readFileSync = originalReadFileSync;
		fileSystem.realpath = originalRealpath;
		vi.restoreAllMocks();
	});

	describe('process - inline module', () => {
		test('should return inline content for inline modules', async () => {
			const processor = new NodeModuleScriptProcessor({ appConfig: createMockConfig() });

			const dep: NodeModuleScriptAsset = {
				kind: 'script',
				source: 'node-module',
				importPath: 'some-package/dist/index.js',
				inline: true,
			};

			const result = await processor.process(dep);

			expect(result.inline).toBe(true);
			expect(result.content).toBe('// module content');
			expect(result.kind).toBe('script');
		});

		test('should preserve attributes for inline modules', async () => {
			const processor = new NodeModuleScriptProcessor({ appConfig: createMockConfig() });

			const dep: NodeModuleScriptAsset = {
				kind: 'script',
				source: 'node-module',
				importPath: 'some-package/dist/index.js',
				inline: true,
				attributes: { type: 'module' },
			};

			const result = await processor.process(dep);

			expect(result.attributes).toEqual({ type: 'module' });
		});

		test('should preserve position for inline modules', async () => {
			const processor = new NodeModuleScriptProcessor({ appConfig: createMockConfig() });

			const dep: NodeModuleScriptAsset = {
				kind: 'script',
				source: 'node-module',
				importPath: 'some-package/dist/index.js',
				inline: true,
				position: 'head',
			};

			const result = await processor.process(dep);

			expect(result.position).toBe('head');
		});
	});

	describe('process - package script in development', () => {
		const dep: NodeModuleScriptAsset = {
			kind: 'script',
			source: 'node-module',
			importPath: '@scope/pkg/bootstrap',
			position: 'head',
			attributes: { type: 'module' },
			packageRole: 'keep-separate',
		};

		test('links the URL an import of the package gets, and bundles nothing', async () => {
			const resolveModuleUrl = vi.fn(async () => '/assets/vendors/scope-pkg-bootstrap.js');
			const processor = new NodeModuleScriptProcessor({
				appConfig: createMockConfig(),
				getHmrManager: () => ({ isEnabled: () => true, resolveModuleUrl }) as unknown as IHmrManager,
			});

			const result = await processor.process(dep);

			expect(resolveModuleUrl).toHaveBeenCalledWith('@scope/pkg/bootstrap', `${testDir}/project/package.json`);
			expect(result).toMatchObject({
				kind: 'script',
				srcUrl: '/assets/vendors/scope-pkg-bootstrap.js',
				position: 'head',
				attributes: { type: 'module' },
				packageRole: 'keep-separate',
			});
			expect(result.filepath).toBeUndefined();
			expect(result.inline).toBeFalsy();
		});

		test.each([
			['an absolute path', { ...dep, importPath: `${testDir}/project/node_modules/pkg/index.js` }],
			['an inline script', { ...dep, inline: true }],
			['a script that is not bundled', { ...dep, bundle: false }],
		])('does not resolve %s through the manager', async (_label, other) => {
			const resolveModuleUrl = vi.fn();
			const processor = new NodeModuleScriptProcessor({
				appConfig: createMockConfig(),
				getHmrManager: () => ({ isEnabled: () => true, resolveModuleUrl }) as unknown as IHmrManager,
			});
			existsMock = vi.fn(() => true);
			fileSystem.exists = existsMock;

			await processor.process(other as NodeModuleScriptAsset).catch(() => undefined);

			expect(resolveModuleUrl).not.toHaveBeenCalled();
		});
	});

	describe('resolveModulePath', () => {
		test('should throw error when module not found', async () => {
			existsMock = vi.fn(() => false);
			fileSystem.exists = existsMock;

			const processor = new NodeModuleScriptProcessor({ appConfig: createMockConfig() });

			const dep: NodeModuleScriptAsset = {
				kind: 'script',
				source: 'node-module',
				importPath: 'non-existent-package/index.js',
				inline: true,
			};

			await expect(processor.process(dep)).rejects.toThrow(/Could not resolve module/);
		});

		test('should find module in parent directories', async () => {
			const parentModulePath = `${testDir}/node_modules/parent-package/index.js`;
			existsMock = vi.fn((candidatePath: string) => candidatePath === parentModulePath);
			fileSystem.exists = existsMock;
			stubPackageManifests({
				[`${testDir}/node_modules/parent-package`]: { name: 'parent-package', version: '2.0.0' },
			});

			const processor = new NodeModuleScriptProcessor({ appConfig: createMockConfig() });

			const dep: NodeModuleScriptAsset = {
				kind: 'script',
				source: 'node-module',
				importPath: 'parent-package/index.js',
				inline: true,
			};

			const result = await processor.process(dep);

			expect(result.sourceKey).toBe('package:parent-package@2.0.0/index.js');
		});

		test('should probe file extensions for installed package subpaths', async () => {
			const modulePath = `${testDir}/project/node_modules/@ecopages/radiant/client/install-hydrator.js`;
			existsMock = vi.fn((candidatePath: string) => candidatePath === modulePath);
			fileSystem.exists = existsMock;
			stubPackageManifests({
				[`${testDir}/project/node_modules/@ecopages/radiant`]: { name: '@ecopages/radiant', version: '1.0.0' },
			});

			const processor = new NodeModuleScriptProcessor({ appConfig: createMockConfig() });

			const dep: NodeModuleScriptAsset = {
				kind: 'script',
				source: 'node-module',
				importPath: '@ecopages/radiant/client/install-hydrator',
				inline: true,
			};

			const result = await processor.process(dep);

			expect(result.sourceKey).toBe('package:@ecopages/radiant@1.0.0/client/install-hydrator.js');
		});
	});

	describe('process - custom name', () => {
		test('should use custom name when provided', async () => {
			vi.spyOn(fileSystem, 'ensureDir').mockImplementation(() => undefined);
			const processor = new NodeModuleScriptProcessor({ appConfig: createMockConfig() });

			const dep: NodeModuleScriptAsset = {
				kind: 'script',
				source: 'node-module',
				importPath: 'some-package/dist/index.js',
				name: 'custom-vendor',
				inline: false,
				bundle: false,
			};

			const result = await processor.process(dep);

			expect(result.filepath).toBe(`${testDir}/project/.eco/public/assets/vendors/custom-vendor`);
		});

		test('should preserve explicit bundle naming when provided', async () => {
			const processor = new NodeModuleScriptProcessor({ appConfig: createMockConfig() });
			const bundleScriptSpy = vi
				.spyOn(
					processor as unknown as {
						bundleScript: (
							options: Record<string, unknown>,
						) => Promise<{ filepath: string; inputPaths: string[] }>;
					},
					'bundleScript',
				)
				.mockResolvedValue({
					filepath: `${testDir}/project/.eco/public/assets/vendors/react.development.js`,
					inputPaths: [],
				});

			const dep: NodeModuleScriptAsset = {
				kind: 'script',
				source: 'node-module',
				importPath: 'react',
				name: 'react',
				inline: false,
				bundleOptions: {
					naming: 'react.development.js',
				},
			};

			const result = await processor.process(dep);

			expect(bundleScriptSpy).toHaveBeenCalledWith(
				expect.objectContaining({
					naming: 'react.development.js',
				}),
			);
			expect(result.filepath).toBe(`${testDir}/project/.eco/public/assets/vendors/react.development.js`);
		});

		test('should copy node module scripts when bundling is disabled', async () => {
			const processor = new NodeModuleScriptProcessor({ appConfig: createMockConfig() });
			const bundleScriptSpy = vi.spyOn(
				processor as unknown as { bundleScript: (options: Record<string, unknown>) => Promise<string> },
				'bundleScript',
			);
			const ensureDirSpy = vi.spyOn(fileSystem, 'ensureDir').mockImplementation(() => undefined);
			const copyFileSpy = vi.spyOn(fileSystem, 'copyFile').mockImplementation(() => undefined);
			fileSystem.exists = vi.fn(
				(candidatePath: string) =>
					candidatePath !== `${testDir}/project/.eco/public/assets/vendors/nm-install-hydrator`,
			);

			const dep: NodeModuleScriptAsset = {
				kind: 'script',
				source: 'node-module',
				importPath: '@ecopages/radiant/client/install-hydrator',
				inline: false,
				bundle: false,
			};

			const result = await processor.process(dep);

			expect(bundleScriptSpy).not.toHaveBeenCalled();
			expect(ensureDirSpy).toHaveBeenCalledWith(`${testDir}/project/.eco/public/assets/vendors`);
			expect(copyFileSpy).toHaveBeenCalledWith(
				`${testDir}/project/node_modules/@ecopages/radiant/client/install-hydrator`,
				`${testDir}/project/.eco/public/assets/vendors/nm-install-hydrator`,
			);
			expect(result.inline).toBe(false);
			expect(result.filepath).toBe(`${testDir}/project/.eco/public/assets/vendors/nm-install-hydrator`);
		});
	});

	describe('resolveModulePath with real dependencies', () => {
		beforeEach(() => {
			fileSystem.exists = originalExists;
			fileSystem.readFileAsBuffer = originalReadFileAsBuffer;
		});

		test('should resolve @ecopages/logger from node_modules', async () => {
			const config = createMockConfig();
			config.rootDir = path.cwd();
			const processor = new NodeModuleScriptProcessor({ appConfig: config });
			fileSystem.readFileAsBuffer = vi.fn().mockResolvedValue(Buffer.from('dummy content'));

			const dep: NodeModuleScriptAsset = {
				kind: 'script',
				source: 'node-module',
				importPath: '@ecopages/logger',
				inline: true,
			};

			const result = await processor.process(dep);

			expect(result).toBeDefined();
			expect(result.inline).toBe(true);
			expect(result.content).toBeDefined();
			expect(result.content!.length).toBeGreaterThan(0);
		});

		test('should resolve exported package subpaths when adapter resolution falls back', async () => {
			const config = createMockConfig();
			config.rootDir = path.resolve(
				path.dirname(path.fromFileUrl(import.meta.url)),
				'../../../../../../../apps/docs',
			);
			const processor = new NodeModuleScriptProcessor({ appConfig: config });
			fileSystem.readFileAsBuffer = vi.fn().mockReturnValue(Buffer.from('hydrator bootstrap'));

			const dep: NodeModuleScriptAsset = {
				kind: 'script',
				source: 'node-module',
				importPath: '@ecopages/radiant/client/install-hydrator',
				inline: true,
			};

			const result = await processor.process(dep);

			expect(result.inline).toBe(true);
			expect(result.content).toBe('hydrator bootstrap');
		});
	});
});
