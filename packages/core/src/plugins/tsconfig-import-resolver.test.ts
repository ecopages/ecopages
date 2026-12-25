import { mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveProjectModulePath } from './tsconfig-import-resolver.ts';

describe('resolveProjectModulePath of a package import, from an importer named through a link', () => {
	let root: string;
	const write = (file: string, content: string) => fileSystem.write(path.join(root, file), content);

	beforeEach(() => {
		root = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'package-import-'))));
		write(
			'store/dep/package.json',
			'{"name":"dep","imports":{"#nested":"nested","#beside":"beside","#own":"./lib/own.js"}}',
		);
		write('store/dep/lib/own.js', '');
		write('store/dep/node_modules/nested/index.js', '');
		write('store/node_modules/beside/index.js', '');
		fileSystem.ensureDir(path.join(root, 'app/node_modules'));
		symlinkSync(path.join(root, 'store/dep'), path.join(root, 'app/node_modules/dep'), 'junction');
	});
	afterEach(() => rmSync(root, { recursive: true, force: true }));

	it.each([
		['#own', 'store/dep/lib/own.js'],
		['#nested', 'store/dep/node_modules/nested/index.js'],
		['#beside', 'store/node_modules/beside/index.js'],
	])('finds %s at %s', (specifier, expected) => {
		const importer = path.join(root, 'app/node_modules/dep/lib/index.js');

		expect(resolveProjectModulePath(path.join(root, 'app'), importer, specifier)).toBe(path.join(root, expected));
	});
});
