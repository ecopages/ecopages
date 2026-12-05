import {
	mkdirSync,
	mkdtempSync,
	realpathSync,
	renameSync,
	rmSync,
	symlinkSync,
	unlinkSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it } from 'vitest';
import { getAssetDependencyKey } from '../assets/asset-processing-service/asset-dependency-keys.ts';
import type { FileStylesheetAsset } from '../assets/asset-processing-service/assets.types.ts';
import { collectComponentDependencies } from '../route-renderer/page-loading/component-dependency-collection.ts';
import { ComponentDeclarationStore } from '../route-renderer/page-loading/component-declarations.ts';
import { bindComponentIdentity } from './component-identity.ts';
import {
	resolveDiscoveredStylesheets,
	resolveDiscoveredWatchFiles,
	resolveInferredStylesheets,
} from './discovered-dependency-paths.ts';
import { eco } from './eco.ts';
import { SourceKeys } from '../utils/source-key.ts';

const roots: string[] = [];

afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tempRoot(): string {
	const root = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-discovered-paths-'))));
	roots.push(root);
	return root;
}

/** Installs `some-lib` at `version` in a pnpm-style store folder of `root`, linked from `node_modules`. */
function installSomeLib(root: string, version: string): string {
	const packageDir = path.join(root, 'node_modules', '.pnpm', `some-lib@${version}`, 'node_modules', 'some-lib');
	mkdirSync(path.join(packageDir, 'css'), { recursive: true });
	writeFileSync(path.join(packageDir, 'package.json'), JSON.stringify({ name: 'some-lib', version }));
	writeFileSync(path.join(packageDir, 'css', 'style.css'), '.some-lib {}');
	symlinkSync(packageDir, path.join(root, 'node_modules', 'some-lib'), 'junction');
	return packageDir;
}

/** A component as the meta transform emits it: every file by its source key, and the package stylesheets listed. */
function badgeComponent(version = '1.0.0') {
	return eco.component(
		bindComponentIdentity(
			{ id: 'badge', file: 'src/components/badge.ts', integration: 'lit' },
			{ render: () => '' },
			{
				components: () => [],
				stylesheets: ['src/components/badge.css', `package:some-lib@${version}/css/style.css`],
				packageStylesheets: [`package:some-lib@${version}/css/style.css`],
				watchFiles: ['src/components/card.ts'],
			},
		),
	);
}

function collectPackageStylesheet(keys: SourceKeys, component: ReturnType<typeof badgeComponent>) {
	const { dependencies } = collectComponentDependencies({
		components: [component],
		integrationName: 'lit',
		declarations: new ComponentDeclarationStore({
			keys,
			resolveLazyScripts: (_dir, scripts) => scripts.join(','),
			errors: { invalidStylesheetEntry: 'style', invalidScriptEntry: 'script', lazyScriptMissingSrc: 'lazy' },
		}),
	});
	const stylesheet = dependencies.find(
		(asset) => asset.kind === 'stylesheet' && 'fromPackage' in asset && asset.fromPackage,
	);
	return { stylesheet: stylesheet as FileStylesheetAsset, key: getAssetDependencyKey(stylesheet!, keys) };
}

describe('resolveDiscoveredStylesheets', () => {
	it('names each stylesheet by its key, with the package path of one a package import named', () => {
		const config = badgeComponent().config;

		expect(resolveDiscoveredStylesheets(config).imported).toEqual([
			{ sourceKey: 'src/components/badge.css' },
			{ sourceKey: 'package:some-lib@1.0.0/css/style.css', fromPackage: 'some-lib@1.0.0/css/style.css' },
		]);
	});

	it('locates the watch files against the app root they are loaded in', () => {
		const root = tempRoot();

		expect(resolveDiscoveredWatchFiles(badgeComponent().config, new SourceKeys(root))).toEqual([
			path.join(root, 'src', 'components', 'card.ts'),
		]);
	});
});

