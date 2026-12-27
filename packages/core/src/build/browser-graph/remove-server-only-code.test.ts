import { SourceMap, type SourceMapPayload } from 'node:module';
import { describe, expect, it } from 'vitest';
import type { RequestedExports } from './reachability-export-names.ts';
import { removeServerOnlyCode } from './remove-server-only-code.ts';
import { createServerOnlyExport } from './server-only-export.ts';

function transform(
	source: string,
	filename = '/app/component.tsx',
	options?: {
		requestedExports?: Map<string, RequestedExports>;
	},
) {
	const result = removeServerOnlyCode(source, filename, {
		requestedExports: options?.requestedExports?.get(filename.replace(/\.tsx?$/, '')),
	});
	return { transformed: result?.code ?? source, modified: result !== undefined };
}

describe('removeServerOnlyCode', () => {
	it('fails on a module that does not parse instead of passing it to the browser as it is', () => {
		const source = "import { readFile } from 'node:fs';\nexport const text = readFile(;\n";

		expect(() => removeServerOnlyCode(source, '/app/src/widget.ts')).toThrow(
			/\/app\/src\/widget\.ts does not parse, so its server-only code cannot be removed/,
		);
	});

	it('names the file, without the query of a module id, in the map', () => {
		const source = "import './log.server';\nexport const label: string = 'Votes';\n";

		const result = removeServerOnlyCode(source, '/app/src/widget.ts?eco=1');

		expect(result?.code).not.toContain('log.server');
		expect(result?.map).toMatchObject({ sources: ['/app/src/widget.ts'] });
	});

	it('keeps what a call of the framework needs when the caller names the function', () => {
		const source = [
			"import { load } from './load';",
			"import { log } from './log.server';",
			'const Chart = lazily(() => load());',
			'export default eco.page({ props: () => log(), render: () => null });',
			'export { Chart };',
		].join('\n');

		const code = removeServerOnlyCode(source, '/app/src/pages/index.tsx', { clientRootCallees: ['lazily'] })?.code;

		expect(code).toContain('lazily(() => load())');
		expect(code).toContain("from './load'");
		expect(code).not.toContain('log.server');
	});

	it('fails with the binding, its specifier and its position when a requested export uses a stripped import', () => {
		const source = [
			"import { authMiddleware } from './auth.server';",
			'export const guard = authMiddleware;',
			'export default eco.page({ middleware: [authMiddleware], render: () => null });',
		].join('\n');

		const requestedExports = new Map<string, RequestedExports>([['/app/src/widget', new Set(['guard'])]]);

		expect(() => transform(source, '/app/src/widget.tsx', { requestedExports })).toThrow(
			"'authMiddleware' (imported from './auth.server') is used at /app/src/widget.tsx:2:22",
		);
	});

	it('fails the build when render calls a binding of a removed node: import, naming the .server fix', () => {
		const source = [
			"import { readFile } from 'node:fs';",
			'export default eco.page({ render: () => readFile("a.txt") });',
		].join('\n');

		expect(() => transform(source, '/app/src/pages/index.tsx')).toThrow(
			/Forbidden client import 'node:fs' at \/app\/src\/pages\/index\.tsx:\d+\. .*\('readFile'\).*'\.server' module/,
		);
	});

	it('builds a page that uses node:fs only in props', () => {
		const source = [
			"import { readFile } from 'node:fs';",
			'export default eco.page({ props: async () => ({ text: await readFile("a.txt") }), render: () => null });',
		].join('\n');
		const { transformed } = transform(source, '/app/src/pages/index.tsx');

		expect(transformed).not.toContain('node:fs');
		expect(transformed).not.toContain('readFile');
	});

	it('strips server-only Page options from modules outside pages and layouts', () => {
		const source = [
			"import { authMiddleware } from './auth.server';",
			'export default eco.page({ middleware: [authMiddleware], render: () => null });',
		].join('\n');

		const { transformed } = transform(source, '/app/src/widget.tsx');

		expect(transformed).not.toContain('authMiddleware');
	});

	it('removes a chain of declarations and the imports only server-only options used', () => {
		const source = [
			"import { getPost } from './posts.server';",
			"import { format } from './format';",
			'const load = () => getPost();',
			'async function getProps() { return { post: format(await load()) }; }',
			'const unused = 1;',
			'export default eco.page({ props: getProps, render: () => null });',
		].join('\n');

		const { transformed } = transform(source, '/app/src/pages/post.tsx');

		expect(transformed).not.toContain('getPost');
		expect(transformed).not.toContain('./format');
		expect(transformed).not.toContain('load');
		expect(transformed).not.toContain('getProps');
		expect(transformed).toContain('const unused = 1;');
		expect(transformed).toContain('eco.page({ render: () => null })');
	});

	it('keeps a declaration that kept code also uses', () => {
		const source = [
			"import { title } from './title';",
			'const heading = () => title;',
			'export default eco.page({ metadata: () => ({ title: heading() }), render: () => heading() });',
		].join('\n');

		const { transformed } = transform(source, '/app/src/pages/index.tsx');

		expect(transformed).toContain("import { title } from './title';");
		expect(transformed).toContain('const heading = () => title;');
		expect(transformed).toContain('eco.page({ render: () => heading() })');
	});

	it('removes a declaration nothing references that uses a stripped import', () => {
		const source = [
			"import fs from 'node:fs';",
			'const unused = fs.existsSync("x");',
			'function readIt() { return fs.readFileSync("x"); }',
			'export default eco.page({ render: () => null });',
		].join('\n');

		const { transformed } = transform(source, '/app/src/pages/index.tsx');

		expect(transformed).not.toContain('fs');
		expect(transformed).not.toContain('readIt');
		expect(transformed).toContain('eco.page({ render: () => null })');
	});

	it('replaces an export no browser importer uses that needs a stripped import', () => {
		const source = [
			"import { readdirSync } from 'node:fs';",
			'export function readPosts() { return readdirSync("posts"); }',
			'export const listPosts = () => readPosts();',
			'export const Button = eco.component({ render: () => null });',
		].join('\n');

		const { transformed } = transform(source, '/app/src/components/button.tsx');

		expect(transformed).not.toContain('readdirSync');
		expect(transformed).toContain(`export const readPosts = ${createServerOnlyExport('readPosts')};`);
		expect(transformed).toContain(`export const listPosts = ${createServerOnlyExport('listPosts')};`);
		expect(transformed).toContain('export const Button = eco.component');
	});

	it('keeps a requested export that does not need a stripped import', () => {
		const source = [
			"import { readFileSync } from 'node:fs';",
			'export function formatDate(date) { return date.toISOString(); }',
			"export function dbSecretQuery() { return readFileSync('/etc/passwd', 'utf8'); }",
		].join('\n');
		const requestedExports = new Map<string, RequestedExports>([['/app/src/utils/mixed', new Set(['formatDate'])]]);

		const { transformed } = transform(source, '/app/src/utils/mixed.ts', { requestedExports });

		expect(transformed).toContain('export function formatDate');
		expect(transformed).toContain(`export const dbSecretQuery = ${createServerOnlyExport('dbSecretQuery')};`);
		expect(transformed).not.toContain('readFileSync');
	});

	it('replaces a named export that needs a stripped import when no request is known', () => {
		const source = [
			"import { readFileSync } from 'node:fs';",
			'export function formatDate(date) { return date.toISOString(); }',
			"export function dbSecretQuery() { return readFileSync('/etc/passwd', 'utf8'); }",
		].join('\n');

		const { transformed } = transform(source, '/app/src/utils/mixed.ts');

		expect(transformed).toContain('export function formatDate');
		expect(transformed).toContain(`export const dbSecretQuery = ${createServerOnlyExport('dbSecretQuery')};`);
		expect(transformed).not.toContain('readFileSync');
	});

	it('replaces a server-only export exposed through an export list', () => {
		const source = [
			"import { getPost } from './posts.server';",
			'async function loadPost() { return { post: await getPost() }; }',
			'export { loadPost };',
			'export default eco.page({ render: () => null });',
		].join('\n');

		const { transformed } = transform(source, '/app/src/pages/post.tsx');

		expect(transformed).not.toContain('getPost');
		expect(transformed).toContain(`const loadPost = ${createServerOnlyExport('loadPost')};`);
		expect(transformed).toContain('export { loadPost };');
	});

	it('keeps an export that browser code uses', () => {
		const source = [
			'export async function loadTitle() { return { title: "Post" }; }',
			'export const describe = () => loadTitle();',
			'export default eco.page({ render: () => describe() });',
		].join('\n');

		expect(transform(source, '/app/src/pages/post.tsx').modified).toBe(false);
	});

	it('fails when a requested export reaches an export that needs a stripped import', () => {
		const source = [
			"import { getPost } from './posts.server';",
			'export async function loadTitle() { return { title: await getPost() }; }',
			'export const describe = () => loadTitle();',
			'export default eco.page({ render: () => null });',
		].join('\n');
		const requestedExports = new Map<string, RequestedExports>([['/app/src/pages/post', new Set(['describe'])]]);

		expect(() => transform(source, '/app/src/pages/post.tsx', { requestedExports })).toThrow(
			"'getPost' (imported from './posts.server') is used at /app/src/pages/post.tsx:2:59",
		);
	});

	it('does not treat a typeof check as a use of a stripped import', () => {
		const source = ["import fs from 'node:fs';", "export const hasFs = typeof fs !== 'undefined';"].join('\n');

		const { transformed } = transform(source);

		expect(transformed).toBe("\nexport const hasFs = typeof fs !== 'undefined';");
	});

	it('removes a side-effecting declaration only server-only options used, and keeps a top-level call', () => {
		const source = [
			"import { register } from './registry';",
			"const registered = register('server');",
			"register('browser');",
			'export default eco.page({ metadata: () => ({ title: registered }), render: () => null });',
		].join('\n');

		const { transformed } = transform(source, '/app/src/pages/index.tsx');

		expect(transformed).not.toContain("register('server')");
		expect(transformed).toContain("register('browser');");
		expect(transformed).toContain("import { register } from './registry';");
	});

	it('removes trailing server-only options and their commas', () => {
		const source = [
			'export default eco.page({',
			'	render: () => null,',
			'	middleware: [],',
			"	cache: 'dynamic',",
			'});',
		].join('\n');

		const { transformed } = transform(source, '/app/src/pages/index.tsx');

		expect(transformed).toBe('export default eco.page({\n\trender: () => null,\n\t});');
	});

	it('does not treat type positions as uses of a stripped import', () => {
		const source = [
			"import { User, loadUser } from './user.server';",
			'export const toName = (user: User): string => (user as User).name;',
			'export default eco.page({ middleware: [loadUser], render: () => null });',
		].join('\n');

		const { transformed } = transform(source, '/app/src/widget.tsx');

		expect(transformed).not.toContain('./user.server');
		expect(transformed).toContain('export const toName');
	});

	it.each(["require(import('node:fs'))", "import(require('node:fs'))"])(
		'finds the server-only call in %s',
		(call) => {
			const source = [
				`const dynamicFs = ${call};`,
				'const Component = eco.component({ render: () => null });',
				'export default Component;',
			].join('\n');

			const { transformed } = transform(source);

			expect(transformed).toBe(
				'\nconst Component = eco.component({ render: () => null });\nexport default Component;',
			);
		},
	);

	it.each(["await import('./db.server')", "require('./db.server')"])(
		'replaces an export that loads a server-only module with %s',
		(load) => {
			const source = [
				`export async function readPosts() { const db = ${load}; return db.posts(); }`,
				'export const format = (post) => post.title;',
			].join('\n');

			const { transformed } = transform(source);

			expect(transformed).toContain(`export const readPosts = ${createServerOnlyExport('readPosts')};`);
			expect(transformed).toContain('export const format = (post) => post.title;');
		},
	);

	it.each([
		["import './setup.server';", ''],
		["await import('./setup.server');", 'await Promise.resolve({});'],
		["void import('./setup.server');", 'void Promise.resolve({});'],
		["require('./setup.server');", '({});'],
		["if (typeof window === 'undefined') require('./setup.server');", "if (typeof window === 'undefined') ({});"],
		["isServer && import('./setup.server');", 'isServer && Promise.resolve({});'],
		["isServer && (await import('./setup.server'));", 'isServer && (await Promise.resolve({}));'],
		["isServer ? require('./setup.server') : start();", 'isServer ? ({}) : start();'],
		["try { await import('./setup.server'); } catch {}", 'try { await Promise.resolve({}); } catch {}'],
		["(async () => { await import('./setup.server'); })();", '(async () => { await Promise.resolve({}); })();'],
	])('loads no server-only module for its side effect in %s', (load, left) => {
		const { transformed } = transform(`${load}\nexport const format = (post) => post.title;`);

		expect(transformed).toBe(`${left}\nexport const format = (post) => post.title;`);
	});

	it('replaces a function that only loads a server-only module, since it would do nothing', () => {
		const { transformed } = transform("export async function seed() { await import('./seed.server'); }");

		expect(transformed).toBe(`export const seed = ${createServerOnlyExport('seed')};`);
	});

	it('fails when a statement uses what a server-only import() gives', () => {
		expect(() => transform("(await import('./setup.server')).start();")).toThrow(
			"An import of './setup.server' is used at /app/component.tsx:1:8",
		);
	});

	it('fails when a default export loads a server-only module', () => {
		const source = "export default async () => (await import('./db.server')).posts();";

		expect(() => transform(source)).toThrow("An import of './db.server' is used at /app/component.tsx:1:35");
	});

	it('leaves an export that says why when the browser calls it', async () => {
		const source = "import { db } from './db.server';\nexport const readPosts = () => db.posts();\n";

		const { transformed } = transform(source, '/app/posts.ts');
		const module = await import(`data:text/javascript,${encodeURIComponent(transformed)}`);

		expect(() => module.readPosts()).toThrow(
			"[ecopages] 'readPosts' is server-only, so the browser has no code for it.",
		);
		expect(transformed).not.toContain('db.server');
	});

	it.each(["export type * from './user.server';", "export type { User } from './user.server';"])(
		'leaves %s to the compiler, which erases it',
		(statement) => {
			const source = `${statement}\nexport const Card = () => null;`;

			expect(transform(source).modified).toBe(false);
			expect(
				transform(source, '/app/card.tsx', { requestedExports: new Map([['/app/card', '*']]) }).modified,
			).toBe(false);
		},
	);

	it('drops a re-export that names only types of a server-only module, also when every export is requested', () => {
		const source = `export { type User } from './user.server';\nexport const Card = () => null;`;
		const requestedExports = new Map([['/app/card', '*' as const]]);

		const { transformed } = transform(source, '/app/card.tsx', { requestedExports });

		expect(transformed).not.toContain('user.server');
		expect(transformed).toContain('export const Card');
	});

	it('strips unreachable forbidden imports without throwing', () => {
		const source = [
			"import fs from 'node:fs';",
			'const Component = eco.component({ render: () => null });',
			'export default Component;',
		].join('\n');

		const { transformed, modified } = transform(source);

		expect(modified).toBe(true);
		expect(transformed).not.toContain("import fs from 'node:fs'");
		expect(transformed).toContain('eco.component');
	});

	it('throws when a forbidden import is reachable from render', () => {
		const source = [
			"import fs from 'node:fs';",
			'const Component = eco.component({ render: () => fs.readFileSync("x") });',
			'export default Component;',
		].join('\n');

		expect(() => transform(source)).toThrow('Forbidden client import');
	});

	it('keeps every named import of an ordinary package', () => {
		const source = [
			"import { keepMe, dropMe } from 'left-pad';",
			'const Component = eco.component({ render: () => keepMe() });',
			'export default [Component, dropMe];',
		].join('\n');

		const { transformed, modified } = transform(source);

		expect(modified).toBe(false);
		expect(transformed).toBe(source);
	});

	it('strips server-only eco.page options when requested', () => {
		const source = [
			'export default eco.page({',
			"\tcache: 'dynamic',",
			'\tmiddleware: [],',
			'\t"props": async () => ({}),',
			'\trender: () => null,',
			'});',
		].join('\n');

		const { transformed, modified } = transform(source, '/app/src/pages/index.tsx');

		expect(modified).toBe(true);
		expect(transformed).not.toContain('cache:');
		expect(transformed).not.toContain('middleware:');
		expect(transformed).not.toContain('props');
		expect(transformed).toContain('render: () => null');
	});

	it('does not strip computed eco.page option keys', () => {
		const source = [
			'const key = "middleware";',
			'export default eco.page({',
			'\t[key]: [],',
			'\trender: () => null,',
			'});',
		].join('\n');

		const { transformed, modified } = transform(source, '/app/src/pages/index.tsx');

		expect(modified).toBe(false);
		expect(transformed).toContain('[key]: []');
	});

	it('throws when a forbidden require is reachable from render', () => {
		const source = ['export default eco.page({', '\trender: () => require("node:fs"),', '});'].join('\n');

		expect(() => transform(source)).toThrow("Forbidden require('node:fs')");
	});

	it('removes a declaration nothing needs that requires a server-only module', () => {
		const source = ['const unused = require("node:fs");', 'export default eco.page({ render: () => null });'].join(
			'\n',
		);

		const { transformed, modified } = transform(source);

		expect(modified).toBe(true);
		expect(transformed).toBe('\nexport default eco.page({ render: () => null });');
	});

	it('throws when a forbidden dynamic import is reachable from render', () => {
		const source = ['export default eco.page({', '\trender: () => import("node:fs"),', '});'].join('\n');

		expect(() => transform(source)).toThrow("Forbidden dynamic import('node:fs')");
	});

	it('still rewrites nested import() inside a reachable require() and then throws', () => {
		const source = ['export default eco.page({', '\trender: () => require(import("node:fs")),', '});'].join('\n');

		expect(() => transform(source)).toThrow("Forbidden dynamic import('node:fs')");
	});
});

describe('the source map of removeServerOnlyCode', () => {
	it('leads the code it keeps back to its line in the source', () => {
		const source = [
			"import { readFile } from 'node:fs';",
			'export default eco.page({',
			'\tprops: async () => ({',
			'\t\ttext: await readFile("a.txt"),',
			'\t}),',
			"\trender: () => 'kept',",
			'});',
		].join('\n');

		const { code, map } = removeServerOnlyCode(source, '/app/src/pages/index.tsx')!;

		const lines = code.split('\n');
		const line = lines.findIndex((text) => text.includes('kept'));
		const entry = new SourceMap(map as SourceMapPayload).findEntry(line, lines[line]!.indexOf('render'));
		expect(entry).toMatchObject({ originalSource: '/app/src/pages/index.tsx', originalLine: 5 });
	});
});
