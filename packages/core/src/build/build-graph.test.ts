import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
	collectBuildEntryInputPaths,
	collectBuildOutputImports,
	getBuildEntryOutput,
	recordBuildEntryOutput,
	resolveRequestedBuildEntries,
} from './build-graph.ts';
import { RolldownBuildAdapter } from './rolldown/rolldown-build-adapter.ts';
import { assertBuildSucceeded } from './build-log.ts';

let root: string;
beforeEach(() => {
	root = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'ecopages-build-graph-'))));
	vi.stubEnv('NODE_ENV', 'production');
});
afterEach(() => {
	rmSync(root, { recursive: true, force: true });
	vi.unstubAllEnvs();
});

test('collects only local source paths for one entry and the files its plugins declared', () => {
	const entry = path.join(root, 'pages/about.tsx');
	const helper = path.join(root, 'src/lib/posts.ts');
	const pluginInput = path.join(root, 'data/posts.json');
	const paths = collectBuildEntryInputPaths(
		{
			dependencyGraph: {
				entrypoints: {
					[entry]: [entry, helper, 'node:fs', path.join(root, 'node_modules/react/index.js'), pluginInput],
				},
			},
		},
		entry,
		root,
	);

	expect(paths).toEqual([entry, helper, pluginInput]);
});

test('walks static and dynamic chunk edges through cycles and retains missing leaves', () => {
	const output = path.join(root, 'entry.js');
	const shared = path.join(root, 'shared.js');
	const lazy = path.join(root, 'lazy.js');
	const missing = path.join(root, 'missing.mjs');
	const chunk = (fileName: string, imports: string[], dynamicImports: string[]) => ({
		fileName,
		imports,
		dynamicImports,
		isEntry: fileName === output,
		facadeModuleId: null,
		modules: [],
	});
	const graph = {
		outputGraph: {
			[output]: chunk(output, [shared, 'react'], [lazy]),
			[shared]: chunk(shared, [output, path.toFileUrl(missing).href], []),
			[lazy]: chunk(lazy, [shared], []),
		},
	};
	expect(collectBuildOutputImports(graph, output).sort()).toEqual([shared, lazy, missing].sort());
});

test('finds the entry output through a symlink root and by the name the caller passed', async () => {
	const parent = path.fromNative(mkdtempSync(path.join(tmpdir(), 'ecopages-build-graph-link-')));
	try {
		const realRoot = path.join(parent, 'real');
		const linkRoot = path.join(parent, 'link');
		mkdirSync(realRoot);
		writeFileSync(path.join(realRoot, 'entry.js'), 'export const value = 1;');
		symlinkSync(realRoot, linkRoot);
		const entry = path.join(linkRoot, 'entry.js');
		const outdir = path.join(linkRoot, 'dist');
		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: { pages__blog: entry },
			root: linkRoot,
			outdir,
			target: 'node',
		});
		assertBuildSucceeded(result, 'Build failed');
		const byPath = getBuildEntryOutput(result, entry, linkRoot);
		const byName = getBuildEntryOutput(result, 'pages__blog', linkRoot);
		expect(byPath).toBeDefined();
		expect(byName).toBe(byPath);
		expect(byPath).toContain(path.sep);
	} finally {
		rmSync(parent, { recursive: true, force: true });
	}
});

test('collects the layouts of an entry reached through a symlink root', async () => {
	const parent = path.fromNative(mkdtempSync(path.join(tmpdir(), 'ecopages-build-graph-closure-')));
	try {
		const realRoot = path.join(parent, 'real');
		const linkRoot = path.join(parent, 'link');
		mkdirSync(realRoot);
		writeFileSync(path.join(realRoot, 'layout.js'), 'export const layout = 1;');
		writeFileSync(
			path.join(realRoot, 'page.js'),
			"import fs from 'node:fs';\nimport { layout } from './layout.js';\nexport const page = [layout, fs];",
		);
		symlinkSync(realRoot, linkRoot);
		const entry = path.join(linkRoot, 'page.js');
		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: [entry],
			root: linkRoot,
			outdir: path.join(linkRoot, 'dist'),
			target: 'node',
		});
		assertBuildSucceeded(result, 'Build failed');

		const inputs = collectBuildEntryInputPaths(result, entry, linkRoot);

		expect(inputs).toEqual([
			path.fromNative(realpathSync(path.join(realRoot, 'page.js'))),
			path.fromNative(realpathSync(path.join(realRoot, 'layout.js'))),
		]);
		expect(Object.values(result.dependencyGraph?.entrypoints ?? {}).flat()).toContain('node:fs');
	} finally {
		rmSync(parent, { recursive: true, force: true });
	}
});

