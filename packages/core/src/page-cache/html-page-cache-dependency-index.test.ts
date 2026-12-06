import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { describe, expect, onTestFinished, test } from 'vitest';
import { collectHtmlCacheSourceDependencyPaths } from './html-page-cache-dependency-index.ts';
import { BuildInputDependencyIndex } from '../build/cache/build-input-dependency-index.ts';
import { SourceKeys } from '../utils/source-key.ts';

describe('HTML cache source paths', () => {
	test('the shared index resolves HTML cache keys for registered source paths', () => {
		const index = new BuildInputDependencyIndex();
		index.register({ consumer: 'html-cache', key: '/docs/intro' }, [
			'/app/pages/docs/[...slug].tsx',
			'/app/content/docs/intro.mdx',
		]);

		expect(index.resolveKeys('html-cache', '/app/content/docs/intro.mdx')).toEqual(['/docs/intro']);
		expect(index.resolveKeys('html-cache', '/app/pages/other.tsx')).toEqual([]);
	});

	test('collectHtmlCacheSourceDependencyPaths merges route module, graph, and asset paths', () => {
		const paths = collectHtmlCacheSourceDependencyPaths({
			routeFile: '/app/pages/docs/[...slug].tsx',
			graphDependencyPaths: new Set(['/app/content/docs/intro.mdx']),
			routeModulePaths: ['/app/src/lib/posts.ts'],
			processedAssets: [{ sourceKey: 'src/components/Button.tsx' }],
			keys: new SourceKeys(path.resolve('/app')),
		});

		expect(paths).toEqual(
			expect.arrayContaining([
				path.resolve('/app/pages/docs/[...slug].tsx'),
				path.resolve('/app/content/docs/intro.mdx'),
				path.resolve('/app/src/lib/posts.ts'),
				path.resolve('/app/src/components/Button.tsx'),
			]),
		);
		expect(paths).toHaveLength(4);
	});

	test('names a package file a browser bundle found, so an edit to it evicts the page', () => {
		const workspace = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-html-cache-package-'))));
		onTestFinished(() => rmSync(workspace, { recursive: true, force: true }));
		const rootDir = path.join(workspace, 'apps', 'site');
		const helper = path.join(workspace, 'packages', 'kit', 'src', 'helper.ts');
		mkdirSync(path.dirname(helper), { recursive: true });
		mkdirSync(rootDir, { recursive: true });
		writeFileSync(
			path.join(workspace, 'packages', 'kit', 'package.json'),
			JSON.stringify({ name: 'kit', version: '1.0.0' }),
		);
		writeFileSync(helper, '');
		const keys = new SourceKeys(rootDir);
		const bundled = keys.find(helper)!;

		const paths = collectHtmlCacheSourceDependencyPaths({
			routeFile: path.join(rootDir, 'src/pages/index.tsx'),
			processedAssets: [{ sourceKey: 'src/script.ts', bundledSourceKeys: [bundled] }],
			keys,
		});

		expect(paths).toContain(helper);
	});
});