describe('a component of a linked package outside the app root', () => {
	it('locates its stylesheets, a package stylesheet of its own dependencies included, through the folders the build recorded', () => {
		const workspace = tempRoot();
		const root = path.join(workspace, 'apps', 'site');
		const uiDir = path.join(workspace, 'packages', 'ui');
		mkdirSync(path.join(root, 'node_modules', '@acme'), { recursive: true });
		mkdirSync(path.join(uiDir, 'node_modules'), { recursive: true });
		writeFileSync(path.join(uiDir, 'package.json'), JSON.stringify({ name: '@acme/ui', version: '1.0.0' }));
		symlinkSync(uiDir, path.join(root, 'node_modules', '@acme', 'ui'), 'junction');
		const someLib = installSomeLib(uiDir, '1.0.0');
		const config = eco.component(
			bindComponentIdentity(
				{ id: 'card', file: 'package:@acme/ui@1.0.0/src/card.ts', integration: 'lit' },
				{ render: () => '' },
				{
					components: () => [],
					stylesheets: ['package:@acme/ui@1.0.0/src/card.css', 'package:some-lib@1.0.0/css/style.css'],
					packageStylesheets: ['package:some-lib@1.0.0/css/style.css'],
					watchFiles: ['package:@acme/ui@1.0.0/src/util.ts'],
				},
			),
		).config;
		const keys = new SourceKeys(root);
		keys.key(path.join(uiDir, 'src', 'card.ts'));
		keys.key(path.join(someLib, 'css', 'style.css'));

		const { imported } = resolveDiscoveredStylesheets(config);

		expect(imported.map((stylesheet) => keys.locate(stylesheet.sourceKey))).toEqual([
			path.join(uiDir, 'src', 'card.css'),
			path.join(someLib, 'css', 'style.css'),
		]);
		expect(resolveDiscoveredWatchFiles(config, keys)).toEqual([path.join(uiDir, 'src', 'util.ts')]);
	});

	it('locates none of them in a process that never compiled the package', () => {
		const workspace = tempRoot();
		const root = path.join(workspace, 'apps', 'site');
		mkdirSync(root, { recursive: true });
		const config = eco.component(
			bindComponentIdentity(
				{ id: 'card', file: 'package:@acme/ui@1.0.0/src/card.ts', integration: 'lit' },
				{ render: () => '' },
				{
					components: () => [],
					stylesheets: ['package:@acme/ui@1.0.0/src/card.css'],
					watchFiles: ['package:@acme/ui@1.0.0/src/util.ts'],
				},
			),
		).config;
		const keys = new SourceKeys(root);

		expect(resolveInferredStylesheets(config, keys)).toEqual([]);
		expect(resolveDiscoveredWatchFiles(config, keys)).toEqual([]);
	});
});

describe('a component the build keyed by its package', () => {
	it('resolves the stylesheet it declares next to its file in the linked package', () => {
		const workspace = tempRoot();
		const root = path.join(workspace, 'apps', 'site');
		const uiDir = path.join(workspace, 'packages', 'ui');
		mkdirSync(path.join(root, 'node_modules', '@acme'), { recursive: true });
		mkdirSync(path.join(uiDir, 'src'), { recursive: true });
		writeFileSync(path.join(uiDir, 'package.json'), JSON.stringify({ name: '@acme/ui', version: '1.0.0' }));
		symlinkSync(uiDir, path.join(root, 'node_modules', '@acme', 'ui'), 'junction');
		const card = eco.component(
			bindComponentIdentity(
				{ id: 'card', file: 'package:@acme/ui@1.0.0/src/card.ts', integration: 'lit' },
				{ render: () => '', dependencies: { stylesheets: ['./card.css'] } },
			),
		);

		const keys = new SourceKeys(root);
		keys.key(path.join(uiDir, 'src', 'card.ts'));
		const { dependencies } = collectComponentDependencies({
			components: [card],
			integrationName: 'lit',
			declarations: new ComponentDeclarationStore({
				keys,
				resolveLazyScripts: (_dir, scripts) => scripts.join(','),
				errors: { invalidStylesheetEntry: 'style', invalidScriptEntry: 'script', lazyScriptMissingSrc: 'lazy' },
			}),
		});

		expect(dependencies).toEqual([
			expect.objectContaining({ kind: 'stylesheet', sourceKey: 'package:@acme/ui@1.0.0/src/card.css' }),
		]);
		expect(keys.resolve('package:@acme/ui@1.0.0/src/card.css')).toBe(path.join(uiDir, 'src', 'card.css'));
	});
});

