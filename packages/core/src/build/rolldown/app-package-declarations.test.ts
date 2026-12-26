import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { onTestFinished, test } from 'vitest';
import { isDeclaredAppPackageImport, isWorkspacePackageImport } from './app-package-declarations.ts';

test('isWorkspacePackageImport detects workspace protocol dependencies', () => {
	const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-workspace-')));
	onTestFinished(() => rmSync(rootDir, { recursive: true, force: true }));
	writeFileSync(
		path.join(rootDir, 'package.json'),
		JSON.stringify({
			dependencies: {
				'@ecopages/core': 'workspace:*',
			},
		}),
		'utf-8',
	);

	assert.equal(isWorkspacePackageImport('@ecopages/core', rootDir), true);
	assert.equal(isWorkspacePackageImport('@ecopages/core/build', rootDir), true);
	assert.equal(isWorkspacePackageImport('react', rootDir), false);
});

test('isDeclaredAppPackageImport detects app-declared dependencies', () => {
	const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-declared-')));
	onTestFinished(() => rmSync(rootDir, { recursive: true, force: true }));
	writeFileSync(
		path.join(rootDir, 'package.json'),
		JSON.stringify({
			dependencies: {
				react: '^18.0.0',
				'@acme/ui': '^1.0.0',
			},
		}),
		'utf-8',
	);

	assert.equal(isDeclaredAppPackageImport('react', rootDir), true);
	assert.equal(isDeclaredAppPackageImport('react/jsx-runtime', rootDir), true);
	assert.equal(isDeclaredAppPackageImport('@acme/ui/button', rootDir), true);
	assert.equal(isDeclaredAppPackageImport('left-pad', rootDir), false);
});

test('isWorkspacePackageImport takes a package linked under any version range, as npm workspaces write it', () => {
	const rootDir = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-npm-workspace-'))));
	onTestFinished(() => rmSync(rootDir, { recursive: true, force: true }));
	const write = (file: string, manifest: object) => {
		mkdirSync(path.dirname(path.join(rootDir, file)), { recursive: true });
		writeFileSync(path.join(rootDir, file), JSON.stringify(manifest), 'utf-8');
	};
	write('app/package.json', { dependencies: { '@acme/shared': '*', installed: '*' } });
	write('packages/shared/package.json', { name: '@acme/shared' });
	write('node_modules/installed/package.json', { name: 'installed' });
	mkdirSync(path.join(rootDir, 'node_modules/@acme'), { recursive: true });
	symlinkSync(path.join(rootDir, 'packages/shared'), path.join(rootDir, 'node_modules/@acme/shared'), 'dir');

	assert.equal(isWorkspacePackageImport('@acme/shared/save', path.join(rootDir, 'app')), true);
	assert.equal(isWorkspacePackageImport('installed', path.join(rootDir, 'app')), false);
});
