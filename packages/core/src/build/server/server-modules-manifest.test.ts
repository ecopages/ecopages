import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { finalizeEcoPagesConfig } from '../../config/assembly/finalize-config.ts';
import {
	collectEmittedTemplates,
	productionModuleKey,
	readProductionServerTemplates,
	requireProductionServerModules,
	writeProductionServerModulesManifest,
} from './server-modules-manifest.ts';
import { SourceKeys } from '../../utils/source-key.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';

describe('productionModuleKey', () => {
	const keys = new SourceKeys('/deploy');

	it('keys a file under the root by its root-relative path', () => {
		expect(productionModuleKey(keys, '/deploy/src/pages/lit.lit.tsx')).toBe('src/pages/lit.lit.tsx');
	});

	it('keys a root-relative path, as emitted modules name their sources', () => {
		expect(productionModuleKey(keys, 'src/pages/hello.script.ts')).toBe('src/pages/hello.script.ts');
	});

	it('drops the query of a module path', () => {
		expect(productionModuleKey(keys, '/deploy/src/pages/hello.script.ts?v=1')).toBe('src/pages/hello.script.ts');
	});

	it('has no key for a path of the build machine, so a suffix never matches', () => {
		expect(productionModuleKey(keys, '/build-machine/app/src/pages/hello.script.ts')).toBeUndefined();
	});
});

describe('server-modules.json', () => {
	function createRoot(): string {
		const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-server-modules-')));
		onTestFinished(() => rmSync(rootDir, { recursive: true, force: true }));
		return rootDir;
	}

	it('records its format version and the templates the build emitted, which a start reads', () => {
		const rootDir = createRoot();
		const outdir = path.join(rootDir, 'dist/server');
		writeProductionServerModulesManifest({
			outdir,
			modules: { 'src/pages/index.tsx': 'index.mjs', 'src/shell/frame.tsx': 'frame.mjs' },
			templates: { html: { filePath: 'src/includes/html.tsx', sourceKey: 'src/shell/frame.tsx' } },
		});

		expect(JSON.parse(readFileSync(path.join(outdir, 'server-modules.json'), 'utf8'))).toMatchObject({
			version: 4,
		});
		expect(readProductionServerTemplates(outdir)).toEqual({
			html: { filePath: 'src/includes/html.tsx', sourceKey: 'src/shell/frame.tsx' },
		});
	});

	it('records no template for a candidate with no file, wherever its folder is', () => {
		const rootDir = createRoot();
		const outside = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-no-includes-')));
		onTestFinished(() => rmSync(outside, { recursive: true, force: true }));
		const appConfig = {
			rootDir,
			absolutePaths: {
				htmlTemplatePath: path.join(outside, 'html.tsx'),
				errorPageTemplatePaths: { 404: path.join(rootDir, 'src/pages/404.html') },
			},
			appRuntime: { sourceKeys: new SourceKeys(rootDir) },
		} as unknown as EcoPagesAppConfig;

		expect(collectEmittedTemplates(appConfig, { 'src/pages/index.html': 'index-html.json' })).toEqual({});
	});

	it.each([
		['an earlier version', { modules: { 'src/pages/index.tsx': 'index.mjs' } }],
		['a version that recorded no templates', { version: 2, modules: { 'src/pages/index.tsx': 'index.mjs' } }],
		['a later version', { version: 5, modules: { 'src/pages/index.tsx': 'index.mjs' } }],
	])('reads a file %s wrote as no record, so config loading and dev go on', (_writer, payload) => {
		const rootDir = createRoot();
		mkdirSync(path.join(rootDir, 'dist/server'), { recursive: true });
		writeFileSync(path.join(rootDir, 'dist/server/server-modules.json'), JSON.stringify(payload));

		expect(readProductionServerTemplates(path.join(rootDir, 'dist/server'))).toBeUndefined();
	});

	it.each([
		['no templates', { version: 4, modules: {} }],
		['a template that is a path alone', { version: 4, modules: {}, templates: { html: 'src/includes/html.tsx' } }],
		[
			'a template with no source key',
			{ version: 4, modules: {}, templates: { html: { filePath: 'src/includes/html.tsx' } } },
		],
	])('takes a format 4 file with %s as no record, and fails a production start on it', async (_case, payload) => {
		const rootDir = createRoot();
		mkdirSync(path.join(rootDir, 'dist/server'), { recursive: true });
		writeFileSync(path.join(rootDir, 'dist/server/server-modules.json'), JSON.stringify(payload));
		const appConfig = await finalizeEcoPagesConfig({ rootDir });

		expect(readProductionServerTemplates(path.join(rootDir, 'dist/server'))).toBeUndefined();
		expect(() => requireProductionServerModules(appConfig)).toThrow(
			'dist/server/server-modules.json is invalid: format 4 records each emitted template by name, with its path and source key. Run `ecopages build` again.',
		);
	});

	it.each([
		['an earlier version', { modules: {} }, 'format 1'],
		['a version that recorded no templates', { version: 2, modules: {} }, 'format 2'],
		['a build without partial assets', { version: 3, modules: {}, templates: {} }, 'format 3'],
		['a later version', { version: 5, modules: {} }, 'format 5'],
	])('fails a production start on a file %s wrote, asking for a new build', async (_writer, payload, format) => {
		const rootDir = createRoot();
		mkdirSync(path.join(rootDir, 'dist/server'), { recursive: true });
		writeFileSync(path.join(rootDir, 'dist/server/server-modules.json'), JSON.stringify(payload));
		const appConfig = await finalizeEcoPagesConfig({ rootDir });

		expect(() => requireProductionServerModules(appConfig)).toThrow(
			`dist/server/server-modules.json was written by another version of Ecopages (${format}; this version reads format 4). Run \`ecopages build\` again.`,
		);
	});
});
