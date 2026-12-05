import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { describe, it, onTestFinished } from 'vitest';
import {
	collectViewIntegrations,
	createViewReference,
	findViewOwner,
	isExemptFromViewReference,
	isViewReference,
	viewExtensionFilter,
	viewReferenceModuleSource,
} from './view-reference.ts';

describe('view references', () => {
	it('returns the same object for two imports of one file', () => {
		const filePath = path.resolve('/tmp/shared-view.kita.tsx');
		const first = createViewReference(filePath, 'kitajs');
		const second = createViewReference(filePath, 'kitajs');

		assert.equal(first, second);
		assert.equal(isViewReference(first), true);
		assert.equal(first.filePath, filePath);
		assert.equal(first.config.identity.integration, 'kitajs');
	});

	it('does not treat a loaded component as a view reference', () => {
		assert.equal(isViewReference({ config: { identity: { file: '/tmp/view.kita.tsx' } } }), false);
		assert.equal(
			isViewReference(() => '<p></p>'),
			false,
		);
	});

	it('adds the html-pages Integration when none claims .html', () => {
		const integrations = collectViewIntegrations([{ name: 'kitajs', extensions: ['.kita.tsx'] }]);
		assert.deepEqual(
			integrations.map((integration) => integration.name),
			['kitajs', 'html-pages'],
		);
		assert.equal(findViewOwner(integrations, '/app/src/views/page.kita.tsx')?.name, 'kitajs');
		assert.equal(findViewOwner(integrations, '/app/src/pages/404.html')?.name, 'html-pages');
	});

	it('owns a view wherever it lives, in node_modules too, and no unmatched file', () => {
		const integrations = collectViewIntegrations([{ name: 'kitajs', extensions: ['.kita.tsx'] }]);
		assert.equal(findViewOwner(integrations, '/app/node_modules/@acme/ui/button.kita.tsx')?.name, 'kitajs');
		assert.equal(findViewOwner(integrations, '/packages/ui/src/post.kita.tsx')?.name, 'kitajs');
		assert.equal(findViewOwner(integrations, '/app/src/handlers/api.ts'), undefined);
	});

	it('does not rewrite the server entry or the config, and rewrites a view outside the app root', () => {
		const entryPath = '/app/app.ts';

		assert.equal(isExemptFromViewReference(entryPath, { entryPath }), true);
		assert.equal(isExemptFromViewReference('/app/eco.config.ts'), true);
		assert.equal(isExemptFromViewReference('/app/src/views/post.kita.tsx', { entryPath }), false);
		assert.equal(isExemptFromViewReference('/packages/ui/src/post.kita.tsx', { entryPath }), false);
		assert.equal(isExemptFromViewReference('/app/node_modules/@acme/ui/post.kita.tsx', { entryPath }), false);
	});

	it('writes a module that constructs the reference for the file relative to the app root', () => {
		const filePath = '/app/src/views/post.kita.tsx';
		const source = viewReferenceModuleSource(filePath, 'kitajs', '/app');
		assert.match(source, /createViewReference\("src\/views\/post\.kita\.tsx", "kitajs"\)/);
		assert.match(source, /@ecopages\/core\/view-reference/);
		assert.equal(viewExtensionFilter(['.kita.tsx', '.html']).test('/app/src/views/post.kita.tsx'), true);
		assert.equal(viewExtensionFilter(['.kita.tsx']).test('/app/src/views/post.tsx'), false);
	});

	it('names a view of a linked package outside the app root by its package', () => {
		const workspace = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-view-package-'))));
		onTestFinished(() => rmSync(workspace, { recursive: true, force: true }));
		const packageDir = path.join(workspace, 'packages', 'ui');
		mkdirSync(path.join(packageDir, 'src'), { recursive: true });
		writeFileSync(path.join(packageDir, 'package.json'), JSON.stringify({ name: '@acme/ui', version: '1.0.0' }));
		const view = path.join(packageDir, 'src', 'post.kita.tsx');

		const source = viewReferenceModuleSource(view, 'kitajs', path.join(workspace, 'apps', 'site'));

		assert.match(source, /createViewReference\("package:@acme\/ui@1\.0\.0\/src\/post\.kita\.tsx", "kitajs"\)/);
	});
});
