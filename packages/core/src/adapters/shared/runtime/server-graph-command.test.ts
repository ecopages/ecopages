import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it } from 'vitest';
import { removeStaleConfigGraphs } from './server-graph-command.ts';

describe('removeStaleConfigGraphs', () => {
	let cacheDir: string | undefined;

	afterEach(() => {
		if (cacheDir) rmSync(path.dirname(cacheDir), { recursive: true, force: true });
		cacheDir = undefined;
	});

	it('removes the folders of builds whose process is gone and keeps those of running builds', () => {
		cacheDir = path.join(path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-config-graphs-'))), 'cache');
		const exited = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], {
			encoding: 'utf8',
		});
		const deadPid = Number(exited.stdout);
		for (const name of [`${process.pid}-running`, `${deadPid}-killed`, 'unnamed']) {
			mkdirSync(path.join(cacheDir, name), { recursive: true });
		}

		removeStaleConfigGraphs(cacheDir);

		expect(readdirSync(cacheDir)).toEqual([`${process.pid}-running`]);
	});

	it('does nothing when no build left a folder', () => {
		cacheDir = path.join(path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-config-graphs-'))), 'cache');

		removeStaleConfigGraphs(cacheDir);

		expect(existsSync(cacheDir)).toBe(false);
	});
});
