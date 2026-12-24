import * as fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { expect, it } from 'vitest';
import { spawnPackageManager } from './package-manager.js';

it('runs the package manager in a folder whose name a shell would split', async () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-package-manager-'));
	const project = path.join(root, 'my app & more');
	fs.mkdirSync(project);
	fs.writeFileSync(
		path.join(project, 'package.json'),
		JSON.stringify({ scripts: { dev: `node -e "require('node:fs').writeFileSync('ran.txt', '')"` } }),
	);
	try {
		const child = spawnPackageManager('npm', ['run', 'dev'], project);
		const exitCode = await new Promise((resolve, reject) => child.on('error', reject).on('exit', resolve));

		expect(exitCode).toBe(0);
		expect(fs.existsSync(path.join(project, 'ran.txt'))).toBe(true);
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
});
