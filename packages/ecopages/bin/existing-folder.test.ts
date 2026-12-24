import { createPath } from '@ecopages/file-system/path';
import { describe, expect, it } from 'vitest';
import { nearestExistingFolder } from './existing-folder.js';

describe('nearestExistingFolder', () => {
	const { dirname } = createPath('win32');
	const hostWith = (...folders: string[]) => ({ dirname, isDirectory: (dir: string) => folders.includes(dir) });

	it('finds the nearest folder above a path', () => {
		expect(nearestExistingFolder('C:/work/group/app', hostWith('C:/', 'C:/work'))).toBe('C:/work');
	});

	it.each([
		['Z:/group', 'Z:/'],
		['//server/share/group', '//server/share/'],
	])('stops at the missing root of %s and names it', (dir, root) => {
		expect(() => nearestExistingFolder(dir, hostWith())).toThrow(`Cannot create ${dir}: ${root} does not exist.`);
	});
});
