import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { copyFixtureApp } from '../../../packages/core/__fixtures__/app/copy-fixture-app.ts';
import { DEVELOPMENT_UPDATE_CODE, HEAD_MERGE_CODE, readBrowserOutput } from '../../utils/browser-build-output.ts';

const cliPath = fileURLToPath(new URL('../../../packages/ecopages/bin/cli.js', import.meta.url));

describe('A production build of a React Page without a router', () => {
	let appDir: string;

	beforeAll(() => {
		appDir = copyFixtureApp(import.meta.dirname);
		const built = spawnSync(process.execPath, [cliPath, 'build', '--runtime', 'node'], {
			cwd: appDir,
			env: { ...process.env, VITEST: '', NODE_ENV: 'production' },
			encoding: 'utf8',
			timeout: 240_000,
		});
		expect(built.status, `${built.stdout}\n${built.stderr}`).toBe(0);
	}, 300_000);

	afterAll(() => {
		rmSync(appDir, { recursive: true, force: true });
	});

	it('ships no development update code and no head merge in its browser output', () => {
		const browserFiles = readBrowserOutput(path.join(appDir, 'dist', 'client'));

		expect(browserFiles.some(({ file }) => file === 'index.html')).toBe(true);
		for (const { file, text } of browserFiles) {
			expect(text, file).not.toMatch(DEVELOPMENT_UPDATE_CODE);
			expect(text, file).not.toMatch(HEAD_MERGE_CODE);
		}
	});
});