describe('a package stylesheet after a dependency version bump', () => {
	it('names the version the build compiled, never the one installed since', () => {
		const root = tempRoot();
		const before = installSomeLib(root, '1.0.0');
		const compiled = new SourceKeys(root);
		const built = compiled.key(path.join(root, 'node_modules', 'some-lib', 'css', 'style.css'));
		unlinkSync(path.join(root, 'node_modules', 'some-lib'));
		renameSync(path.join(root, 'node_modules', '.pnpm', 'some-lib@1.0.0'), path.join(root, 'removed'));
		const after = installSomeLib(root, '2.0.0');
		const restarted = new SourceKeys(root);

		const { stylesheet } = collectPackageStylesheet(restarted, badgeComponent());

		expect(built).toBe('package:some-lib@1.0.0/css/style.css');
		expect(stylesheet).toMatchObject({ sourceKey: built, fromPackage: 'some-lib@1.0.0/css/style.css' });
		expect(stylesheet.filepath).toBeUndefined();
		expect(restarted.locate(built)).toBeUndefined();
		expect(compiled.locate(built)).toBe(path.join(before, 'css', 'style.css'));
		expect(collectPackageStylesheet(restarted, badgeComponent('2.0.0')).key).not.toBe(
			collectPackageStylesheet(restarted, badgeComponent()).key,
		);
		expect(restarted.key(path.join(after, 'css', 'style.css'))).toBe('package:some-lib@2.0.0/css/style.css');
	});
});

describe('a dependency at two versions', () => {
	it('names each by the file the build resolved for its importing module, as two keys', () => {
		const root = tempRoot();
		const install = (dir: string, version: string) => {
			const packageDir = path.join(root, dir, 'node_modules', 'dep');
			mkdirSync(packageDir, { recursive: true });
			writeFileSync(path.join(packageDir, 'package.json'), JSON.stringify({ name: 'dep', version }));
			writeFileSync(path.join(packageDir, 'x.css'), '.dep {}');
			return packageDir;
		};
		const appDep = install('.', '2.0.0');
		const workspaceDep = install(path.join('packages', 'ui'), '1.0.0');
		const page = eco.component(
			bindComponentIdentity(
				{ id: 'page', file: 'src/page.ts', integration: 'lit' },
				{ render: () => '' },
				{
					components: () => [],
					stylesheets: ['package:dep@2.0.0/x.css'],
					plainModuleStylesheets: ['package:dep@1.0.0/x.css'],
					packageStylesheets: ['package:dep@2.0.0/x.css', 'package:dep@1.0.0/x.css'],
				},
			),
		);
		const keys = new SourceKeys(root);
		keys.key(path.join(appDep, 'x.css'));
		keys.key(path.join(workspaceDep, 'x.css'));

		const { dependencies } = collectComponentDependencies({
			components: [page],
			integrationName: 'lit',
			declarations: new ComponentDeclarationStore({
				keys,
				resolveLazyScripts: (_dir, scripts) => scripts.join(','),
				errors: { invalidStylesheetEntry: 'style', invalidScriptEntry: 'script', lazyScriptMissingSrc: 'lazy' },
			}),
		});
		const stylesheets = dependencies as FileStylesheetAsset[];

		expect(stylesheets.map((asset) => [keys.resolve(asset.sourceKey!), asset.fromPackage])).toEqual([
			[path.join(appDep, 'x.css'), 'dep@2.0.0/x.css'],
			[path.join(workspaceDep, 'x.css'), 'dep@1.0.0/x.css'],
		]);
		expect(getAssetDependencyKey(stylesheets[0]!, keys)).not.toBe(getAssetDependencyKey(stylesheets[1]!, keys));
	});
});
