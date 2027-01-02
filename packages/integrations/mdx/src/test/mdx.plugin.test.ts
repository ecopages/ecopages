import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compile } from '@mdx-js/mdx';
import { finalizeEcoPagesConfig } from '@ecopages/core/config';
import { requireAppRuntime } from '@ecopages/core/integration';
import type { EcoBuildOnLoadArgs, EcoBuildOnLoadResult, EcoBuildPluginBuilder } from '@ecopages/core/integration/build';
import { remarkBasePathLinks } from '../core/remark-base-path-links.ts';
import { mdxPlugin } from '../mdx.plugin.ts';
import type { StandaloneMdxCompilerOptions } from '../mdx.types.ts';

vi.mock('@mdx-js/mdx', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@mdx-js/mdx')>();
	return { ...actual, compile: vi.fn(actual.compile) };
});

const Config = await finalizeEcoPagesConfig({
	robotsTxt: {
		preferences: {
			'*': [],
		},
	},
	integrations: [],
	defaultMetadata: {
		title: 'Ecopages',
		description: 'Ecopages',
	},
	baseUrl: 'http://localhost:3000',
});

describe('MDXPlugin', () => {
	const tempDirs: string[] = [];

	beforeEach(() => {
		vi.mocked(compile).mockClear();
	});

	afterEach(() => {
		for (const tempDir of tempDirs.splice(0)) {
			rmSync(tempDir, { force: true, recursive: true });
		}
	});

	it('throws when jsxImportSource is missing', () => {
		expect(() =>
			mdxPlugin({
				compilerOptions: {} as StandaloneMdxCompilerOptions,
			}),
		).toThrow(/requires `compilerOptions\.jsxImportSource`/);
	});

	it('rejects React jsxImportSource', () => {
		expect(() =>
			mdxPlugin({
				compilerOptions: {
					jsxImportSource: 'react',
				} as StandaloneMdxCompilerOptions,
			}),
		).toThrow(/reactPlugin/);
	});

	it('rejects Ecopages JSX jsxImportSource', () => {
		expect(() =>
			mdxPlugin({
				compilerOptions: {
					jsxImportSource: '@ecopages/jsx',
				} as StandaloneMdxCompilerOptions,
			}),
		).toThrow(/ecopagesJsxPlugin/);
	});

	it.each(['@solidjs/web', 'solid-js'])('rejects Solid jsxImportSource %s', (jsxImportSource) => {
		expect(() =>
			mdxPlugin({
				compilerOptions: {
					jsxImportSource,
				} as StandaloneMdxCompilerOptions,
			}),
		).toThrow(/solidPlugin/);
	});

	it('initializes the shared MDX route renderer', async () => {
		const plugin = mdxPlugin({
			compilerOptions: {
				jsxImportSource: '@kitajs/html',
				format: 'mdx',
			},
		});

		await plugin.setup({ appConfig: Config, runtime: requireAppRuntime(Config) });

		const renderer = plugin.getRenderer();

		expect(renderer.name).toBe('MDX');
	});

	it('declares the MDX loader from the app config alone', () => {
		const plugin = mdxPlugin({
			compilerOptions: {
				jsxImportSource: '@kitajs/html',
			},
		});

		expect(plugin.plugins(Config).map((contributed) => contributed.name)).toEqual(['mdx-loader']);
	});

	it('declares the JSX runtimes of its jsxImportSource as vendor entries, resolved from the app', () => {
		const plugin = mdxPlugin({ compilerOptions: { jsxImportSource: '@kitajs/html' } });
		const registerDevTransformContributor = vi.fn();
		plugin.hmr({
			appConfig: Config,
			runtime: { build: { hmr: { registerDevTransformContributor } } },
		} as unknown as Parameters<typeof plugin.hmr>[0]);

		const [contributor] = registerDevTransformContributor.mock.calls[0] ?? [];

		expect(contributor.getVendorEntries()).toEqual({
			resolveFrom: Config.rootDir,
			specifiers: ['@kitajs/html/jsx-runtime', '@kitajs/html/jsx-dev-runtime'],
		});
	});

	it("forwards configured compiler options and the app's basePath to its loader", async () => {
		vi.stubEnv('__ECOPAGES_BASE_PATH__', undefined);
		const tempDir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'ecopages-mdx-plugin-')));
		tempDirs.push(tempDir);
		const filePath = path.join(tempDir, 'page.mdx');
		writeFileSync(filePath, '# Hello\n');
		const remarkPlugin = () => () => undefined;
		const plugin = mdxPlugin({
			compilerOptions: {
				jsxImportSource: '@kitajs/html',
				format: 'mdx',
				remarkPlugins: [remarkPlugin],
			},
		});
		const appConfig = await finalizeEcoPagesConfig({ rootDir: tempDir, basePath: '/handbook' });
		const loader = plugin.plugins(appConfig)[0];
		let onLoadCallback:
			| ((
					args: EcoBuildOnLoadArgs,
			  ) => EcoBuildOnLoadResult | undefined | Promise<EcoBuildOnLoadResult | undefined>)
			| undefined;
		const builder: EcoBuildPluginBuilder = {
			onResolve() {},
			onLoad(_options, callback) {
				onLoadCallback = callback;
			},
			module() {},
			transform() {},
			onEnd() {},
			addWatchFile() {},
			async exposeImport() {},
			resolve: async () => undefined,
		};

		loader?.setup(builder);
		if (!onLoadCallback) throw new Error('Expected MDX plugin to register an onLoad callback');
		await onLoadCallback({ path: filePath });

		expect(compile).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({
				jsxImportSource: '@kitajs/html',
				format: 'mdx',
				remarkPlugins: [remarkPlugin, [remarkBasePathLinks, { basePath: '/handbook' }]],
			}),
		);
	});
});

describe('mdxPlugin content extensions', () => {
	it('names its extensions', () => {
		const plugin = mdxPlugin({
			extensions: ['.mdx', '.md'],
			compilerOptions: { jsxImportSource: '@kitajs/html' },
		});

		expect(plugin.contentExtensions()).toEqual(['.mdx', '.md']);
	});
});
