import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createPath, path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it } from 'vitest';
import { isDeniedFile, pathsOnTheWay, reachesDeniedFile } from './denied-files.ts';

describe('pathsOnTheWay', () => {
	it.each([
		['//server/share/app/a.ts', ['//server/share/app', '//server/share/app/a.ts']],
		['//wsl.localhost/Ubuntu/app/a.ts', ['//wsl.localhost/Ubuntu/app', '//wsl.localhost/Ubuntu/app/a.ts']],
		['D:/app/a.ts', ['D:/app', 'D:/app/a.ts']],
	])('starts below the root of the Windows path %s, which holds no link', (file, expected) => {
		expect(pathsOnTheWay(file, createPath('win32'))).toEqual(expected);
	});

	it('starts below the root of a POSIX path', () => {
		expect(pathsOnTheWay('/app/a.ts', createPath('posix'))).toEqual(['/app', '/app/a.ts']);
	});
});

describe('isDeniedFile', () => {
	it.each(['.crt', '.pem', '.key', '.p12', '.pfx', '.cer', '.der', '.PEM', '.Key'])(
		'denies a file named %s, which is all extension',
		(name) => {
			expect(isDeniedFile(`/app/certs/${name}`, '/app')).toBe(true);
		},
	);

	it.each(['pem', 'key', 'monkey', '.keys', '.keyrc', 'key.pem.ts', '.pem.md', '.key/index.ts', '.environment'])(
		'does not deny %s',
		(file) => {
			expect(isDeniedFile(`/app/src/${file}`, '/app')).toBe(false);
		},
	);
});

describe('reachesDeniedFile', () => {
	const roots: string[] = [];
	afterEach(() => {
		for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
	});

	it.each([
		{ name: 'plain.txt', denied: false },
		{ name: 'linked/plain.txt', denied: false },
		{ name: '.env', denied: true },
		{ name: 'linked/.env', denied: true },
		{ name: 'chain.txt', denied: true },
	])('answers $denied for $name', ({ name, denied }) => {
		const root = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'denied-files-'))));
		roots.push(root);
		mkdirSync(path.join(root, 'folder'));
		writeFileSync(path.join(root, 'folder/production'), 'TOKEN=1');
		writeFileSync(path.join(root, 'folder/plain.txt'), 'plain');
		writeFileSync(path.join(root, 'plain.txt'), 'plain');
		symlinkSync(path.join(root, 'folder'), path.join(root, 'linked'), 'junction');
		symlinkSync('production', path.join(root, 'folder/.env'));
		symlinkSync('folder/production', path.join(root, '.env'));
		symlinkSync('.env', path.join(root, 'chain.txt'));
		const file = path.join(root, name);

		expect(reachesDeniedFile(file, path.fromNative(realpathSync(file)), root)).toBe(denied);
	});

	it.each([
		{ name: 'the app', file: 'repo/.git/tree/apps/site/src/a.ts', denied: false },
		{ name: 'a sibling package of the workspace', file: 'repo/.git/tree/packages/ui/a.ts', denied: false },
		{ name: 'a .git folder of the app', file: 'repo/.git/tree/apps/site/.git/config', denied: true },
		{ name: 'the .git folder around the workspace', file: 'repo/.git/config', denied: true },
		{ name: 'an .env file of the app', file: 'repo/.git/tree/apps/site/.env', denied: true },
	])('answers $denied for $name, when the workspace lies in a .git folder', ({ file, denied }) => {
		const root = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'denied-files-git-'))));
		roots.push(root);
		mkdirSync(path.join(root, 'repo/.git/tree/apps/site'), { recursive: true });
		writeFileSync(path.join(root, 'repo/.git/tree/pnpm-workspace.yaml'), '');
		const target = path.join(root, file);

		expect(reachesDeniedFile(target, target, path.join(root, 'repo/.git/tree/apps/site'))).toBe(denied);
	});
});
