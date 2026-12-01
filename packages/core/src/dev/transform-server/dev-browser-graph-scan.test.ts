import fs from 'node:fs';
import os from 'node:os';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it } from 'vitest';
import { collectBrowserGraphEntryFiles, scanBrowserGraphEntries } from './dev-browser-graph-scan.ts';

const tempRoots: string[] = [];

function createTempRoot(prefix: string): string {
	const root = path.fromNative(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`))));
	tempRoots.push(root);
	return root;
}

afterEach(() => {
	for (const root of tempRoots.splice(0)) {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

function createAppRoot(prefix: string): string {
	const rootDir = createTempRoot(prefix);
	fs.writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ name: 'scan-app', type: 'module' }));
	fs.mkdirSync(path.join(rootDir, 'node_modules', 'page-lib'), { recursive: true });
	fs.writeFileSync(
		path.join(rootDir, 'node_modules', 'page-lib', 'package.json'),
		JSON.stringify({ name: 'page-lib', version: '1.0.0', type: 'module', module: 'index.js' }),
	);
	fs.writeFileSync(path.join(rootDir, 'node_modules', 'page-lib', 'index.js'), "export const part = 'page-lib';\n");
	return rootDir;
}

/** The scanned sources as `specifier` strings paired with the importing file's directory tail. */
function sourceLabels(scan: Awaited<ReturnType<typeof scanBrowserGraphEntries>>, resolveDirTail: string): string[] {
	return scan.entrySources
		.filter((source) => source.resolveDir.replaceAll('\\', '/').endsWith(resolveDirTail))
		.map((source) => source.specifier)
		.sort();
}

describe('scanBrowserGraphEntries', () => {
	it('enumerates the bare imports of a page and the local modules it reaches', async () => {
		const rootDir = createAppRoot('dev-scan-reachable');
		fs.mkdirSync(path.join(rootDir, 'src', 'pages'), { recursive: true });
		fs.mkdirSync(path.join(rootDir, 'src', 'lib'), { recursive: true });
		fs.writeFileSync(
			path.join(rootDir, 'tsconfig.json'),
			'{"compilerOptions":{"baseUrl":".","paths":{"@/*":["./src/*"]}}}',
		);
		fs.writeFileSync(
			path.join(rootDir, 'src', 'pages', 'index.tsx'),
			"import { widget } from '@/lib/widget';\nimport { part } from 'page-lib';\nexport default widget(part);\n",
		);
		fs.writeFileSync(
			path.join(rootDir, 'src', 'lib', 'widget.ts'),
			"import 'page-lib/nested';\nexport const widget = (part: string) => part;\n",
		);
		fs.writeFileSync(
			path.join(rootDir, 'node_modules', 'page-lib', 'nested.js'),
			"export const nested = 'page-lib/nested';\n",
		);

		const scan = await scanBrowserGraphEntries({
			projectRoot: rootDir,
			entryFiles: [path.join(rootDir, 'src', 'pages', 'index.tsx')],
		});

		expect(sourceLabels(scan, 'src/pages')).toEqual(['page-lib']);
		expect(sourceLabels(scan, 'src/lib')).toEqual(['page-lib/nested']);
		expect([...scan.visited.keys()]).toEqual(
			expect.arrayContaining([
				path.join(rootDir, 'src', 'pages', 'index.tsx'),
				path.join(rootDir, 'src', 'lib', 'widget.ts'),
			]),
		);
		expect(scan.unreadable).toEqual([]);
	});

	it('skips Node builtins, stylesheets, data files and server-only modules', async () => {
		const rootDir = createAppRoot('dev-scan-server-only');
		fs.mkdirSync(path.join(rootDir, 'src', 'pages'), { recursive: true });
		fs.writeFileSync(
			path.join(rootDir, 'src', 'pages', 'index.tsx'),
			[
				"import './styles/page.css';",
				"import data from './data.json';",
				"import { server } from './server.helper';",
				"import type { Part } from 'page-lib';",
				"import fs from 'node:fs';",
				"import { part } from 'page-lib';",
				'export default part;',
			].join('\n'),
		);
		fs.writeFileSync(path.join(rootDir, 'src', 'pages', 'page.css'), '.page { color: red; }');
		fs.writeFileSync(path.join(rootDir, 'src', 'pages', 'data.json'), '{"count":1}');
		fs.writeFileSync(
			path.join(rootDir, 'src', 'pages', 'server.helper.server.ts'),
			"import { readFileSync } from 'node:fs';\nimport { part } from 'page-lib';\nexport const server = readFileSync;\n",
		);
		fs.writeFileSync(
			path.join(rootDir, 'src', 'pages', 'server.helper.ts'),
			"import './server.helper.server.js';\nexport const server = 1;\n",
		);

		const scan = await scanBrowserGraphEntries({
			projectRoot: rootDir,
			entryFiles: [path.join(rootDir, 'src', 'pages', 'index.tsx')],
		});

		expect(sourceLabels(scan, 'src/pages')).toEqual(['page-lib']);
		const visited = [...scan.visited.keys()].map((visitedPath) => path.basename(visitedPath));
		expect(visited).toContain('index.tsx');
		expect(visited).not.toContain('server.helper.server.ts');
	});

	it('skips a server-only module imported without its extension', async () => {
		const rootDir = createAppRoot('dev-scan-server-only-bare');
		fs.mkdirSync(path.join(rootDir, 'src', 'pages'), { recursive: true });
		fs.writeFileSync(
			path.join(rootDir, 'src', 'pages', 'index.tsx'),
			"import { card } from './card.server';\nexport default card;\n",
		);
		fs.writeFileSync(
			path.join(rootDir, 'src', 'pages', 'card.server.ts'),
			"import { part } from 'page-lib';\nexport const card = part;\n",
		);

		const scan = await scanBrowserGraphEntries({
			projectRoot: rootDir,
			entryFiles: [path.join(rootDir, 'src', 'pages', 'index.tsx')],
		});

		expect(scan.entrySources).toEqual([]);
		expect([...scan.visited.keys()].map((visitedPath) => path.basename(visitedPath))).toEqual(['index.tsx']);
	});

	it('enumerates the JSX runtime import the compile adds, from the tsconfig or a pragma', async () => {
		const rootDir = createAppRoot('dev-scan-jsx-runtime');
		fs.writeFileSync(
			path.join(rootDir, 'tsconfig.json'),
			'{"compilerOptions":{"jsx":"react-jsx","jsxImportSource":"page-lib"}}',
		);
		fs.mkdirSync(path.join(rootDir, 'src', 'components'), { recursive: true });
		fs.writeFileSync(
			path.join(rootDir, 'src', 'components', 'card.script.tsx'),
			"import { badge } from './badge.tsx';\nexport const card = <div>{badge}</div>;\n",
		);
		fs.writeFileSync(
			path.join(rootDir, 'src', 'components', 'badge.tsx'),
			'/** @jsxImportSource other-lib */\nexport const badge = <span>badge</span>;\n',
		);

		const scan = await scanBrowserGraphEntries({
			projectRoot: rootDir,
			entryFiles: [path.join(rootDir, 'src', 'components', 'card.script.tsx')],
		});

		expect(sourceLabels(scan, 'src/components')).toEqual(['other-lib/jsx-runtime', 'page-lib/jsx-runtime']);
		expect(scan.unreadable).toEqual([]);
	});

	it('enumerates a bare import of a package stylesheet or data file, which the dev server vendors like any package file', async () => {
		const rootDir = createAppRoot('dev-scan-package-files');
		fs.mkdirSync(path.join(rootDir, 'src', 'pages'), { recursive: true });
		fs.writeFileSync(path.join(rootDir, 'node_modules', 'page-lib', 'button.module.css'), '.kit { color: red; }');
		fs.writeFileSync(path.join(rootDir, 'node_modules', 'page-lib', 'data.json'), '{"count":1}');
		fs.writeFileSync(
			path.join(rootDir, 'src', 'pages', 'index.tsx'),
			"import styles from 'page-lib/button.module.css';\nimport data from 'page-lib/data.json';\nexport default [styles, data];\n",
		);

		const scan = await scanBrowserGraphEntries({
			projectRoot: rootDir,
			entryFiles: [path.join(rootDir, 'src', 'pages', 'index.tsx')],
		});

		expect(sourceLabels(scan, 'src/pages')).toEqual(['page-lib/button.module.css', 'page-lib/data.json']);
	});

	it('stops at a workspace-linked package a bare import resolves to, which the vendor build bundles with its imports', async () => {
		const rootDir = createAppRoot('dev-scan-workspace');
		const packageDir = path.join(rootDir, 'packages', 'shell');
		fs.mkdirSync(path.join(packageDir, 'src'), { recursive: true });
		fs.writeFileSync(
			path.join(packageDir, 'package.json'),
			JSON.stringify({ name: '@scan/shell', version: '1.0.0', type: 'module', module: 'src/index.ts' }),
		);
		fs.writeFileSync(
			path.join(packageDir, 'src', 'index.ts'),
			"import { part } from 'page-lib';\nimport { inner } from './inner.ts';\nexport const shell = part + inner;\n",
		);
		fs.writeFileSync(
			path.join(packageDir, 'src', 'inner.ts'),
			"import 'page-lib';\nexport const inner = 'inner';\n",
		);
		fs.mkdirSync(path.join(rootDir, 'src', 'pages'), { recursive: true });
		fs.writeFileSync(
			path.join(rootDir, 'src', 'pages', 'index.tsx'),
			"import { shell } from '@scan/shell';\nexport default shell;\n",
		);
		fs.mkdirSync(path.join(rootDir, 'node_modules', '@scan'), { recursive: true });
		fs.symlinkSync(packageDir, path.join(rootDir, 'node_modules', '@scan', 'shell'), 'dir');

		const scan = await scanBrowserGraphEntries({
			projectRoot: rootDir,
			entryFiles: [path.join(rootDir, 'src', 'pages', 'index.tsx')],
		});

		expect(scan.entrySources.map((source) => source.specifier)).toEqual(['@scan/shell']);
		expect([...scan.visited.keys()]).toEqual([path.join(rootDir, 'src', 'pages', 'index.tsx')]);
	});

	it('reads the ESM blocks of a Markdown page and reports a file it cannot parse', async () => {
		const rootDir = createAppRoot('dev-scan-mdx');
		fs.mkdirSync(path.join(rootDir, 'src', 'pages'), { recursive: true });
		fs.writeFileSync(
			path.join(rootDir, 'src', 'pages', 'post.mdx'),
			"---\ntitle: Post\n---\n\nimport { Chart } from 'page-lib';\n\n# Post\n",
		);
		fs.writeFileSync(path.join(rootDir, 'src', 'pages', 'broken.tsx'), 'export default = 1;\n');

		const scan = await scanBrowserGraphEntries({
			projectRoot: rootDir,
			entryFiles: [
				path.join(rootDir, 'src', 'pages', 'post.mdx'),
				path.join(rootDir, 'src', 'pages', 'broken.tsx'),
			],
		});

		expect(sourceLabels(scan, 'src/pages')).toEqual(['page-lib']);
		expect(scan.unreadable).toEqual([path.join(rootDir, 'src', 'pages', 'broken.tsx')]);
	});

	it('reads the import and export blocks of a Markdown page and ignores its prose and code fences', async () => {
		const rootDir = createAppRoot('dev-scan-mdx-prose');
		fs.mkdirSync(path.join(rootDir, 'src', 'pages'), { recursive: true });
		fs.writeFileSync(
			path.join(rootDir, 'src', 'pages', 'post.mdx'),
			[
				"import { Chart } from 'page-lib';",
				'',
				"Don't parse this prose as code.",
				'',
				'```ts',
				"import { fenced } from 'not-a-package';",
				'```',
				'',
				"export const meta = { title: 'Post' };",
				'',
			].join('\n'),
		);

		const scan = await scanBrowserGraphEntries({
			projectRoot: rootDir,
			entryFiles: [path.join(rootDir, 'src', 'pages', 'post.mdx')],
		});

		expect(sourceLabels(scan, 'src/pages')).toEqual(['page-lib']);
		expect(scan.unreadable).toEqual([]);
		expect([...scan.visited.keys()]).toEqual([path.join(rootDir, 'src', 'pages', 'post.mdx')]);
	});

	it('does not read frontmatter or code fences as ESM', async () => {
		const rootDir = createAppRoot('dev-scan-mdx-edges');
		fs.mkdirSync(path.join(rootDir, 'src', 'pages'), { recursive: true });
		const page = path.join(rootDir, 'src', 'pages', 'post.md');
		fs.writeFileSync(
			page,
			[
				'---',
				'export: true',
				'---',
				'',
				'````md',
				'```js',
				"import { fenced } from 'not-a-package';",
				'```',
				'````',
				'',
				"import { Chart } from 'page-lib';",
				'',
			].join('\n'),
		);

		const scan = await scanBrowserGraphEntries({ projectRoot: rootDir, entryFiles: [page] });

		expect(sourceLabels(scan, 'src/pages')).toEqual(['page-lib']);
		expect(scan.unreadable).toEqual([]);
	});

	it('leaves a Markdown page unread when an import line sits where this reading cannot tell if MDX starts a block', async () => {
		const rootDir = createAppRoot('dev-scan-mdx-ambiguous');
		fs.mkdirSync(path.join(rootDir, 'src', 'pages'), { recursive: true });
		const page = path.join(rootDir, 'src', 'pages', 'usage.mdx');
		fs.writeFileSync(page, "## Usage\nimport { Chart } from 'page-lib'\n\n<Chart />\n");

		const scan = await scanBrowserGraphEntries({ projectRoot: rootDir, entryFiles: [page] });

		expect(scan.unreadable).toEqual([page]);
		expect(scan.visited.size).toBe(0);
	});

	it('records the source hash the transform server compares against', async () => {
		const rootDir = createAppRoot('dev-scan-hash');
		fs.mkdirSync(path.join(rootDir, 'src'), { recursive: true });
		const script = path.join(rootDir, 'src', 'counter.script.ts');
		fs.writeFileSync(script, "import { part } from 'page-lib';\nexport const count = () => part;\n");

		const scan = await scanBrowserGraphEntries({ projectRoot: rootDir, entryFiles: [script] });

		expect(scan.visited.get(script)).toBe(fileSystem.hash(script));
		fs.writeFileSync(script, "import { part } from 'page-lib';\nexport const count = () => part + '!';\n");
		expect(scan.visited.get(script)).not.toBe(fileSystem.hash(script));
	});
});

