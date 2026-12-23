import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appLogger } from '../../global/app-logger.ts';
import { DEV_TRANSFORM_URL_PREFIX } from './dev-transform-url.ts';
import {
	rewriteModuleImports,
	VERSIONED_IMPORT_HELPER,
	RECOVERING_IMPORT_HELPER,
} from './dev-transform-import-rewriter.ts';
import { DevModuleAccess } from './dev-module-access.ts';
import { DEV_BUILD_VERSION_URL, DEV_RECOVER_EVENT } from '../../hmr/dev-recovery-events.ts';

const tempRoots: string[] = [];

afterEach(() => {
	for (const root of tempRoots.splice(0)) {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

describe('rewriteModuleImports', () => {
	it('rewrites an absolute specifier of a project file to its dev-transform URL', async () => {
		const rootDir = path.fromNative(
			fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dev-transform-absolute-import-'))),
		);
		tempRoots.push(rootDir);
		const srcDir = path.join(rootDir, 'src');
		const linkPath = path.join(srcDir, 'layouts', 'sidebar-link.tsx');
		fs.mkdirSync(path.dirname(linkPath), { recursive: true });
		fs.writeFileSync(linkPath, 'export const SidebarLink = () => null;\n');

		const { code, dependencies } = await rewriteModuleImports({
			code: `import { SidebarLink as __ecoPlainModuleComponent0 } from ${JSON.stringify(linkPath)};\n`,
			sourcePath: path.join(srcDir, 'pages', 'index.tsx'),
			access: new DevModuleAccess({ srcDir }),
			projectRoot: rootDir,
			resolveVendorImport: async (specifier) => ({ url: specifier, commonJs: false }),
			moduleVersion: () => '3',
			graphVersion: 'graph.1',
		});

		expect(code).toContain(`"${DEV_TRANSFORM_URL_PREFIX}/layouts/sidebar-link.tsx?v=3&g=graph.1"`);
		expect(code).not.toContain(linkPath);
		expect(dependencies).toEqual([linkPath]);
	});

	it('keeps the module variant of a specifier on its dev-transform URL', async () => {
		const rootDir = path.fromNative(
			fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dev-transform-variant-import-'))),
		);
		tempRoots.push(rootDir);
		const srcDir = path.join(rootDir, 'src');
		const sharedPath = path.join(srcDir, 'shared.ts');
		fs.mkdirSync(srcDir, { recursive: true });
		fs.writeFileSync(sharedPath, 'export const shared = 1;\n');

		const { code, dependencies } = await rewriteModuleImports({
			code: "import { shared } from '../shared.ts?eco-variant=react-boundary';\n",
			sourcePath: path.join(srcDir, 'pages', 'index.tsx'),
			access: new DevModuleAccess({ srcDir }),
			projectRoot: rootDir,
			resolveVendorImport: async (specifier) => ({ url: specifier, commonJs: false }),
			moduleVersion: () => '3',
			graphVersion: 'graph.1',
		});

		expect(code).toMatch(
			new RegExp(`['"]${DEV_TRANSFORM_URL_PREFIX}/shared\\.ts\\?v=3&eco-variant=react-boundary&g=graph\\.1['"]`),
		);
		expect(dependencies).toEqual([sharedPath]);
	});

	describe('a named import from a CommonJS vendor', () => {
		const rewriteVendorImports = async (code: string) => {
			const rootDir = path.fromNative(
				fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dev-transform-cjs-import-'))),
			);
			tempRoots.push(rootDir);
			const srcDir = path.join(rootDir, 'src');
			const result = await rewriteModuleImports({
				code,
				sourcePath: path.join(srcDir, 'pages', 'index.js'),
				access: new DevModuleAccess({ srcDir }),
				projectRoot: rootDir,
				resolveVendorImport: async (specifier) => ({
					url: `/assets/vendors/${specifier.replaceAll('/', '-')}.js`,
					commonJs: specifier.startsWith('react'),
				}),
				graphVersion: 'graph.1',
			});
			return result.code;
		};

		const evaluate = async (code: string, vendors: Record<string, unknown>): Promise<Record<string, unknown>> => {
			let source = code;
			for (const [url, exports] of Object.entries(vendors)) {
				const vendorSource = `export default ${JSON.stringify(exports)};`;
				source = source.replaceAll(
					`${url}?g=graph.1`,
					`data:text/javascript,${encodeURIComponent(vendorSource)}`,
				);
			}
			return import(`data:text/javascript,${encodeURIComponent(source)}`);
		};

		it('reads the names from the default export, which holds module.exports', async () => {
			const code = await rewriteVendorImports(
				[
					'import React, { useState, version as reactVersion } from "react";',
					'import { jsx } from "react/jsx-runtime";',
					'import * as ReactNamespace from "react";',
					'import { default as ReactDefault } from "react";',
					'export const picked = { useState, reactVersion, jsx, namespaceVersion: ReactNamespace.version, sameDefault: ReactNamespace.default === React && ReactDefault === React };',
				].join('\n'),
			);

			const module = await evaluate(code, {
				'/assets/vendors/react.js': { useState: 'useState', version: '19' },
				'/assets/vendors/react-jsx-runtime.js': { jsx: 'jsx' },
			});

			expect(module.picked).toEqual({
				useState: 'useState',
				reactVersion: '19',
				jsx: 'jsx',
				namespaceVersion: '19',
				sameDefault: true,
			});
		});

		it('re-exports named bindings of a CommonJS vendor', async () => {
			const code = await rewriteVendorImports('export { useState, version as reactVersion } from "react";');

			const module = await evaluate(code, {
				'/assets/vendors/react.js': { useState: 'useState', version: '19' },
			});

			expect(module).toMatchObject({ useState: 'useState', reactVersion: '19' });
		});

		it('re-exports the namespace and the default export of a CommonJS vendor', async () => {
			const code = await rewriteVendorImports(
				[
					'export * as ReactNamespace from "react";',
					'export { default as React, "version" as "react-version" } from "react";',
				].join('\n'),
			);

			const module = await evaluate(code, { '/assets/vendors/react.js': { version: '19' } });

			expect(module.ReactNamespace).toEqual({ version: '19', default: { version: '19' } });
			expect(module.React).toEqual({ version: '19' });
			expect(module['react-version']).toBe('19');
		});

		it('keeps a side-effect import of a CommonJS vendor as an import of its URL', async () => {
			expect(await rewriteVendorImports('import "react";')).toBe('import "/assets/vendors/react.js?g=graph.1";');
		});

		it('resolves import() of a CommonJS vendor to its properties plus default', async () => {
			const code = await rewriteVendorImports('export const load = () => import("react");');

			const module = await evaluate(code, { '/assets/vendors/react.js': { version: '19' } });
			const namespace = await (module.load as () => Promise<Record<string, unknown>>)();

			expect(namespace).toEqual({ version: '19', default: { version: '19' } });
		});

		it('reads default as module.exports.default for a CommonJS module that sets __esModule, like the production build', async () => {
			const code = await rewriteVendorImports(
				[
					'import Lib, { helper, default as LibDefault } from "react-lib";',
					'import * as LibNamespace from "react-lib";',
					'export const picked = { Lib, helper, LibDefault, namespaceDefault: LibNamespace.default };',
					'export const load = () => import("react-lib");',
				].join('\n'),
			);
			const moduleExports = { __esModule: true, default: 'the-default', helper: 'the-helper' };

			const module = await evaluate(code, { '/assets/vendors/react-lib.js': moduleExports });
			const namespace = await (module.load as () => Promise<Record<string, unknown>>)();

			expect(module.picked).toEqual({
				Lib: 'the-default',
				helper: 'the-helper',
				LibDefault: 'the-default',
				namespaceDefault: 'the-default',
			});
			expect(namespace.default).toBe('the-default');
		});

		it('warns and keeps export * from a CommonJS vendor, which has no names to re-export', async () => {
			const warn = vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);

			expect(await rewriteVendorImports('export * from "react";')).toBe(
				'export * from "/assets/vendors/react.js?g=graph.1";',
			);
			expect(warn).toHaveBeenCalledWith(expect.stringContaining('"/assets/vendors/react.js?g=graph.1"'));
			warn.mockRestore();
		});

		it('leaves the named imports of an ES module vendor as they are', async () => {
			const code = await rewriteVendorImports('import { QueryClient } from "@tanstack/query-core";');

			expect(code).toBe('import { QueryClient } from "/assets/vendors/@tanstack-query-core.js?g=graph.1";');
		});
	});
});

describe('an import() whose URL the module computes', () => {
	const rewrite = async (code: string) => {
		const rootDir = path.fromNative(
			fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dev-transform-computed-import-'))),
		);
		tempRoots.push(rootDir);
		const srcDir = path.join(rootDir, 'src');
		fs.mkdirSync(srcDir, { recursive: true });
		fs.writeFileSync(path.join(srcDir, 'map.ts'), 'export default {};\n');
		const result = await rewriteModuleImports({
			code,
			sourcePath: path.join(srcDir, 'index.ts'),
			access: new DevModuleAccess({ srcDir }),
			projectRoot: rootDir,
			resolveVendorImport: async (specifier) => ({ url: specifier, commonJs: false }),
			moduleVersion: () => '3',
			graphVersion: 'graph.1',
		});
		return result.code;
	};

	type VersionedImport = (base: string, url: unknown, load: (url: string) => Promise<unknown>) => Promise<unknown>;
	const helper = () =>
		new Function(`${VERSIONED_IMPORT_HELPER}\nreturn __eco_versioned_import;`)() as VersionedImport;
	const base = `http://localhost:3000${DEV_TRANSFORM_URL_PREFIX}/pages/index.js?v=3&g=graph.1`;

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('loads the URL through the helper, with its options and the import sites inside it kept', async () => {
		const code = await rewrite(
			[
				'export const widget = (name) => import(`./widgets/${name}.js`, { with: { type: "json" } });',
				"export const mapped = async (name) => import((await import('./map.ts')).default[name]);",
				"export const literal = () => import('./map.ts');",
			].join('\n'),
		);

		expect(code).toContain(
			'__eco_versioned_import(import.meta.url, `./widgets/${name}.js`, (__eco_url) => import(__eco_url, { with: { type: "json" } }))',
		);
		expect(code).toContain(
			`__eco_versioned_import(import.meta.url, (await __eco_recovering_import('${DEV_TRANSFORM_URL_PREFIX}/map.ts?v=3&g=graph.1', import('${DEV_TRANSFORM_URL_PREFIX}/map.ts?v=3&g=graph.1'))).default[name], (__eco_url) => import(__eco_url))`,
		);
		expect(code).toContain(
			`export const literal = () => __eco_recovering_import('${DEV_TRANSFORM_URL_PREFIX}/map.ts?v=3&g=graph.1', import('${DEV_TRANSFORM_URL_PREFIX}/map.ts?v=3&g=graph.1'));`,
		);
		expect(code.split(VERSIONED_IMPORT_HELPER)).toHaveLength(2);
		expect(code.split(RECOVERING_IMPORT_HELPER)).toHaveLength(2);
	});

	it('adds only the function a module uses: none for static imports, the recovery alone for a literal import()', async () => {
		const literal = await rewrite("export const data = () => import('./map.ts', { with: { type: 'json' } });");

		expect(literal).toContain("g=graph.1', { with: { type: 'json' } }));");
		expect(literal).toContain(RECOVERING_IMPORT_HELPER);
		expect(literal).not.toContain('__eco_versioned_import');
		expect(await rewrite("import map from './map.ts';\nexport { map };")).not.toContain('__eco_recovering_import');
	});

	it('names the graph version of the importer on a dev module or vendor URL, in place of the one it names', async () => {
		const load = vi.fn(async (url: string) => url);
		const versionedImport = helper();

		await versionedImport(base, './widgets/a.js', load);
		await versionedImport(base, `${DEV_TRANSFORM_URL_PREFIX}/b.js?v=2&g=old`, load);
		await versionedImport(base, new URL('/assets/vendors/c.js', base), load);

		expect(load.mock.calls.map(([url]) => url)).toEqual([
			`http://localhost:3000${DEV_TRANSFORM_URL_PREFIX}/pages/widgets/a.js?g=graph.1`,
			`http://localhost:3000${DEV_TRANSFORM_URL_PREFIX}/b.js?v=2&g=graph.1`,
			'http://localhost:3000/assets/vendors/c.js?g=graph.1',
		]);
	});

	it('leaves a bare specifier, another origin and a path the dev server does not version as written', async () => {
		const load = vi.fn(async (url: string) => url);
		const versionedImport = helper();

		await versionedImport(base, 'react', load);
		await versionedImport(base, 'https://cdn.example.com/assets/vendors/c.js', load);
		await versionedImport(base, '/public/c.js', load);

		expect(load.mock.calls.map(([url]) => url)).toEqual([
			'react',
			'https://cdn.example.com/assets/vendors/c.js',
			'/public/c.js',
		]);
	});

	it('asks whether the refused URL is outdated, without requesting the module again, and recovers the page', async () => {
		const dispatchEvent = vi.fn();
		const refused = new TypeError('Failed to fetch dynamically imported module');
		vi.stubGlobal('dispatchEvent', dispatchEvent);
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('', { status: 409 })),
		);

		await expect(helper()(base, './widgets/a.js', () => Promise.reject(refused))).rejects.toBe(refused);

		await vi.waitFor(() => expect(dispatchEvent).toHaveBeenCalledOnce());
		expect((dispatchEvent.mock.calls[0]![0] as Event).type).toBe(DEV_RECOVER_EVENT);
		const asked = new URL(String(vi.mocked(fetch).mock.calls[0]![0]), base);
		expect(asked.pathname).toBe(DEV_BUILD_VERSION_URL);
		expect(asked.searchParams.get('url')).toBe(
			`http://localhost:3000${DEV_TRANSFORM_URL_PREFIX}/pages/widgets/a.js?g=graph.1`,
		);
	});

	it('leaves any other failure to the caller', async () => {
		const dispatchEvent = vi.fn();
		vi.stubGlobal('dispatchEvent', dispatchEvent);
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('graph.1')),
		);
		const failed = new Error('module threw');

		await expect(helper()(base, './widgets/a.js', () => Promise.reject(failed))).rejects.toBe(failed);

		await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
		expect(dispatchEvent).not.toHaveBeenCalled();
	});
});
