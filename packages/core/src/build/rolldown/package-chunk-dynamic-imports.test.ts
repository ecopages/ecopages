import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { collectBuildOutputImports } from '../build-graph.ts';
import { assertBuildSucceeded } from '../build-log.ts';
import type { BuildChunk } from '../contracts/build-contracts.ts';
import { RolldownBuildAdapter } from './rolldown-build-adapter.ts';

let root: string;

beforeEach(() => {
	root = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-package-chunk-dynamic-'))));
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

/**
 * Builds an entry that imports the Ecopages package `@ecopages/widget`. Its `index.js` loads `./lazy.js` with
 * `import()` and `./shared.js` both ways, and a third-party package sits behind each of them.
 */
async function buildWidget() {
	installPackage('lazy-dep', { 'index.js': "export const lazyDep = 'lazy-dep';" });
	installPackage('shared-dep', { 'index.js': "export const sharedDep = 'shared-dep';" });
	installPackage('@ecopages/widget', {
		'index.js': [
			"import { shared } from './shared.js';",
			"export const loadLazy = () => import('./lazy.js');",
			"export const loadShared = () => import('./shared.js');",
			'export { shared };',
		].join('\n'),
		'lazy.js': [
			"import { lazyDep } from 'lazy-dep';",
			"import { helper } from './helper.js';",
			'export const lazy = [lazyDep, helper];',
		].join('\n'),
		'helper.js': "export const helper = 'helper';",
		'shared.js': "import { sharedDep } from 'shared-dep';\nexport const shared = sharedDep;",
	});
	const entry = writeFixture(
		'entry.script.ts',
		"import { loadLazy, shared } from '@ecopages/widget';\nconsole.log(shared, loadLazy);",
	);
	const result = await new RolldownBuildAdapter().build({
		environment: 'browser',
		format: 'esm',
		splitting: true,
		root,
		entrypoints: [entry],
		outdir: path.join(root, 'dist'),
		naming: '[name].[ext]',
		writeToDisk: false,
		packageChunks: { minSize: 0 },
	});
	assertBuildSucceeded(result, 'The widget fixture failed to build');
	const chunks = Object.entries(result.outputGraph);
	const chunkWith = (file: string): [string, BuildChunk] => {
		const found = chunks.filter(([, chunk]) => chunk.modules.some((module) => module.endsWith(file)));
		expect(found.map(([, chunk]) => chunk.fileName)).toHaveLength(1);
		return found[0]!;
	};
	const entryPath = chunks.find(([, chunk]) => chunk.isEntry)![0];
	const staticGraph = [entryPath, ...collectBuildOutputImports(result, entryPath, { staticOnly: true })];
	return {
		chunkWith,
		isLoadedStatically: (chunkPath: string) => staticGraph.includes(chunkPath),
		content: (chunkPath: string) =>
			String(result.outputs.find((output) => output.path === chunkPath)?.content ?? ''),
	};
}

test('a module that only import() reaches stays out of the package chunk with the modules it loads', async () => {
	const { chunkWith, isLoadedStatically, content } = await buildWidget();

	const [widgetPath, widget] = chunkWith('@ecopages/widget/index.js');
	const [lazyPath, lazy] = chunkWith('@ecopages/widget/lazy.js');
	const [lazyDepPath] = chunkWith('lazy-dep/index.js');

	expect(path.basename(widget.fileName)).toMatch(/^vendor-ecopages-widget/u);
	expect(widget.modules.some((module) => module.endsWith('/lazy.js'))).toBe(false);
	expect(widget.modules.some((module) => module.endsWith('/helper.js'))).toBe(false);
	expect(lazy.modules.some((module) => module.endsWith('/helper.js'))).toBe(true);
	expect(content(widgetPath)).toContain('import(');
	expect(widget.dynamicImports).toContain(lazy.fileName);
	expect(isLoadedStatically(widgetPath)).toBe(true);
	expect(isLoadedStatically(lazyPath)).toBe(false);
	expect(isLoadedStatically(lazyDepPath)).toBe(false);
});

test('a module imported both statically and dynamically stays in the package chunk with its dependency', async () => {
	const { chunkWith, isLoadedStatically } = await buildWidget();

	const [widgetPath] = chunkWith('@ecopages/widget/index.js');
	const [sharedPath] = chunkWith('@ecopages/widget/shared.js');
	const [sharedDepPath] = chunkWith('shared-dep/index.js');

	expect(sharedPath).toBe(widgetPath);
	expect(isLoadedStatically(sharedDepPath)).toBe(true);
});
