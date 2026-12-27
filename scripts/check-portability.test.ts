import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
	checkCoreLayering,
	checkNativeLoadableExports,
	checkServeClosure,
	findServeClosureCrossings,
} from './check-portability.ts';

describe('core layering check', () => {
	let repositoryRoot: string;
	let sourceRoot: string;

	beforeEach(async () => {
		repositoryRoot = await mkdtemp(path.join(os.tmpdir(), 'ecopages-core-layering-'));
		sourceRoot = path.join(repositoryRoot, 'packages/core/src');
		await mkdir(path.join(sourceRoot, 'types'), { recursive: true });
		await mkdir(path.join(sourceRoot, 'build'), { recursive: true });
		await writeFile(
			path.join(repositoryRoot, 'packages/core/package.json'),
			JSON.stringify({
				name: '@ecopages/core',
				exports: {
					'./build/value': {
						types: './src/build/value.ts',
						default: './src/build/value.ts',
					},
				},
			}),
		);
		await mkdir(path.join(repositoryRoot, 'scripts'), { recursive: true });
		await writeFile(path.join(repositoryRoot, 'scripts/core-layering-allowlist.json'), '[]');
		await writeFile(
			path.join(sourceRoot, 'build/value.ts'),
			'export type Value = number;\nexport const value = 1;',
		);
	});

	afterEach(async () => {
		await rm(repositoryRoot, { recursive: true, force: true });
	});

	test('rejects empty-binding imports and runtime resolution calls to a higher layer', async () => {
		await writeFile(path.join(sourceRoot, 'types/empty-import.ts'), "import {} from '../build/value.ts';");
		await writeFile(path.join(sourceRoot, 'types/empty-export.ts'), "export {} from '../build/value.ts';");
		await writeFile(
			path.join(sourceRoot, 'types/runtime-resolve.ts'),
			"const target = import.meta.resolve('../build/value.ts');",
		);

		const violations = await checkCoreLayering(repositoryRoot);

		expect(
			violations
				.map(({ relativePath, text }) => [relativePath, text])
				.sort(([left], [right]) => left.localeCompare(right)),
		).toEqual([
			['packages/core/src/types/empty-export.ts', "export {} from '../build/value.ts';"],
			['packages/core/src/types/empty-import.ts', "import {} from '../build/value.ts';"],
			['packages/core/src/types/runtime-resolve.ts', "const target = import.meta.resolve('../build/value.ts');"],
		]);
	});

	test('recognizes statically known template paths in runtime module calls', async () => {
		const runtimeCalls = [
			['dynamic-import.ts', 'void import(`../build/value.ts`);'],
			['require-call.ts', 'void require(`../build/value.ts`);'],
			['require-resolve.ts', 'void require.resolve(`../build/value.ts`);'],
			['runtime-resolve.ts', 'void import.meta.resolve(`../build/value.ts`);'],
		] as const;

		for (const [fileName, content] of runtimeCalls) {
			await writeFile(path.join(sourceRoot, 'types', fileName), content);
		}

		const violations = await checkCoreLayering(repositoryRoot);
		expect(violations.map(({ relativePath }) => relativePath).sort()).toEqual(
			runtimeCalls.map(([fileName]) => `packages/core/src/types/${fileName}`).sort(),
		);
	});

	test('uses the parent URL when resolving relative runtime calls', async () => {
		const parentFile = path.join(sourceRoot, 'build/anchor.ts');
		const parentUrl = pathToFileURL(parentFile).href;
		await writeFile(parentFile, 'export {};');
		await writeFile(
			path.join(sourceRoot, 'types/custom-parent.ts'),
			`void import.meta.resolve('./value.ts', '${parentUrl}');`,
		);

		const violations = await checkCoreLayering(repositoryRoot);
		expect(violations.map(({ relativePath }) => relativePath)).toEqual([
			'packages/core/src/types/custom-parent.ts',
		]);
	});

	test('does not guess a relative target when the parent URL is dynamic', async () => {
		await writeFile(
			path.join(sourceRoot, 'types/dynamic-parent.ts'),
			"void import.meta.resolve('./value.ts', parentUrl);",
		);

		expect(await checkCoreLayering(repositoryRoot)).toEqual([]);
	});

	test('resolves package self-imports and applies tracked exceptions only to current edges', async () => {
		const sourcePath = 'packages/core/src/types/self-import.ts';
		const sourceFile = path.join(repositoryRoot, sourcePath);
		await writeFile(sourceFile, "import { value } from '@ecopages/core/build/value';");
		await writeFile(
			path.join(repositoryRoot, 'scripts/core-layering-allowlist.json'),
			JSON.stringify([{ from: sourcePath, to: 'packages/core/src/build/value.ts', issue: '#556' }]),
		);

		expect(await checkCoreLayering(repositoryRoot)).toEqual([]);

		await writeFile(sourceFile, 'export const value = 1;');
		const violations = await checkCoreLayering(repositoryRoot);
		expect(violations).toHaveLength(1);
		expect(violations[0]?.message).toContain('Stale allowlist entry');
	});

	test('ignores type-only imports and test modules', async () => {
		await writeFile(
			path.join(sourceRoot, 'types/type-only.ts'),
			"import type { Value } from '../build/value.ts';\nexport type { Value } from '../build/value.ts';",
		);
		await writeFile(
			path.join(sourceRoot, 'types/source.test.browser.ts'),
			"import { value } from '../build/value.ts';",
		);
		await writeFile(
			path.join(sourceRoot, 'types/source.test-helpers.ts'),
			"import { value } from '../build/value.ts';",
		);
		await mkdir(path.join(sourceRoot, 'types/__tests__'), { recursive: true });
		await writeFile(
			path.join(sourceRoot, 'types/__tests__/source.ts'),
			"import { value } from '../../build/value.ts';",
		);

		const violations = await checkCoreLayering(repositoryRoot);
		expect(violations).toEqual([]);
	});

	test('tracks inline type bindings that TypeScript preserves as side-effect imports', async () => {
		await writeFile(
			path.join(sourceRoot, 'types/inline-type-import.ts'),
			"import { type Value } from '../build/value.ts';\nexport type ImportedValue = Value;",
		);
		await writeFile(
			path.join(sourceRoot, 'types/inline-type-export.ts'),
			"export { type Value } from '../build/value.ts';",
		);

		const violations = await checkCoreLayering(repositoryRoot);
		expect(violations.map(({ relativePath }) => relativePath).sort()).toEqual([
			'packages/core/src/types/inline-type-export.ts',
			'packages/core/src/types/inline-type-import.ts',
		]);
	});

	test('reports a value import that has no tracked exception', async () => {
		await writeFile(
			path.join(sourceRoot, 'types/value-import.ts'),
			"import { value } from '../build/value.ts';\nvoid value;",
		);

		const violations = await checkCoreLayering(repositoryRoot);
		expect(violations).toHaveLength(1);
		expect(violations[0]?.message).toContain('cannot import from the higher Build layer');
	});
});

