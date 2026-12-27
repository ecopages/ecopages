import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appLogger } from '../../global/app-logger.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import { finalizeEcoPagesConfig } from '../../config/assembly/finalize-config.ts';
import { DEV_TRANSFORM_URL_PREFIX } from './dev-transform-url.ts';
import { DevTransformBundler } from './dev-transform-bundler.ts';
import { DevTransformVendorRegistry } from './dev-transform-vendor-registry.ts';
import { createForeignBoundaryPlugin } from '../../build/browser-graph/foreign-boundary-plugin.ts';
import { removeServerOnlyCode } from '../../build/browser-graph/remove-server-only-code.ts';
import { foreignBoundaryVariant } from '../../build/browser-graph/foreign-boundary.ts';
import { createForeignModuleReader } from '../../build/browser-graph/foreign-module.ts';
import { BrowserBundleService } from '../../assets/browser-bundle.service.ts';
import { DevModuleAccess, type AuthorizedFile } from './dev-module-access.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';

function accessFor(appConfig: EcoPagesAppConfig): DevModuleAccess {
	return new DevModuleAccess({ srcDir: appConfig.absolutePaths.srcDir, workspaceRoot: appConfig.rootDir });
}

const tempRoots: string[] = [];

function authorized(appConfig: EcoPagesAppConfig, sourcePath: string): AuthorizedFile {
	const file = accessFor(appConfig).authorize(sourcePath);
	if (file === undefined) throw new Error(`Not allowed: ${sourcePath}`);
	return file;
}

/** Compiles a module and rewrites its imports, which is what the dev server serves. */
async function transpile(
	bundler: DevTransformBundler,
	appConfig: EcoPagesAppConfig,
	sourcePath: string,
	moduleVersion: (modulePath: string) => string | undefined = () => '7',
) {
	return bundler.rewriteCompiledModule(
		sourcePath,
		await bundler.compileModule(authorized(appConfig, sourcePath)),
		'graph.1',
		moduleVersion,
	);
}

