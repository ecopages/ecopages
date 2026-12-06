import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appLogger } from '../../global/app-logger.ts';
import { DEV_TRANSFORM_URL_PREFIX } from './dev-transform-url.ts';
import { rewriteModuleImports } from './dev-transform-import-rewriter.ts';
import { DevModuleAccess } from './dev-module-access.ts';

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
