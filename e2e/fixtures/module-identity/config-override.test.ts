import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { copyFixtureApp } from '../../../packages/core/__fixtures__/app/copy-fixture-app.ts';

const cliPath = fileURLToPath(new URL('../../../packages/ecopages/bin/cli.js', import.meta.url));
const hasBun = spawnSync('bun', ['--version']).status === 0;

/**
 * Turns the fixture into an app whose config is `site.config.ts`, with no `eco.config.ts`, and which imports a
 * project file without an extension, as the template configs do.
 */
function createSiteConfigApp(): string {
	const appDir = copyFixtureApp(import.meta.dirname);
	const config = readFileSync(path.join(appDir, 'eco.config.ts'), 'utf8')
		.replace(
			"import { kitajsPlugin } from '@ecopages/kitajs';",
			"import { kitajsPlugin } from '@ecopages/kitajs';\nimport { SITE_ORIGIN } from './src/lib/site-origin';",
		)
		.replace("baseUrl: process.env.ECOPAGES_BASE_URL ?? 'http://localhost:4623'", 'baseUrl: SITE_ORIGIN');
	writeFileSync(path.join(appDir, 'site.config.ts'), config);
	writeFileSync(path.join(appDir, 'src/lib/site-origin.ts'), "export const SITE_ORIGIN = 'http://localhost:4623';\n");
	rmSync(path.join(appDir, 'eco.config.ts'));
	return appDir;
}

function build(appDir: string, runtime: 'node' | 'bun', extraArgs: string[] = []) {
	return spawnSync(process.execPath, [cliPath, 'build', '--runtime', runtime, ...extraArgs], {
		cwd: appDir,
		env: { ...process.env, VITEST: '', NODE_ENV: 'production', ECOPAGES_CONFIG_FILE: '' },
		encoding: 'utf8',
		timeout: 180_000,
	});
}

describe('ecopages build with a config other than eco.config.ts', () => {
	const appDirs: string[] = [];

	afterEach(() => {
		for (const appDir of appDirs.splice(0)) rmSync(appDir, { recursive: true, force: true });
	});

	const runtimes = (hasBun ? ['node', 'bun'] : ['node']) as Array<'node' | 'bun'>;

	it.each(runtimes)('builds the graph from --config <file> on %s', { timeout: 200_000 }, (runtime) => {
		const appDir = createSiteConfigApp();
		appDirs.push(appDir);

		const result = build(appDir, runtime, ['--config', 'site.config.ts']);

		expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
		expect(existsSync(path.join(appDir, 'dist/server/manifest.json'))).toBe(true);
		expect(readFileSync(path.join(appDir, 'dist/server/eco.config.mjs'), 'utf8')).toMatch(/site-origin-[^"]+\.mjs/);
	});

	it.each(runtimes)('builds the graph from createApp({ configFile }) on %s', { timeout: 200_000 }, (runtime) => {
		const appDir = createSiteConfigApp();
		appDirs.push(appDir);
		const appEntry = path.join(appDir, 'app.ts');
		writeFileSync(
			appEntry,
			readFileSync(appEntry, 'utf8').replace(
				'await createApp()',
				"await createApp({ configFile: 'site.config.ts' })",
			),
		);

		const result = build(appDir, runtime);

		expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
		expect(existsSync(path.join(appDir, 'dist/server/manifest.json'))).toBe(true);
		expect(readFileSync(path.join(appDir, 'dist/server/eco.config.mjs'), 'utf8')).toMatch(/site-origin-[^"]+\.mjs/);
	});
});