describe('native loadable exports check', () => {
	let repositoryRoot: string;

	beforeEach(async () => {
		repositoryRoot = await mkdtemp(path.join(os.tmpdir(), 'ecopages-native-exports-'));
		await mkdir(path.join(repositoryRoot, 'packages/integrations/demo/node_modules/dep'), { recursive: true });
	});

	afterEach(async () => {
		await rm(repositoryRoot, { recursive: true, force: true });
	});

	test('reports every published package export that points at a JSX source file', async () => {
		await writeFile(
			path.join(repositoryRoot, 'packages/integrations/demo/package.json'),
			JSON.stringify(
				{
					name: '@ecopages/demo',
					exports: {
						'.': './src/index.ts',
						'./embed': { types: './src/embed.tsx', default: './src/embed.tsx' },
						'./legacy': './src/legacy.jsx',
					},
				},
				null,
				'\t',
			),
		);
		await writeFile(
			path.join(repositoryRoot, 'packages/integrations/demo/node_modules/dep/package.json'),
			JSON.stringify({ name: 'dep', exports: './index.tsx' }),
		);
		await mkdir(path.join(repositoryRoot, 'packages/__internals/fixtures'), { recursive: true });
		await writeFile(
			path.join(repositoryRoot, 'packages/__internals/fixtures/package.json'),
			JSON.stringify({
				name: '@ecopages/fixtures',
				private: true,
				exports: { './shell': './src/shell.kita.tsx' },
			}),
		);

		const violations = await checkNativeLoadableExports(repositoryRoot);

		expect(violations.map(({ relativePath, text }) => [relativePath, text])).toEqual([
			['packages/integrations/demo/package.json', 'exports[./embed].types: ./src/embed.tsx'],
			['packages/integrations/demo/package.json', 'exports[./embed].default: ./src/embed.tsx'],
			['packages/integrations/demo/package.json', 'exports[./legacy]: ./src/legacy.jsx'],
		]);
	});

	test('passes the workspace packages', async () => {
		expect(await checkNativeLoadableExports()).toEqual([]);
	});
});