describe('collectBrowserGraphEntryFiles', () => {
	it('starts from browser module Pages and Browser Scripts, and leaves out an HTML Page', () => {
		const rootDir = createAppRoot('dev-scan-entries');
		const srcDir = path.join(rootDir, 'src');
		fs.mkdirSync(path.join(srcDir, 'components'), { recursive: true });
		const page = path.join(srcDir, 'pages', 'index.tsx');
		const mdxPage = path.join(srcDir, 'pages', 'post.mdx');
		const markdownPage = path.join(srcDir, 'pages', 'notes.md');
		const htmlPage = path.join(srcDir, 'pages', 'about.html');
		const script = path.join(srcDir, 'components', 'counter.script.ts');
		fs.writeFileSync(script, '');

		expect(
			collectBrowserGraphEntryFiles({
				srcDir,
				pageFiles: [page, mdxPage, markdownPage, htmlPage],
				isBrowserPage: () => true,
			}).sort(),
		).toEqual([page, mdxPage, markdownPage, script].sort());
	});

	it('leaves out a Page that no Integration loads in the browser', () => {
		const rootDir = createAppRoot('dev-scan-browser-pages');
		const srcDir = path.join(rootDir, 'src');
		const reactPage = path.join(srcDir, 'pages', 'index.tsx');
		const kitaPage = path.join(srcDir, 'pages', 'about.kita.tsx');

		expect(
			collectBrowserGraphEntryFiles({
				srcDir,
				pageFiles: [reactPage, kitaPage],
				isBrowserPage: (file) => file === reactPage,
			}),
		).toEqual([reactPage]);
	});
});
