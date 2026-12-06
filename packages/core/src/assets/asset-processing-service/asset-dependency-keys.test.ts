import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it, test, vi } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import { getAssetDependencyKey, getDeclaredDependencyKey } from './asset-dependency-keys.ts';
import { AssetFactory } from './asset.factory.ts';
import { APP_BROWSER_CLIENT_BUNDLE_ID } from './app-browser-client-bundle.ts';
import type { BundleProfile, ContentScriptAsset, ContentStylesheetAsset, ScriptAsset } from './assets.types.ts';
import { SourceKeys } from '../../utils/source-key.ts';

const temporaryRoots: string[] = [];

afterEach(() => {
	for (const root of temporaryRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

type ScriptBundleOptions = NonNullable<ScriptAsset['bundleOptions']>;

function createContentScript(overrides: Partial<ContentScriptAsset> = {}): ContentScriptAsset {
	return {
		kind: 'script',
		source: 'content',
		content: 'window.page = true;',
		position: 'head',
		attributes: { type: 'module', defer: '' },
		packageRole: 'page-script',
		...overrides,
	};
}

function createContentStylesheet(overrides: Partial<ContentStylesheetAsset> = {}): ContentStylesheetAsset {
	return {
		kind: 'stylesheet',
		source: 'content',
		content: '@import "./tokens.css";',
		inline: true,
		...overrides,
	};
}

const ROOT = '/app';

/** The key of `src/components/counter.script.ts` with the React island profile, as every earlier run computed it. */
const PROFILE_KEY = 'script:file:src/components/counter.script.ts:body:build:16048210260208725929';

function keyOf(dependency: Parameters<typeof getAssetDependencyKey>[0], rootDir = ROOT): string {
	return getAssetDependencyKey(dependency, new SourceKeys(rootDir));
}

describe('getAssetDependencyKey', () => {
	it('keeps content stylesheets with different processing origins apart', () => {
		const aboutStylesheet = createContentStylesheet({ processingOrigin: '/app/src/pages/about.html.css' });
		const contactStylesheet = createContentStylesheet({ processingOrigin: '/app/src/pages/contact.html.css' });
		const originlessStylesheet = createContentStylesheet();

		expect(keyOf(aboutStylesheet)).not.toBe(keyOf(contactStylesheet));
		expect(keyOf(originlessStylesheet)).not.toBe(keyOf(aboutStylesheet));
	});

	it('keeps stylesheet declarations of the same file with different attributes apart', () => {
		const filepath = '/app/src/site.css';

		expect(keyOf(AssetFactory.createFileStylesheet({ filepath, attributes: { media: 'print' } }))).not.toBe(
			keyOf(AssetFactory.createFileStylesheet({ filepath, attributes: { media: 'screen' } })),
		);
	});

	it('keeps a linked and an inline declaration of the same stylesheet apart', () => {
		const filepath = '/app/src/site.css';

		expect(keyOf(AssetFactory.createFileStylesheet({ filepath }))).not.toBe(
			keyOf({ ...AssetFactory.createFileStylesheet({ filepath }), inline: true }),
		);
	});

	it('keeps a classic and a module declaration of the same file apart', () => {
		const filepath = '/app/src/pages/greeting.ts';

		expect(keyOf(AssetFactory.createFileScript({ filepath, classic: true }))).not.toBe(
			keyOf(AssetFactory.createFileScript({ filepath })),
		);
	});

	it('keeps content bundles with different source files apart', () => {
		const createBundle = (bundledSourceFilepaths: string[]) =>
			AssetFactory.createContentStylesheet({
				content: '.example { color: red; }',
				attributes: { rel: 'stylesheet' },
				packageRole: 'page-style',
				bundledSourceFilepaths,
			});

		expect(keyOf(createBundle(['/app/a.css', '/app/b.css']))).not.toBe(
			keyOf(createBundle(['/app/d.css', '/app/e.css'])),
		);
	});

	describe('content scripts', () => {
		const base = createContentScript();

		test.each<[string, Partial<ContentScriptAsset>]>([
			['bundleOptions.minify', { bundleOptions: { minify: true } }],
			[
				'HTML attributes',
				{ attributes: { type: 'module', defer: '', 'data-eco-page-bootstrap': 'react-router' } },
			],
			['missing attributes', { attributes: undefined }],
			['text', { content: 'window.other = true;' }],
			['groupedBundle', { groupedBundle: { id: 'bundle-1', entryName: 'page-entry' } }],
		])('a different %s changes the key', (_name, overrides) => {
			expect(keyOf(createContentScript(overrides))).not.toBe(keyOf(base));
		});

		it('is stable for duplicate declarations with the same build signature', () => {
			const bundleOptions = { naming: '[name]-[hash].[ext]', external: ['react'] };

			expect(keyOf(createContentScript({ bundleOptions }))).toBe(
				keyOf(createContentScript({ bundleOptions: { ...bundleOptions } })),
			);
		});
	});

	describe("build-wide options are part of a script's identity", () => {
		const filepath = '/app/src/components/counter.script.ts';
		const islandProfile: BundleProfile = {
			integration: 'react',
			id: 'react-island',
			input: { entrypoint: 'src/counter.tsx', groupedEntrypoints: ['src/counter.tsx'] },
		};

		test.each<[string, ScriptBundleOptions, ScriptBundleOptions]>([
			['define', { define: { DEBUG: 'true' } }, { define: { DEBUG: 'false' } }],
			['treeshaking', { treeshaking: true }, { treeshaking: false }],
			['splitting', { splitting: true }, { splitting: false }],
			['excludeAppBuildPlugins', {}, { excludeAppBuildPlugins: ['ecopages-alias-resolver'] }],
			['bundle profile', {}, { profile: islandProfile }],
			[
				'bundle profile integration',
				{ profile: islandProfile },
				{ profile: { ...islandProfile, integration: 'preact' } },
			],
			['bundle profile id', { profile: islandProfile }, { profile: { ...islandProfile, id: 'react-page' } }],
			[
				'bundle profile input',
				{ profile: islandProfile },
				{ profile: { ...islandProfile, input: { entrypoint: 'src/other.tsx' } } },
			],
		])('two declarations of one file that differ only in %s get different keys', (_name, left, right) => {
			expect(keyOf(AssetFactory.createFileScript({ filepath, bundleOptions: left }))).not.toBe(
				keyOf(AssetFactory.createFileScript({ filepath, bundleOptions: right })),
			);
		});

		it('keys one bundle profile the same in every run, from its JSON alone', () => {
			expect(
				keyOf(
					AssetFactory.createFileScript({
						filepath,
						bundleOptions: { profile: JSON.parse(JSON.stringify(islandProfile)) },
					}),
				),
			).toBe(PROFILE_KEY);
		});

		it('does not depend on the order of define entries', () => {
			expect(
				keyOf(AssetFactory.createFileScript({ filepath, bundleOptions: { define: { A: '1', B: '2' } } })),
			).toBe(keyOf(AssetFactory.createFileScript({ filepath, bundleOptions: { define: { B: '2', A: '1' } } })));
		});
	});

	describe('a project moved to another root', () => {
		const declarationsUnder = (rootDir: string) => {
			const member = (file: string) => path.join(rootDir, 'src', file);
			return [
				AssetFactory.createFileScript({ filepath: member('counter.script.ts') }),
				AssetFactory.createFileStylesheet({ filepath: member('site.css') }),
				createContentStylesheet({ processingOrigin: member('pages/about.html.css') }),
				AssetFactory.createNodeModuleScript({
					importPath: path.join(rootDir, 'node_modules/radiant/hydrator.js'),
				}),
				createContentScript({ content: 'window.theme = true;' }),
				AssetFactory.createFileScript({
					filepath: member('counter.script.ts'),
					name: 'lazy-counter',
					bundle: true,
					groupedBundle: { id: APP_BROWSER_CLIENT_BUNDLE_ID, entryName: 'lazy-counter' },
				}),
				AssetFactory.createFileStylesheet({
					filepath: path.join(
						rootDir,
						'node_modules/.pnpm/some-lib@1.0.0/node_modules/some-lib/css/style.css',
					),
					fromPackage: 'some-lib/css/style.css',
				}),
			];
		};

		it('keeps every dependency key', () => {
			const before = declarationsUnder('/builds/one/app').map((dependency) =>
				keyOf(dependency, '/builds/one/app'),
			);
			const after = declarationsUnder('/srv/two/app').map((dependency) => keyOf(dependency, '/srv/two/app'));

			expect(after).toEqual(before);
		});

		it('keys a package stylesheet by its source key, wherever the package is installed, one key per version', () => {
			const stylesheet = (version: string, filepath?: string) =>
				AssetFactory.createFileStylesheet({
					sourceKey: `package:some-lib@${version}/css/style.css`,
					...(filepath ? { filepath } : {}),
					fromPackage: `some-lib@${version}/css/style.css`,
				});

			expect(keyOf(stylesheet('1.0.0', '/app/node_modules/some-lib/css/style.css'))).toBe(
				keyOf(stylesheet('1.0.0')),
			);
			expect(keyOf(stylesheet('1.0.0'))).not.toBe(keyOf(stylesheet('2.0.0')));
		});

		it('keys a node-module script by package path, whatever the store layout of the install', () => {
			const installed = (layout: string[]) => {
				const root = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-node-module-key-')));
				temporaryRoots.push(root);
				const packageDir = path.join(root, ...layout);
				mkdirSync(packageDir, { recursive: true });
				writeFileSync(
					path.join(packageDir, 'package.json'),
					JSON.stringify({ name: 'radiant', version: '0.6.0' }),
				);
				writeFileSync(path.join(packageDir, 'hydrator.js'), 'export {};');
				const script = AssetFactory.createNodeModuleScript({
					importPath: path.join(packageDir, 'hydrator.js'),
				});
				return keyOf(script, root);
			};

			expect(installed(['node_modules', '.pnpm', 'radiant@0.6.0_x', 'node_modules', 'radiant'])).toBe(
				installed(['node_modules', 'radiant']),
			);
		});

		it('keys a node-module script declared by a path under the root as the build does, reading no file at a sealed start', () => {
			const root = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-node-module-project-key-')));
			temporaryRoots.push(root);
			writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'app', version: '1.0.0' }));
			mkdirSync(path.join(root, 'src/vendor'), { recursive: true });
			writeFileSync(path.join(root, 'src/vendor/widget.js'), 'export {};');
			const script = AssetFactory.createNodeModuleScript({ importPath: path.join(root, 'src/vendor/widget.js') });
			const started = new SourceKeys(root);
			started.seal({ declared: {}, paths: {} });
			const reads = (['exists', 'readFileSync', 'realpath'] as const).map((method) =>
				vi.spyOn(fileSystem, method),
			);

			const startedKey = getAssetDependencyKey(script, started);
			const sourceReads = reads
				.flatMap((spy) => spy.mock.calls.map(([file]) => file))
				.filter((file) => file.startsWith(`${root}/src`));

			expect(sourceReads).toEqual([]);
			expect(startedKey).toBe(keyOf(script, root));
		});

		it('keys a node-module script of a workspace package at a standalone start as the build keyed its TypeScript source', () => {
			const base = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-node-module-compiled-key-')));
			temporaryRoots.push(base);
			const writePackage = (packageDir: string, file: string) => {
				mkdirSync(path.join(packageDir, 'src'), { recursive: true });
				writeFileSync(
					path.join(packageDir, 'package.json'),
					JSON.stringify({ name: '@acme/radiant', version: '1.0.0' }),
				);
				writeFileSync(path.join(packageDir, 'src', file), 'export {};');
			};
			const workspaceDir = path.join(base, 'packages', 'radiant');
			writePackage(workspaceDir, 'hydrator.ts');
			const buildRoot = path.join(base, 'apps', 'site');
			mkdirSync(buildRoot, { recursive: true });
			const startRoot = path.join(base, 'deploy', 'site');
			const copiedDir = path.join(startRoot, 'dist', 'server', 'node_modules', '@acme', 'radiant');
			writePackage(copiedDir, 'hydrator.js');
			const started = new SourceKeys(startRoot);
			started.seal({
				declared: {},
				paths: {},
				compiled: {
					'package:@acme/radiant@1.0.0/src/hydrator.js': 'package:@acme/radiant@1.0.0/src/hydrator.ts',
				},
			});

			const built = keyOf(
				AssetFactory.createNodeModuleScript({ importPath: path.join(workspaceDir, 'src', 'hydrator.ts') }),
				buildRoot,
			);
			const startedKey = getAssetDependencyKey(
				AssetFactory.createNodeModuleScript({ importPath: path.join(copiedDir, 'src', 'hydrator.js') }),
				started,
			);

			expect(startedKey).toBe(built);
		});

		it('keys a file script of a linked package by its package, when the app moves to another depth and the package stays', () => {
			const base = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-workspace-key-')));
			temporaryRoots.push(base);
			const packageDir = path.join(base, 'packages', 'ui');
			mkdirSync(path.join(packageDir, 'src'), { recursive: true });
			writeFileSync(
				path.join(packageDir, 'package.json'),
				JSON.stringify({ name: '@acme/ui', version: '1.0.0' }),
			);
			const keysAt = (rootDir: string) => {
				mkdirSync(rootDir, { recursive: true });
				return [
					AssetFactory.createFileScript({ filepath: path.join(packageDir, 'src/island.script.ts') }),
					createContentStylesheet({ processingOrigin: path.join(packageDir, 'src/card.css') }),
					AssetFactory.createFileScript({
						filepath: path.join(rootDir, 'src/app.script.ts'),
						bundledSourceFilepaths: [path.join(packageDir, 'src/island.script.ts')],
					}),
				].map((dependency) => keyOf(dependency, rootDir));
			};

			expect(keysAt(path.join(base, 'deploy', 'a', 'b', 'site'))).toEqual(
				keysAt(path.join(base, 'apps', 'site')),
			);
		});

		it('still tells two files of the same project apart', () => {
			expect(keyOf(AssetFactory.createFileScript({ filepath: '/app/src/a.ts' }))).not.toBe(
				keyOf(AssetFactory.createFileScript({ filepath: '/app/src/b.ts' })),
			);
		});
	});

	describe('getDeclaredDependencyKey', () => {
		const declared = createContentScript();

		it('keys a declaration the same after the app-wide build assigns its bundle', () => {
			expect(
				getDeclaredDependencyKey(
					{ ...declared, bundle: true, groupedBundle: { id: 'app-browser-client', entryName: 'client-1' } },
					new SourceKeys(ROOT),
				),
			).toBe(getDeclaredDependencyKey(declared, new SourceKeys(ROOT)));
		});

		it('keeps declarations with different build options apart', () => {
			expect(getDeclaredDependencyKey(declared, new SourceKeys(ROOT))).not.toBe(
				getDeclaredDependencyKey({ ...declared, bundleOptions: { minify: false } }, new SourceKeys(ROOT)),
			);
		});
	});
});