function createTempRoot(prefix: string): string {
	const root = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`)));
	tempRoots.push(root);
	return root;
}

afterEach(() => {
	for (const root of tempRoots.splice(0)) {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

describe('DevTransformBundler', () => {
	it('compiles the form of a shared module that an Integration knows by its extensions, as a production build does', async () => {
		const rootDir = path.fromNative(fs.realpathSync(createTempRoot('dev-transform-bundler-variant')));
		const barrel = path.join(rootDir, 'src', 'cards.ts');
		fs.mkdirSync(path.dirname(barrel), { recursive: true });
		fs.writeFileSync(barrel, "export { Card } from './card.other.tsx';\n");
		fs.writeFileSync(
			path.join(rootDir, 'src', 'card.other.tsx'),
			"import { eco } from '@ecopages/core';\nexport const Card = eco.component({ render: () => 'card' });\n",
		);
		const ownerOf = (file: string) => ['zest', 'other'].find((integration) => file.endsWith(`.${integration}.tsx`));
		const owns = (file: string) => ownerOf(file) === 'zest';
		const variant = foreignBoundaryVariant('zest');
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const bundler = new DevTransformBundler({
			appConfig: config,
			access: accessFor(config),
			contributors: [
				{
					ownsModule: (file, asked) => owns(file) || asked === variant,
					getModulePlugins: async () => [
						createForeignBoundaryPlugin({
							boundary: { integration: 'zest', module: 'zest/foreign-boundary' },
							projectRoot: rootDir,
							isForeignFile: (file) => ownerOf(file) === 'other',
							foreignModuleOf: createForeignModuleReader({ rootDir, integrationOf: ownerOf }),
							graphOf: () => ({ owns, shares: (file) => !owns(file) }),
						}),
					],
				},
			],
			vendorRegistry: new DevTransformVendorRegistry({ appConfig: config }),
		});
		const file = authorized(config, barrel);

		const shared = await bundler.compileModule(file, variant);
		const plain = await bundler.compileModule(file);

		expect(shared.code).toContain('foreignBoundaryReference');
		expect(shared.code).not.toContain('./card.other.tsx');
		expect(shared.inputs).toEqual([barrel, path.join(rootDir, 'src', 'card.other.tsx')]);
		expect(plain.code).toContain('./card.other.tsx');
	});

	it('compiles a module whose server-only export only a development tool reads, as React Refresh does', async () => {
		const rootDir = createTempRoot('dev-transform-bundler-server-only');
		const posts = path.join(rootDir, 'src', 'posts.ts');
		fs.mkdirSync(path.dirname(posts), { recursive: true });
		fs.writeFileSync(
			posts,
			"import { readdirSync } from 'node:fs';\nexport const PostList = () => readdirSync('posts');\nexport const Counter = () => 1;\n",
		);
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const bundler = new DevTransformBundler({
			appConfig: config,
			access: accessFor(config),
			vendorRegistry: new DevTransformVendorRegistry({ appConfig: config }),
			contributors: [
				{
					ownsModule: () => true,
					getModulePlugins: async () => [
						{
							name: 'refresh',
							setup(build) {
								build.transform({ filter: /posts\.ts$/ }, (code, id) => {
									const { code: browserCode } = removeServerOnlyCode(code, id)!;
									return `${browserCode}\nglobalThis.register(PostList, Counter);\n`;
								});
							},
						},
					],
				},
			],
		});

		const compiled = await bundler.compileModule(authorized(config, posts));

		expect(compiled.code).toContain("'PostList' is server-only");
	});

	it('names the build plugin and the file that failed to load', async () => {
		const rootDir = createTempRoot('dev-transform-bundler-plugin-error');
		const entrypointPath = path.join(rootDir, 'src', 'widget.ts');
		fs.mkdirSync(path.dirname(entrypointPath), { recursive: true });
		fs.writeFileSync(entrypointPath, 'export const widget = true;\n', 'utf8');

		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const bundler = new DevTransformBundler({
			appConfig: config,
			access: accessFor(config),
			contributors: [
				{
					ownsModule: () => true,
					getModulePlugins: async () => [
						{
							name: 'widget-loader',
							setup(build) {
								build.onLoad({ filter: /widget\.ts$/ }, () => {
									throw new Error('loader boom');
								});
							},
						},
					],
				},
			],
			vendorRegistry: new DevTransformVendorRegistry({
				appConfig: config,
			}),
		});

		await expect(transpile(bundler, config, entrypointPath)).rejects.toThrow(
			`[widget-loader] ${path.fromNative(fs.realpathSync(entrypointPath))}: loader boom`,
		);
	});

	it('gives the module plugins of a contributor its access policy', async () => {
		const rootDir = createTempRoot('dev-transform-bundler-contributor-access');
		const entrypointPath = path.join(rootDir, 'src', 'widget.ts');
		fs.mkdirSync(path.dirname(entrypointPath), { recursive: true });
		fs.writeFileSync(entrypointPath, 'export const widget = true;\n', 'utf8');
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const access = accessFor(config);
		const received: unknown[] = [];
		const bundler = new DevTransformBundler({
			appConfig: config,
			access,
			contributors: [
				{
					ownsModule: () => true,
					getModulePlugins: async (_sourcePath, _variant, moduleAccess) => {
						received.push(moduleAccess);
						return [];
					},
				},
			],
			vendorRegistry: new DevTransformVendorRegistry({ appConfig: config }),
		});

		await transpile(bundler, config, entrypointPath);

		expect(received).toEqual([access]);
		expect(received[0]).toBe(access);
	});

	it('names each imported project module by the version it is given', async () => {
		const rootDir = createTempRoot('dev-transform-bundler-import-version');
		const layoutsDir = path.join(rootDir, 'src', 'layouts');
		const pagesDir = path.join(rootDir, 'src', 'pages');
		fs.mkdirSync(layoutsDir, { recursive: true });
		fs.mkdirSync(pagesDir, { recursive: true });

		const layoutPath = path.join(layoutsDir, 'docs-layout.tsx');
		const pagePath = path.join(pagesDir, 'index.tsx');
		fs.writeFileSync(layoutPath, "export const label = 'before';\n", 'utf8');
		fs.writeFileSync(
			pagePath,
			[
				"import { label } from '../layouts/docs-layout.tsx';",
				'export default function Page() {',
				'  return label;',
				'}',
			].join('\n'),
			'utf8',
		);

		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const bundler = new DevTransformBundler({
			appConfig: config,
			access: accessFor(config),
			vendorRegistry: new DevTransformVendorRegistry({
				appConfig: config,
			}),
		});

		const layoutUrl = `${DEV_TRANSFORM_URL_PREFIX}/layouts/docs-layout.tsx`;
		const versions = new Map<string, string>([[layoutPath, '4']]);
		const lookup = (modulePath: string) => versions.get(modulePath);

		expect((await transpile(bundler, config, pagePath, lookup)).code).toContain(`${layoutUrl}?v=4&g=graph.1`);

		versions.set(layoutPath, '9');
		const after = await transpile(bundler, config, pagePath, lookup);

		expect(after.code).toContain(`${layoutUrl}?v=9&g=graph.1`);
		expect(after.moduleVersions).toEqual([{ path: layoutPath, variant: undefined, version: '9' }]);
	});

	it('transpiles same-basename modules concurrently without mixing output', async () => {
		const rootDir = createTempRoot('dev-transform-bundler-concurrent-basename');
		const firstPath = path.join(rootDir, 'src', 'pages', 'index.tsx');
		const secondPath = path.join(rootDir, 'src', 'components', 'index.tsx');
		fs.mkdirSync(path.dirname(firstPath), { recursive: true });
		fs.mkdirSync(path.dirname(secondPath), { recursive: true });
		fs.writeFileSync(firstPath, "export const source = 'page';\n", 'utf8');
		fs.writeFileSync(secondPath, "export const source = 'component';\n", 'utf8');

		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const bundler = new DevTransformBundler({
			appConfig: config,
			access: accessFor(config),
			vendorRegistry: new DevTransformVendorRegistry({
				appConfig: config,
			}),
		});

		const [pageResult, componentResult] = await Promise.all([
			transpile(bundler, config, firstPath),
			transpile(bundler, config, secondPath),
		]);

		expect(pageResult.code).toContain('page');
		expect(componentResult.code).toContain('component');
	});

	it('inlines app:images virtual modules instead of emitting a bare import', async () => {
		const rootDir = createTempRoot('dev-transform-bundler-virtual-images');
		const pagesDir = path.join(rootDir, 'src', 'pages');
		fs.mkdirSync(pagesDir, { recursive: true });
		const entrypointPath = path.join(pagesDir, 'images.tsx');
		fs.writeFileSync(
			entrypointPath,
			["import { hero } from 'app:images';", 'export const src = hero.src;'].join('\n'),
			'utf8',
		);

		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const runtime = requireAppRuntime(config);
		const existingManifest = runtime.build!.buildManifest;
		runtime.build!.buildManifest = {
			...existingManifest,
			browser: [
				...existingManifest.browser,
				{
					name: 'app:images',
					setup(build) {
						build.module('app:images', () => ({
							contents: 'export const hero = { src: "/hero.jpg" };',
							loader: 'js',
						}));
					},
				},
			],
		};

		const bundler = new DevTransformBundler({
			appConfig: config,
			access: accessFor(config),
			vendorRegistry: new DevTransformVendorRegistry({
				appConfig: config,
			}),
		});

		const result = await transpile(bundler, config, entrypointPath);

		expect(result.code).toContain('/hero.jpg');
		expect(result.code).not.toMatch(/from ["']images["']/);
		expect(result.code).not.toMatch(/from ["']app:images["']/);
	});
	describe('a Worker URL', () => {
		async function transpileScript(rootDir: string, source: string) {
			const scriptPath = path.join(rootDir, 'src', 'components', 'demo.script.ts');
			fs.mkdirSync(path.join(rootDir, 'src', 'components', 'workers'), { recursive: true });
			fs.writeFileSync(
				path.join(rootDir, 'src', 'components', 'workers', 'echo.worker.ts'),
				"self.postMessage('hi');\n",
			);
			fs.writeFileSync(scriptPath, source, 'utf8');
			const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
			const bundler = new DevTransformBundler({
				appConfig: config,
				access: accessFor(config),
				vendorRegistry: new DevTransformVendorRegistry({ appConfig: config }),
			});
			return transpile(bundler, config, scriptPath);
		}

		it.each(['Worker', 'SharedWorker'])(
			'of a module %s points at the dev transform URL of the worker',
			async (name) => {
				const rootDir = createTempRoot('dev-transform-bundler-worker');
				const result = await transpileScript(
					rootDir,
					`export const worker = new ${name}(new URL('./workers/echo.worker.ts', import.meta.url), { type: 'module' });\n`,
				);

				expect(result.code).toMatch(
					new RegExp(
						`new URL\\(["']${DEV_TRANSFORM_URL_PREFIX}/components/workers/echo\\.worker\\.ts\\?v=7&g=graph\\.1["'], import\\.meta\\.url\\)`,
					),
				);
				expect(result.code).not.toContain('./workers/echo.worker.ts');
				expect(result.dependencies).toContain(
					path.join(rootDir, 'src', 'components', 'workers', 'echo.worker.ts'),
				);
			},
		);

		it('that does not resolve fails, naming the URL', async () => {
			const rootDir = createTempRoot('dev-transform-bundler-missing-worker');

			await expect(
				transpileScript(
					rootDir,
					"export const worker = new Worker(new URL('./workers/missing.worker.ts', import.meta.url), { type: 'module' });\n",
				),
			).rejects.toThrow('"./workers/missing.worker.ts"');
		});

		it('held in a variable is left as written with a warning naming the file', async () => {
			const rootDir = createTempRoot('dev-transform-bundler-indirect-worker');
			const warn = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);

			const result = await transpileScript(
				rootDir,
				"const workerUrl = new URL('./workers/echo.worker.ts', import.meta.url);\nexport const worker = new Worker(workerUrl, { type: 'module' });\n",
			);

			expect(result.code).toContain('new Worker(workerUrl');
			expect(warn).toHaveBeenCalledWith(expect.stringContaining('demo.script.ts'));
		});

		it('with a query fails, naming the URL', async () => {
			const rootDir = createTempRoot('dev-transform-bundler-query-worker');

			await expect(
				transpileScript(
					rootDir,
					"export const worker = new Worker(new URL('./workers/echo.worker.ts?v=1', import.meta.url), { type: 'module' });\n",
				),
			).rejects.toThrow('"./workers/echo.worker.ts?v=1" in');
		});

		it('that is not relative is left as written with a warning', async () => {
			const rootDir = createTempRoot('dev-transform-bundler-public-worker');
			const warn = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);

			const result = await transpileScript(
				rootDir,
				"export const worker = new Worker(new URL('/workers/echo.js', import.meta.url), { type: 'module' });\n",
			);

			expect(result.code).toContain('/workers/echo.js');
			expect(warn).toHaveBeenCalledWith(expect.stringContaining('is not relative'));
		});

		it('of a classic worker fails, naming the URL', async () => {
			const rootDir = createTempRoot('dev-transform-bundler-classic-worker');

			await expect(
				transpileScript(
					rootDir,
					"export const worker = new Worker(new URL('./workers/echo.worker.ts', import.meta.url));\n",
				),
			).rejects.toThrow(`new Worker(new URL("./workers/echo.worker.ts", import.meta.url)) in`);
		});

		it('that is not a literal is left as written with a warning', async () => {
			const rootDir = createTempRoot('dev-transform-bundler-dynamic-worker');
			const warn = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);

			const result = await transpileScript(
				rootDir,
				"const name = 'echo';\nexport const worker = new Worker(new URL(`./workers/${name}.worker.ts`, import.meta.url), { type: 'module' });\n",
			);

			expect(result.code).toContain('./workers/${name}.worker.ts');
			expect(warn).toHaveBeenCalledWith(expect.stringContaining('is not a string literal'));
		});
	});
	it('gives each compile the bytes its own build emitted, even when another build of the module writes after it', async () => {
		const rootDir = createTempRoot('dev-transform-bundler-own-bytes');
		fs.writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ name: 'own-bytes', type: 'module' }));
		const modulePath = path.join(rootDir, 'src', 'value.ts');
		fs.mkdirSync(path.dirname(modulePath), { recursive: true });
		fs.writeFileSync(modulePath, "export const value = 'after';\n");
		const config = await finalizeEcoPagesConfig({ rootDir, integrations: [] });
		const bundler = new DevTransformBundler({
			appConfig: config,
			access: accessFor(config),
			vendorRegistry: new DevTransformVendorRegistry({ appConfig: config }),
		});
		const original = BrowserBundleService.prototype.bundle;
		let olderMayRun: () => void = () => {};
		const olderGate = new Promise<void>((resolve) => {
			olderMayRun = resolve;
		});
		let olderWrote: () => void = () => {};
		const olderDone = new Promise<void>((resolve) => {
			olderWrote = resolve;
		});
		let calls = 0;
		vi.spyOn(BrowserBundleService.prototype, 'bundle').mockImplementation(async function (
			this: BrowserBundleService,
			options,
		) {
			calls += 1;
			if (calls === 1) {
				await olderGate;
				fs.writeFileSync(modulePath, "export const value = 'before';\n");
				const result = await original.call(this, options);
				olderWrote();
				return result;
			}
			const result = await original.call(this, options);
			olderMayRun();
			await olderDone;
			return result;
		});

		const older = bundler.compileModule(authorized(config, modulePath), undefined, 'older');
		const newer = await bundler.compileModule(authorized(config, modulePath), undefined, 'newer');
		await older;

		expect(newer.code).toContain('"after"');
		expect(newer.code).not.toContain('"before"');
	});
});
