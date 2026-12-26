import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { removeServerOnlyCode } from '../browser-graph/remove-server-only-code.ts';
import type { BuildResult } from '../contracts/build-contracts.ts';
import type { EcoBuildPlugin } from '../contracts/build-types.ts';
import { RolldownBuildAdapter } from './rolldown-build-adapter.ts';

let app: string;

beforeEach(() => {
	app = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-server-only-export-')));
	writeFileSync(
		path.join(app, 'posts.ts'),
		[
			"import { readdirSync } from 'node:fs';",
			"export const readPosts = () => readdirSync('posts');",
			'export const formatPost = (post: string) => post.trim();',
		].join('\n'),
	);
	writeFileSync(path.join(app, 'barrel.ts'), "export { readPosts, formatPost } from './posts.ts';\n");
});

afterEach(() => rmSync(app, { recursive: true, force: true }));

const removesServerOnlyCode: EcoBuildPlugin = {
	name: 'removes-server-only-code',
	setup(build) {
		build.transform({ filter: /\.ts$/ }, (code, id) => removeServerOnlyCode(code, id));
	},
};

function buildEntry(source: string, name = 'entry.ts') {
	writeFileSync(path.join(app, name), source);
	return new RolldownBuildAdapter().build({
		environment: 'browser',
		entrypoints: [path.join(app, name)],
		outdir: path.join(app, 'dist'),
		target: 'browser',
		format: 'esm',
		root: app,
		plugins: [removesServerOnlyCode],
	});
}

function errorsOf(result: BuildResult): string {
	return result.success ? '' : result.logs.map(({ message }) => message).join('\n');
}

describe('the server-only export guard', () => {
	test.each([
		['calls it', "import { readPosts } from './posts.ts';\nconsole.log(readPosts());\n"],
		['gets it from a barrel', "import { readPosts } from './barrel.ts';\nexport default () => readPosts();\n"],
		['reads it from a namespace', "import * as posts from './posts.ts';\nconsole.log(posts.readPosts);\n"],
	])('fails the build and names the export when browser code %s', async (_case, source) => {
		const result = await buildEntry(source);

		expect(errorsOf(result)).toMatch(
			/Browser code uses 'readPosts' of .*\/posts\.ts, which needs a server-only import/,
		);
	});

	test.each([
		[
			'uses another export of the module',
			"import { formatPost } from './barrel.ts';\nconsole.log(formatPost(' a '));\n",
		],
		[
			'imports it and never uses it',
			"import { readPosts, formatPost } from './posts.ts';\nconsole.log(formatPost);\n",
		],
		['loads the whole module', "import('./posts.ts').then(({ formatPost }) => console.log(formatPost));\n"],
		[
			'is the entry that exports it',
			"import { hostname } from 'node:os';\nexport const host = () => hostname();\n",
		],
	])('builds when browser code %s', async (_case, source) => {
		const result = await buildEntry(source);

		expect(errorsOf(result)).toBe('');
	});
});
