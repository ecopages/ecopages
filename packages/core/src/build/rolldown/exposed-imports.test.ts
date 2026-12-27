import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { collectBuildOutputImports } from '../build-graph.ts';
import { assertBuildSucceeded } from '../build-log.ts';
import type { BuildOptions } from '../contracts/build-contracts.ts';
import type { EcoBuildPlugin } from '../contracts/build-types.ts';
import { RolldownBuildAdapter } from './rolldown-build-adapter.ts';

let root: string;

beforeEach(() => {
	root = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-exposed-imports-'))));
});

afterEach(() => {
	rmSync(root, { recursive: true, force: true });
});

function writeFixture(file: string, source: string): string {
	const name = path.join(root, file);
	mkdirSync(path.dirname(name), { recursive: true });
	writeFileSync(name, source);
	return name;
}

function installPackage(name: string, files: Record<string, string>): void {
	writeFixture(`node_modules/${name}/package.json`, JSON.stringify({ name, version: '1.0.0', main: './index.js' }));
	for (const [file, source] of Object.entries(files)) writeFixture(`node_modules/${name}/${file}`, source);
}

const expose = (...specifiers: string[]): EcoBuildPlugin => ({
	name: 'expose',
	setup(build) {
		build.transform({ filter: /entry\.ts$/ }, async () => {
			for (const specifier of specifiers) await build.exposeImport(specifier);
			return undefined;
		});
	},
});

async function build(entry: string, options: Partial<BuildOptions>) {
	const result = await new RolldownBuildAdapter().build({
		environment: 'browser',
		format: 'esm',
		splitting: true,
		root,
		entrypoints: [entry],
		outdir: path.join(root, 'dist'),
		naming: '[name].[ext]',
		writeToDisk: false,
		plugins: [expose('./panel.ts')],
		...options,
	});
	assertBuildSucceeded(result, 'The fixture failed to build');
	return result;
}

/** An entry that loads `panel.ts` with `import()` and shares a module of it statically. */
function writeSharedPanel(): string {
	writeFixture('panel.ts', "export const Panel = 'panel';\nexport const title = 'title';");
	return writeFixture(
		'entry.ts',
		"import { title } from './panel.ts';\nconsole.log(title, () => import('./panel.ts'));",
	);
}

test('an exposed import gets a file of its own, which keeps the names of the exports', async () => {
	const entry = writeSharedPanel();

	const result = await build(entry, { exposedImports: true, minify: true });

	expect(result.exposedImports).toEqual([
		{ importer: entry, specifier: './panel.ts', output: expect.stringMatching(/panel.*\.js$/) },
	]);
	const { output } = result.exposedImports![0]!;
	const content = String(result.outputs.find((file) => file.path === output)?.content);
	expect(content).toMatch(/export\s*\{[^}]*\bPanel\b[^}]*\}/);
});

test('a build without exposedImports exposes nothing', async () => {
	const result = await build(writeSharedPanel(), {});

	expect(result.exposedImports).toEqual([]);
});

test('a package only an exposed module imports stays out of what loads with the entry', async () => {
	installPackage('panel-dep', { 'index.js': "export const dep = 'panel-dep';" });
	writeFixture('panel.ts', "import { dep } from 'panel-dep';\nexport default dep;");
	const entry = writeFixture('entry.ts', "console.log(() => import('./panel.ts'));");

	const result = await build(entry, { exposedImports: true, packageChunks: { minSize: 0 } });

	const chunks = Object.entries(result.outputGraph);
	const entryPath = chunks.find(([, chunk]) => chunk.facadeModuleId?.endsWith('entry.ts'))![0];
	const [depPath] = chunks.find(([, chunk]) => chunk.modules.some((module) => module.includes('panel-dep')))!;
	const loaded = [entryPath, ...collectBuildOutputImports(result, entryPath, { staticOnly: true })];
	expect(loaded).not.toContain(depPath);
	expect(path.basename(depPath)).not.toMatch(/^vendor-/);
});

test("the entries that load an exposed module deliver its package's stylesheets", async () => {
	writeFixture('package.json', JSON.stringify({ name: 'app', dependencies: { 'css-widget': '1.0.0' } }));
	installPackage('css-widget', {
		'index.js': "import './style.css';\nexport const widget = 1;",
		'style.css': '.widget { color: red; }',
	});
	writeFixture('panel.ts', "import { widget } from 'css-widget';\nexport default widget;");
	const entry = writeFixture('entry.ts', "console.log(() => import('./panel.ts'));");
	const css = path.join(root, 'node_modules/css-widget/style.css');

	const result = await build(entry, { exposedImports: true, deliveredStylesheetsByEntry: { [entry]: [css] } });

	expect(result.exposedImports).toHaveLength(1);
});