describe('serve closure check', () => {
	let repositoryRoot: string;

	async function writeRepoFile(relativePath: string, content: string): Promise<void> {
		const filePath = path.join(repositoryRoot, relativePath);
		await mkdir(path.dirname(filePath), { recursive: true });
		await writeFile(filePath, content);
	}

	async function writeAllowlist(entries: unknown[]): Promise<void> {
		await writeRepoFile('scripts/serve-closure-allowlist.json', JSON.stringify(entries));
	}

	beforeEach(async () => {
		repositoryRoot = await mkdtemp(path.join(os.tmpdir(), 'ecopages-serve-closure-'));
		await writeRepoFile(
			'packages/core/package.json',
			JSON.stringify({ name: '@ecopages/core', exports: { '.': { import: './src/index.ts' } } }),
		);
		await writeRepoFile(
			'packages/helper/package.json',
			JSON.stringify({ name: '@ecopages/helper', exports: { './value': { default: './src/value.ts' } } }),
		);
		await writeRepoFile('packages/helper/src/value.ts', 'export const value = 1;\n');
		await writeRepoFile(
			'scripts/serve-entries.json',
			JSON.stringify({
				roots: ['@ecopages/core'],
				build: ['packages/core/src/build/**'],
				dev: ['packages/core/src/dev/**'],
			}),
		);
		await writeRepoFile(
			'packages/core/src/build/build-only-packages.json',
			JSON.stringify(['rolldown', '@tailwindcss/*', 'postcss-*']),
		);
		await writeAllowlist([]);
	});

	afterEach(async () => {
		await rm(repositoryRoot, { recursive: true, force: true });
	});

	test('reports a forbidden package reached through plain modules with the chain from the serve entry', async () => {
		await writeRepoFile(
			'packages/core/src/index.ts',
			"import { value } from '@ecopages/helper/value';\nvoid value;\n",
		);
		await writeRepoFile(
			'packages/helper/src/value.ts',
			"export const value = 1;\nexport { format } from './format.ts';\n",
		);
		await writeRepoFile(
			'packages/helper/src/format.ts',
			"import { rolldown } from 'rolldown';\nexport const format = rolldown;\n",
		);

		const violations = await checkServeClosure(repositoryRoot);

		expect(violations).toHaveLength(1);
		expect(violations[0]).toMatchObject({
			checkId: 'serve-closure',
			relativePath: 'packages/helper/src/format.ts',
			line: 1,
		});
		expect(violations[0]?.message).toContain('"rolldown"');
		expect(violations[0]?.text).toBe(
			[
				'@ecopages/core',
				'packages/core/src/index.ts:1',
				'packages/helper/src/value.ts:2',
				'packages/helper/src/format.ts:1',
				'rolldown',
			].join(' -> '),
		);
	});

	test('reports a literal import() and require() of a forbidden package', async () => {
		await writeRepoFile(
			'packages/core/src/index.ts',
			"export const load = () => import('@tailwindcss/oxide');\nexport const nested = () => require('postcss-nested');\n",
		);

		const violations = await checkServeClosure(repositoryRoot);

		expect(violations.map(({ line, message }) => [line, message.match(/"([^"]+)"/)?.[1]])).toEqual([
			[1, '@tailwindcss/oxide'],
			[2, 'postcss-nested'],
		]);
	});

	test('ignores type-only imports and exports, and resolver calls that load nothing', async () => {
		await writeRepoFile(
			'packages/core/src/index.ts',
			"import type { RolldownOutput } from 'rolldown';\nexport type { InputOptions } from 'rolldown';\nexport type Output = RolldownOutput;\nexport const url = import.meta.resolve('rolldown');\nexport const file = require.resolve('rolldown');\n",
		);

		expect(await checkServeClosure(repositoryRoot)).toEqual([]);
	});

	test('walks the file the node condition selects, which a production start loads', async () => {
		await writeRepoFile(
			'packages/helper/package.json',
			JSON.stringify({
				name: '@ecopages/helper',
				exports: {
					'./value': {
						types: './src/value.ts',
						node: './src/value-server.ts',
						default: './src/value.ts',
					},
				},
			}),
		);
		await writeRepoFile('packages/helper/src/value-server.ts', "import 'rolldown';\nexport const value = 1;\n");
		await writeRepoFile('packages/core/src/index.ts', "import '@ecopages/helper/value';\n");

		const violations = await checkServeClosure(repositoryRoot);

		expect(violations.map(({ relativePath }) => relativePath)).toEqual(['packages/helper/src/value-server.ts']);
	});

	test('reports a build or dev file and does not walk into it', async () => {
		await writeRepoFile(
			'packages/core/src/index.ts',
			"export { bundle } from './build/bundle.ts';\nexport { watch } from './dev/watch.ts';\n",
		);
		await writeRepoFile('packages/core/src/build/bundle.ts', "export { rolldown as bundle } from 'rolldown';\n");
		await writeRepoFile('packages/core/src/dev/watch.ts', 'export const watch = () => undefined;\n');

		const violations = await checkServeClosure(repositoryRoot);

		expect(violations.map(({ message }) => message.split(':')[0])).toEqual([
			'Serve code reaches the build file packages/core/src/build/bundle.ts',
			'Serve code reaches the dev file packages/core/src/dev/watch.ts',
		]);
	});

	test('accepts a tracked edge and fails on a stale allowlist entry', async () => {
		await writeRepoFile('packages/core/src/index.ts', "export { rolldown } from 'rolldown';\n");
		await writeAllowlist([{ from: 'packages/core/src/index.ts', to: 'rolldown', issue: '#1351' }]);

		expect(await checkServeClosure(repositoryRoot)).toEqual([]);

		await writeRepoFile('packages/core/src/index.ts', 'export const value = 1;\n');
		const violations = await checkServeClosure(repositoryRoot);
		expect(violations).toHaveLength(1);
		expect(violations[0]?.message).toContain('remove the stale entry');
		expect(violations[0]?.text).toBe('packages/core/src/index.ts -> rolldown');
	});

	test('fails on every allowlist entry once the allowlist is closed, and reports the edge it named', async () => {
		await writeRepoFile('packages/core/src/index.ts', "export { rolldown } from 'rolldown';\n");
		await writeAllowlist([{ from: 'packages/core/src/index.ts', to: 'rolldown', issue: '#1351' }]);
		await writeRepoFile(
			'scripts/serve-entries.json',
			JSON.stringify({ roots: ['@ecopages/core'], build: [], dev: [], allowlistClosed: true }),
		);

		const violations = await checkServeClosure(repositoryRoot);

		expect(violations.map(({ relativePath, line, message, text }) => [relativePath, line, message, text])).toEqual([
			[
				'scripts/serve-closure-allowlist.json',
				1,
				'The serve-closure allowlist is closed: fix the edge instead of listing it.',
				'packages/core/src/index.ts -> rolldown',
			],
			[
				'packages/core/src/index.ts',
				1,
				expect.stringContaining('"rolldown"'),
				'@ecopages/core -> packages/core/src/index.ts:1 -> rolldown',
			],
		]);
	});

	test('keeps the shorter chain when two serve entries reach the same file', async () => {
		await writeRepoFile(
			'packages/core/package.json',
			JSON.stringify({
				name: '@ecopages/core',
				exports: { '.': { import: './src/index.ts' }, './direct': { import: './src/direct.ts' } },
			}),
		);
		await writeRepoFile(
			'scripts/serve-entries.json',
			JSON.stringify({ roots: ['@ecopages/core', '@ecopages/core/direct'], build: [], dev: [] }),
		);
		await writeRepoFile('packages/core/src/index.ts', "export * from './middle.ts';\n");
		await writeRepoFile('packages/core/src/middle.ts', "export * from './direct.ts';\n");
		await writeRepoFile('packages/core/src/direct.ts', "export { rolldown } from 'rolldown';\n");

		const violations = await checkServeClosure(repositoryRoot);
		expect(violations.map(({ text }) => text)).toEqual([
			'@ecopages/core/direct -> packages/core/src/direct.ts:1 -> rolldown',
		]);
	});

	test('fails when a serve entry is a build file', async () => {
		await writeRepoFile(
			'packages/core/package.json',
			JSON.stringify({ name: '@ecopages/core', exports: { './bundle': { import: './src/build/bundle.ts' } } }),
		);
		await writeRepoFile('packages/core/src/build/bundle.ts', 'export const bundle = 1;\n');
		await writeRepoFile(
			'scripts/serve-entries.json',
			JSON.stringify({ roots: ['@ecopages/core/bundle'], build: ['packages/core/src/build/**'], dev: [] }),
		);

		expect((await checkServeClosure(repositoryRoot)).map(({ message }) => message)).toEqual([
			'The serve entry @ecopages/core/bundle resolves to the build file packages/core/src/build/bundle.ts.',
		]);
	});

	test('fails when a serve entry does not resolve', async () => {
		await writeRepoFile(
			'scripts/serve-entries.json',
			JSON.stringify({ roots: ['@ecopages/core/missing'], build: [], dev: [] }),
		);

		const violations = await checkServeClosure(repositoryRoot);
		expect(violations.map(({ message }) => message)).toEqual([
			'The serve entry @ecopages/core/missing does not resolve to a workspace source file.',
		]);
	});

	test('throws when a root walked on its own does not resolve, so a closure test cannot pass by walking nothing', async () => {
		await expect(findServeClosureCrossings(['packages/core/src/missing.ts'], repositoryRoot)).rejects.toThrow(
			'The serve entry packages/core/src/missing.ts does not resolve to a workspace source file.',
		);
	});

	test('passes the repository with its baseline allowlist', async () => {
		expect(await checkServeClosure()).toEqual([]);
	});
});

