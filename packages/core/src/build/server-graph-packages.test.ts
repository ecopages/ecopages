import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { collectServerGraphBundlePackages } from './server-graph-packages.ts';

const roots: string[] = [];

afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('collectServerGraphBundlePackages', () => {
	it('lists core and the packages the config module and the files it imports use, not their relative imports', () => {
		const root = path.fromNative(mkdtempSync(path.join(tmpdir(), 'server-graph-packages-')));
		roots.push(root);
		const configPath = path.join(root, 'eco.config.ts');
		const helperPath = path.join(root, 'config-helper.ts');
		writeFileSync(
			configPath,
			"import { defineConfig } from '@ecopages/core/config';\nimport { kitajsPlugin } from '@ecopages/kitajs';\nimport nodePath from 'node:path';\nimport { helper } from './config-helper.ts';\nexport default defineConfig({});\n",
		);
		writeFileSync(
			helperPath,
			"export { postcssProcessorPlugin as helper } from '@ecopages/postcss-processor/plugin';\n",
		);
		const appConfig = { absolutePaths: { configModuleFiles: [helperPath] } } as unknown as EcoPagesAppConfig;

		expect(collectServerGraphBundlePackages(appConfig, configPath).sort()).toEqual([
			'@ecopages/core',
			'@ecopages/kitajs',
			'@ecopages/postcss-processor',
		]);
	});
});