test.each(['the only form', 'one of two forms'])(
	'lists the inputs of a module variant as files when it is %s of its file in the build',
	async (forms) => {
		const page = path.join(root, 'page.ts');
		const cards = path.join(root, 'cards.ts');
		const watched = path.join(root, 'card.txt');
		writeFileSync(page, "import { card } from './cards.ts?eco-variant=zest';\nconsole.log(card);\n");
		writeFileSync(cards, "export const card = 'plain';\n");
		writeFileSync(watched, 'card');
		const result = await new RolldownBuildAdapter().build({
			environment: 'browser',
			target: 'browser',
			format: 'esm',
			entrypoints: {
				page,
				variant: `${cards}?eco-variant=zest`,
				...(forms === 'the only form' ? {} : { plain: cards }),
			},
			outdir: path.join(root, 'dist'),
			root,
			plugins: [
				{
					name: 'zest',
					setup(build) {
						build.onResolve({ filter: /cards\.ts\?eco-variant=zest$/ }, () => ({
							path: `${cards}?eco-variant=zest`,
						}));
						build.onLoad({ filter: /\?eco-variant=zest$/ }, () => {
							build.addWatchFile(watched);
							return { contents: "export const card = 'zest';", loader: 'ts' };
						});
					},
				},
			],
		});
		assertBuildSucceeded(result, 'Build failed');

		expect(collectBuildEntryInputPaths(result, page, root)).toEqual([page, cards, watched]);
		expect(collectBuildEntryInputPaths(result, cards, root)).toEqual([cards, watched]);
		expect(collectBuildEntryInputPaths(result, `${cards}?eco-variant=zest`, root)).toEqual([cards, watched]);
		expect(
			Object.values(result.outputGraph)
				.flatMap(({ modules }) => modules ?? [])
				.join(),
		).not.toContain('?');
		expect(getBuildEntryOutput(result, 'variant', root)).toBe(path.join(root, 'dist/variant.js'));
		if (forms !== 'the only form') {
			expect(getBuildEntryOutput(result, cards, root)).toBe(path.join(root, 'dist/plain.js'));
		}
	},
);

test('records every spelling of a symlinked entry and a named entry from precomputed requested entries', () => {
	mkdirSync(path.join(root, 'real'), { recursive: true });
	writeFileSync(path.join(root, 'real/page.ts'), 'export {};');
	symlinkSync(path.join(root, 'real'), path.join(root, 'linked'));
	const linked = path.join(root, 'linked/page.ts');
	const real = path.join(root, 'real/page.ts');
	const requestedEntries = resolveRequestedBuildEntries({ group: linked }, root);
	const entryOutputs: Record<string, string> = {};

	recordBuildEntryOutput(entryOutputs, 'a.js', { facadeModuleId: real, chunkName: 'other', requestedEntries });
	recordBuildEntryOutput(entryOutputs, 'b.js', {
		facadeModuleId: '/nowhere.ts',
		chunkName: 'group',
		requestedEntries,
	});

	expect(entryOutputs[linked]).toBe('b.js');
	expect(entryOutputs.group).toBe('b.js');
	expect(entryOutputs[real]).toBe('b.js');
	expect(entryOutputs['/nowhere.ts']).toBe('b.js');
});

test('a symlinked requested entry matches its real facade by real path', () => {
	mkdirSync(path.join(root, 'real'), { recursive: true });
	writeFileSync(path.join(root, 'real/page.ts'), 'export {};');
	symlinkSync(path.join(root, 'real'), path.join(root, 'linked'));
	const linked = path.join(root, 'linked/page.ts');
	const real = path.join(root, 'real/page.ts');
	const entryOutputs: Record<string, string> = {};

	recordBuildEntryOutput(entryOutputs, 'a.js', {
		facadeModuleId: real,
		requestedEntries: resolveRequestedBuildEntries({ page: linked }, root),
	});

	expect(entryOutputs).toEqual({ [real]: 'a.js', [linked]: 'a.js', page: 'a.js' });
});
