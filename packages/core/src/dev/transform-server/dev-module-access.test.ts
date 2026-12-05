import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it } from 'vitest';
import { DevModuleAccess } from './dev-module-access.ts';

describe('DevModuleAccess', () => {
	const roots: string[] = [];
	afterEach(() => {
		for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
	});

	it('reads the real path of srcDir again once a srcDir that did not exist is created', () => {
		const root = path.fromNative(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dev-module-access-'))));
		roots.push(root);
		fs.mkdirSync(path.join(root, 'real'));
		fs.symlinkSync(path.join(root, 'real'), path.join(root, 'linked'), 'dir');
		const access = new DevModuleAccess({ srcDir: path.join(root, 'linked/src'), workspaceRoot: root });
		const realFile = path.join(root, 'real/src/page.ts');

		expect(access.srcRelativePath(realFile)).toBeUndefined();
		fs.mkdirSync(path.join(root, 'real/src'));
		fs.writeFileSync(realFile, 'export const page = 1;\n');

		expect(access.srcRelativePath(realFile)).toBe('page.ts');
		expect(access.authorize(realFile)).toBe(realFile);
	});
});
