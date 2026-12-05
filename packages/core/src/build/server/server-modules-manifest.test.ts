import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { finalizeEcoPagesConfig } from '../../config/assembly/finalize-config.ts';
import {
	listProductionServerModuleKeysFromDist,
	matchProductionModuleKey,
	requireProductionServerModules,
	writeProductionServerModulesManifest,
} from './server-modules-manifest.ts';

const modules = {
	'src/pages/hello.script.ts': 'hello.mjs',
	'src/pages/lit.lit.tsx': 'lit.mjs',
	'hello.script.ts': 'collision.mjs',
};

describe('matchProductionModuleKey', () => {
	it('returns the root-relative key when the file is under rootDir', () => {
		expect(matchProductionModuleKey('/deploy', '/deploy/src/pages/lit.lit.tsx', modules)).toBe(
			'src/pages/lit.lit.tsx',
		);
	});

	it('matches a root-relative path, as emitted modules name their sources', () => {
		expect(matchProductionModuleKey('/deploy', 'src/pages/hello.script.ts', modules)).toBe(
			'src/pages/hello.script.ts',
		);
	});

	it('does not match a path of the build machine by its suffix', () => {
		expect(
			matchProductionModuleKey('/deploy', '/build-machine/app/src/pages/hello.script.ts', modules),
		).toBeUndefined();
	});

	it('returns undefined when no recorded key matches', () => {
		expect(matchProductionModuleKey('/deploy', '/build-machine/app/src/pages/missing.ts', modules)).toBeUndefined();
	});
});

describe('server-modules.json', () => {
	function createRoot(): string {
		const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-server-modules-')));
		onTestFinished(() => rmSync(rootDir, { recursive: true, force: true }));
		return rootDir;
	}

	it('records its format version, so a start can tell how its keys were made', () => {
		const rootDir = createRoot();
		const outdir = path.join(rootDir, 'dist/server');
		writeProductionServerModulesManifest({ outdir, modules: { 'src/pages/index.tsx': 'index.mjs' } });

		expect(JSON.parse(readFileSync(path.join(outdir, 'server-modules.json'), 'utf8'))).toMatchObject({
			version: 2,
		});
		expect(listProductionServerModuleKeysFromDist(rootDir, 'dist')).toEqual(['src/pages/index.tsx']);
	});

	it.each([
		['an earlier version', { modules: { 'src/pages/index.tsx': 'index.mjs' } }],
		['a later version', { version: 3, modules: { 'src/pages/index.tsx': 'index.mjs' } }],
	])('reads a file %s wrote as no record, so config loading and dev go on', (_writer, payload) => {
		const rootDir = createRoot();
		mkdirSync(path.join(rootDir, 'dist/server'), { recursive: true });
		writeFileSync(path.join(rootDir, 'dist/server/server-modules.json'), JSON.stringify(payload));

		expect(listProductionServerModuleKeysFromDist(rootDir, 'dist')).toBeUndefined();
	});

	it.each([
		['an earlier version', { modules: {} }, 'format 1'],
		['a later version', { version: 3, modules: {} }, 'format 3'],
	])('fails a production start on a file %s wrote, asking for a new build', async (_writer, payload, format) => {
		const rootDir = createRoot();
		mkdirSync(path.join(rootDir, 'dist/server'), { recursive: true });
		writeFileSync(path.join(rootDir, 'dist/server/server-modules.json'), JSON.stringify(payload));
		const appConfig = await finalizeEcoPagesConfig({ rootDir });

		expect(() => requireProductionServerModules(appConfig)).toThrow(
			`dist/server/server-modules.json was written by another version of Ecopages (${format}; this version reads format 2). Run \`ecopages build\` again.`,
		);
	});
});