describe('serve closure of the repository', () => {
	const mdxCompiler = / -> (?:@mdx-js\/mdx|vfile|source-map)$/u;

	test('a Page that imports @ecopages/core, the serve helpers and view references load no build or dev code', async () => {
		expect(
			await findServeClosureCrossings([
				'@ecopages/core',
				'packages/core/src/build/server/server-modules-manifest.ts',
				'packages/core/src/environment.ts',
				'packages/core/src/plugins/find-integration-for-file.ts',
				'packages/core/src/utils/content-hash.ts',
				'packages/core/src/utils/source-key.ts',
				'@ecopages/core/view-reference',
			]),
		).toEqual([]);
	});

	test('the app a server graph creates and the serve config it loads reach no build or dev code and no build-only package', async () => {
		expect(
			await findServeClosureCrossings([
				'@ecopages/core/serve',
				'packages/core/src/config/load-serve-config.ts',
				'packages/core/src/config/assembly/finalize-serve-config.ts',
			]),
		).toEqual([]);
	});

	test('the MDX helpers load no MDX compiler', async () => {
		const crossings = await findServeClosureCrossings(['@ecopages/mdx/core/utils']);
		expect(crossings.filter((chain) => mdxCompiler.test(chain))).toEqual([]);
	});

	test('the Ecopages JSX renderer loads no MDX compiler', async () => {
		const crossings = await findServeClosureCrossings([
			'packages/integrations/ecopages-jsx/src/ecopages-jsx-renderer.ts',
		]);
		expect(crossings.filter((chain) => mdxCompiler.test(chain))).toEqual([]);
	});

	test('the app runtime, its module loader and the recorded HTML module-script URLs load no build or dev code', async () => {
		expect(
			await findServeClosureCrossings([
				'packages/core/src/config/assembly/app-runtime.ts',
				'packages/core/src/build/server/app-module-loader.service.ts',
				'packages/core/src/html-pages/html-page-module-script-state.ts',
			]),
		).toEqual([]);
	});

	test('the asset resolver, the Integration plugin and the renderers it serves reach no Processor or bundler', async () => {
		expect(
			await findServeClosureCrossings([
				'packages/core/src/assets/asset-processing-service/asset-resolver.ts',
				'packages/core/src/plugins/integration-plugin.ts',
				'packages/core/src/route-renderer/orchestration/page-browser-graph/page-browser-graph.service.ts',
				'packages/core/src/route-renderer/orchestration/route-pipeline/route-render-orchestrator.ts',
				'packages/core/src/adapters/shared/runtime/restore-production-browser-build.ts',
			]),
		).toEqual([]);
		const crossings = await findServeClosureCrossings([
			'packages/core/src/route-renderer/orchestration/integration-renderer.ts',
			'packages/core/src/route-renderer/page-loading/dependency-resolver.ts',
		]);
		expect(
			crossings.filter((chain) =>
				/build\/rolldown\/|asset-processing-service\/processors\/|asset-processing\.service\.ts|browser-bundle\.service\.ts| -> rolldown$/u.test(
					chain,
				),
			),
		).toEqual([]);
	});

	test('HTML Pages, serve finalization and the renderers parse, resolve and bundle no source', async () => {
		const crossings = await findServeClosureCrossings([
			'packages/core/src/html-pages/html-pages.plugin.ts',
			'packages/core/src/config/assembly/finalize-serve-config.ts',
			'packages/core/src/route-renderer/orchestration/integration-renderer.ts',
			'packages/core/src/route-renderer/page-loading/dependency-resolver.ts',
		]);
		expect(
			crossings.filter((chain) =>
				/ -> (?:rolldown|oxc-parser|oxc-resolver|magic-string|@jridgewell\/remapping)$/u.test(chain),
			),
		).toEqual([]);
	});

	test('the React renderer and its hydration assets reach no bundle profile plugin and no React Refresh compiler', async () => {
		const crossings = await findServeClosureCrossings([
			'packages/integrations/react/src/render/react-renderer.ts',
			'packages/integrations/react/src/hydration/hydration-asset.ts',
		]);
		expect(
			crossings.filter((chain) =>
				/react\/src\/(?:client-graph\/|bundling\/bundle\.ts|hmr\/react-refresh\.ts)/u.test(chain),
			),
		).toEqual([]);
	});

	test.each(['react', 'ecopages-jsx', 'mdx', 'lit', 'kitajs', 'solid'])(
		'the serve entry of @ecopages/%s loads no build or dev code',
		async (integration) => {
			expect(await findServeClosureCrossings([`@ecopages/${integration}/serve`])).toEqual([]);
		},
	);

	test('the serve entry of the HTML Pages Integration and the renderer contract load no build or dev code', async () => {
		expect(
			await findServeClosureCrossings(['@ecopages/core/html-pages/serve', '@ecopages/core/integration']),
		).toEqual([]);
	});

	test('serve finalization reaches neither the build adapter nor the config module scan', async () => {
		const crossings = await findServeClosureCrossings([
			'packages/core/src/config/assembly/finalize-serve-config.ts',
		]);
		expect(
			crossings.filter((chain) => /build\/rolldown\/|config-module-files\.ts|build-adapter\.ts/u.test(chain)),
		).toEqual([]);
	});
});
