import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { describe, it, onTestFinished } from 'vitest';
import { eco } from '../../eco/eco.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { createViewReference } from './view-reference.ts';
import { resolveStaticView } from './resolve-static-view.ts';

describe('resolveStaticView', () => {
	const importedPaths: string[] = [];
	const rootDir = path.resolve('/app');
	const appConfig = {
		rootDir,
		appRuntime: {
			moduleLoader: {
				importModule: async (filePath: string) => {
					importedPaths.push(filePath);
					return { default: { name: 'loaded' } };
				},
			},
		},
	} as unknown as EcoPagesAppConfig;

	it('loads an imported view, named relative to the app root, through the app module loader', async () => {
		const filePath = path.join(rootDir, 'src', 'views', 'post.kita.tsx');
		const loader = resolveStaticView(appConfig, createViewReference('src/views/post.kita.tsx', 'kitajs'));
		assert.equal(loader.filePath, filePath);
		await loader();
		assert.deepEqual(importedPaths, [filePath]);
	});

	it('loads an imported view of a linked package, named by its package, from the package the app installs', () => {
		const workspace = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-static-view-'))));
		onTestFinished(() => rmSync(workspace, { recursive: true, force: true }));
		const root = path.join(workspace, 'apps', 'site');
		const packageDir = path.join(workspace, 'packages', 'ui');
		mkdirSync(path.join(root, 'node_modules', '@acme'), { recursive: true });
		mkdirSync(packageDir, { recursive: true });
		writeFileSync(path.join(packageDir, 'package.json'), JSON.stringify({ name: '@acme/ui', version: '1.0.0' }));
		symlinkSync(packageDir, path.join(root, 'node_modules', '@acme', 'ui'), 'junction');

		const loader = resolveStaticView(
			{ ...appConfig, rootDir: root } as EcoPagesAppConfig,
			createViewReference('package:@acme/ui@1.0.0/src/post.kita.tsx', 'kitajs'),
		);

		assert.equal(loader.filePath, path.join(packageDir, 'src', 'post.kita.tsx'));
	});

	it('keeps a view loader and records identity.file from an eco.page component', async () => {
		const existingLoader = async () => ({ default: eco.page({ render: () => 'ok' }) });
		assert.equal(resolveStaticView(appConfig, existingLoader), existingLoader);

		const view = eco.page({ render: () => 'ok' });
		view.config = {
			identity: { id: 'inline', file: 'src/views/inline.kita.tsx', integration: 'kitajs' },
		};
		const loader = resolveStaticView(appConfig, view);
		assert.equal(loader.filePath, path.join(rootDir, 'src', 'views', 'inline.kita.tsx'));
		assert.equal((await loader()).default, view);
	});

	it('rejects string and URL view paths', () => {
		assert.throws(
			() => resolveStaticView(appConfig, './src/views/post.kita' as never),
			/String and URL view paths are removed/,
		);
		assert.throws(
			() => resolveStaticView(appConfig, new URL('file:///app/src/views/post.kita') as never),
			/String and URL view paths are removed/,
		);
	});
});
