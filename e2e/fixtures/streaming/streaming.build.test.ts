import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { path } from '@ecopages/file-system/path';
import { describe, expect, it } from 'vitest';
import { copyFixtureApp } from '../../../packages/core/__fixtures__/app/copy-fixture-app.ts';

const cli = path.resolve(import.meta.dirname, '../../../packages/ecopages/bin/cli.js');

/** The CLI runs no command while `VITEST` is set, so the build clears it. */
describe('a static Page with a failed boundary', () => {
	it('fails ecopages build with an error that names the Page', () => {
		const appDir = copyFixtureApp(import.meta.dirname);
		try {
			const build = spawnSync(
				process.execPath,
				[cli, 'build', '--runtime', 'node', '--config', 'eco.config.broken.ts'],
				{ cwd: appDir, encoding: 'utf8', env: { ...process.env, NODE_ENV: 'production', VITEST: '' } },
			);
			const output = `${build.stdout}${build.stderr}`;

			expect(build.status).not.toBe(0);
			expect(output).toContain(
				'broken/pages/index.stream.ts has a boundary that failed and cannot be retried in the browser: the report data is missing',
			);
		} finally {
			rmSync(appDir, { recursive: true, force: true });
		}
	}, 120_000);
});
