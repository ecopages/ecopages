import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveSourceKey, toSourceKey } from './source-key.ts';

const roots: string[] = [];

afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function write(file: string, content = ''): string {
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, content);
	return file;
}

/** A workspace whose app at `<base>/apps/site` links the named package `<base>/packages/ui`. */
function workspace(base = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-source-key-'))))) {
	roots.push(base);
	const rootDir = path.join(base, 'apps', 'site');
	const packageDir = path.join(base, 'packages', 'ui');
	write(path.join(packageDir, 'package.json'), JSON.stringify({ name: '@acme/ui', version: '1.2.0' }));
	mkdirSync(path.join(rootDir, 'node_modules', '@acme'), { recursive: true });
	symlinkSync(
		path.relative(path.join(rootDir, 'node_modules', '@acme'), packageDir),
		path.join(rootDir, 'node_modules', '@acme', 'ui'),
	);
	return { base, rootDir, packageDir };
}

describe('toSourceKey', () => {
	it('keys a file inside the app root by its path relative to the root', () => {
		const { rootDir } = workspace();

		expect(toSourceKey(rootDir, path.join(rootDir, 'src/pages/index.tsx'))).toBe('src/pages/index.tsx');
		expect(toSourceKey(rootDir, 'src/pages/index.tsx')).toBe('src/pages/index.tsx');
	});

	it('keys a file outside the app root by its package, whatever folder holds the package', () => {
		const { rootDir, packageDir } = workspace();
		const file = write(path.join(packageDir, 'src/button.ts'));

		expect(toSourceKey(rootDir, file)).toBe('package:@acme/ui@1.2.0/src/button.ts');
	});

	it('keys a file the same through the node_modules link of a linked package as by its real path', () => {
		const { rootDir, packageDir } = workspace();
		write(path.join(packageDir, 'src/button.ts'));

		expect(toSourceKey(rootDir, path.join(rootDir, 'node_modules/@acme/ui/src/button.ts'))).toBe(
			'package:@acme/ui@1.2.0/src/button.ts',
		);
	});

	it('keys a package copied into a node_modules store inside the app root by its package', () => {
		const { rootDir } = workspace();
		const storeDir = path.join(rootDir, 'node_modules/.pnpm/@acme+kit@2.0.0/node_modules/@acme/kit');
		write(path.join(storeDir, 'package.json'), JSON.stringify({ name: '@acme/kit', version: '2.0.0' }));
		const file = write(path.join(storeDir, 'src/card.ts'));

		expect(toSourceKey(rootDir, file)).toBe('package:@acme/kit@2.0.0/src/card.ts');
	});

	it('keys a file inside the real path of a symlinked app root by its path relative to the root', () => {
		const { base, rootDir } = workspace();
		const linkedRoot = path.join(base, 'linked-site');
		symlinkSync(rootDir, linkedRoot);

		expect(toSourceKey(linkedRoot, path.join(rootDir, 'src/app.ts'))).toBe('src/app.ts');
	});

	it('keys a file reached through a symlink to the app root by its path relative to the real root', () => {
		const { base, rootDir } = workspace();
		const linkedRoot = path.join(base, 'linked-site');
		symlinkSync(rootDir, linkedRoot);
		write(path.join(rootDir, 'src/app.ts'));

		expect(toSourceKey(rootDir, path.join(linkedRoot, 'src/app.ts'))).toBe('src/app.ts');
	});

	it('fails for a file outside the app root and outside any named package, naming both', () => {
		const { base, rootDir } = workspace();
		const stray = write(path.join(base, 'shared/util.ts'));

		expect(() => toSourceKey(rootDir, stray)).toThrow(
			`${stray} is outside the app root ${rootDir} and outside any package with a name`,
		);
	});
});

describe('resolveSourceKey', () => {
	it('resolves a root-relative key against the app root', () => {
		const { rootDir } = workspace();

		expect(resolveSourceKey(rootDir, 'src/pages/index.tsx')).toBe(path.join(rootDir, 'src/pages/index.tsx'));
	});

	it('resolves a package key to the package the app installs, wherever the workspace was moved', () => {
		const first = workspace();
		const key = toSourceKey(first.rootDir, write(path.join(first.packageDir, 'src/button.ts')));
		const deeper = path.join(
			path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-source-key-')))),
			'a',
			'b',
		);
		const moved = workspace(deeper);
		roots.push(path.dirname(path.dirname(deeper)));
		write(path.join(moved.packageDir, 'src/button.ts'));

		expect(resolveSourceKey(moved.rootDir, key)).toBe(path.join(moved.packageDir, 'src/button.ts'));
		expect(toSourceKey(moved.rootDir, path.join(moved.packageDir, 'src/button.ts'))).toBe(key);
	});
});
