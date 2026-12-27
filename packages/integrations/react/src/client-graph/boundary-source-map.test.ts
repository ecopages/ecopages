import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { SourceMap, type SourceMapPayload } from 'node:module';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it } from 'vitest';
import { RolldownBuildAdapter } from '../../../../core/src/build/rolldown/rolldown-build-adapter.ts';
import { assertBuildSucceeded } from '../../../../core/src/build/build-log.ts';
import { createClientGraphBoundaryPlugin, createForeignBoundaryPlugin } from './boundary-plugin.ts';

const roots: string[] = [];

afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** Builds `source` as a React Page with a source map and answers where `needle` in the output comes from. */
async function originOf(needle: string, source: string) {
	const root = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-boundary-map-'))));
	roots.push(root);
	mkdirSync(path.join(root, 'components'));
	writeFileSync(path.join(root, 'components/counter.lit.tsx'), 'export const Counter = 1;');
	const page = path.join(root, 'page.tsx');
	writeFileSync(page, source);
	const outdir = path.join(root, 'out');
	const result = await new RolldownBuildAdapter().build({
		environment: 'browser',
		entrypoints: { page },
		root,
		outdir,
		target: 'browser',
		format: 'esm',
		sourcemap: 'linked',
		external: ['react', 'react/jsx-runtime', '@ecopages/*'],
		plugins: [
			createClientGraphBoundaryPlugin({ projectRoot: root, absWorkingDir: root }),
			createForeignBoundaryPlugin({ projectRoot: root, isForeignFile: (file) => file.endsWith('.lit.tsx') }),
		],
	});
	assertBuildSucceeded(result, 'Build failed');
	const file = readdirSync(outdir).find((name) => /\.m?js$/.test(name))!;
	const lines = readFileSync(path.join(outdir, file), 'utf8').split('\n');
	const payload = JSON.parse(readFileSync(path.join(outdir, `${file}.map`), 'utf8')) as SourceMapPayload;
	const line = lines.findIndex((text) => text.includes(needle));
	const entry = new SourceMap(payload).findEntry(line, lines[line]!.indexOf(needle));
	return { line: 'originalLine' in entry ? entry.originalLine + 1 : undefined, content: payload.sourcesContent[0] };
}

describe('source maps of React browser modules', () => {
	const page = (first: string) =>
		[
			first,
			"import { eco } from '@ecopages/core';",
			'export default eco.page({',
			'\tmiddleware: [',
			'\t\tasync (context, next) => next(),',
			'\t],',
			'\trender: () => {',
			"\t\tthrow new Error('page failed');",
			'\t},',
			'});',
		].join('\n');

	it('point at the source the author wrote after server-only code is removed', async () => {
		const source = page("import { readFileSync } from 'node:fs';");

		expect(await originOf('page failed', source)).toEqual({ line: 8, content: source });
	});

	it('point at the source the author wrote after a foreign import is rewritten too', async () => {
		const source = `${page("import { Counter } from './components/counter.lit.tsx';")}\nexport const used = Counter;`;

		expect(await originOf('page failed', source)).toEqual({ line: 8, content: source });
	});
});
