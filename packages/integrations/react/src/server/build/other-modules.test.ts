import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import type { EcoBuildPlugin } from '@ecopages/core/integration/build';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RolldownBuildAdapter } from '../../../../../core/src/build/rolldown/rolldown-build-adapter.ts';
import { mdxDocuments } from './documents.test-helpers.ts';
import { createBrowserStubPlugin, createServerIdentityPlugin } from './transform-plugin.ts';

const DECLARES = `import { serverFunction as sf } from '@ecopages/react/server';
const KEY = 'SECRET_LITERAL';
export const save = sf({ handler: () => KEY });`;
const MENTIONS = `export const text = "import { serverFunction } from '@ecopages/react/server'";`;

let root: string;

beforeEach(() => {
	root = path.fromNative(realpathSync(mkdtempSync(path.join(os.tmpdir(), 'other-modules-'))));
	writeFileSync(path.join(root, 'note.mdx'), '# A note');
	writeFileSync(path.join(root, 'page.ts'), `export * from './note.mdx'; export * from './made.ts';`);
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

/** Loads an MDX file and a generated script without a file, as their plugins would. */
const loader = (mdx: string, made: string): EcoBuildPlugin => ({
	name: 'loader',
	setup(build) {
		build.onLoad({ filter: /\.mdx$/ }, () => ({ contents: mdx, loader: 'js' }));
		build.onResolve({ filter: /made\.ts$/ }, () => ({ path: path.join(root, 'made.ts') }));
		build.onLoad({ filter: /made\.ts$/ }, () => ({ contents: made, loader: 'ts' }));
	},
});

async function build(environment: 'browser' | 'server', mdx: string, made = 'export const made = 1;') {
	const app = { rootDir: root, absolutePaths: { srcDir: root } } as Parameters<typeof createBrowserStubPlugin>[0];
	const own =
		environment === 'browser'
			? createBrowserStubPlugin(app, mdxDocuments)
			: createServerIdentityPlugin(app, mdxDocuments);
	return await new RolldownBuildAdapter().build({
		environment,
		entrypoints: { page: path.join(root, 'page.ts') },
		outdir: path.join(root, 'dist'),
		root,
		target: environment === 'browser' ? 'browser' : 'node',
		format: 'esm',
		plugins: [loader(mdx, made), own],
	});
}

/** The error of a build, whether it throws or reports it. */
async function failureOf(building: ReturnType<typeof build>): Promise<string> {
	try {
		const result = await building;
		return result.success ? 'the build passed' : JSON.stringify(result.logs);
	} catch (error) {
		return String(error);
	}
}

describe.each(['browser', 'server'] as const)('the %s build', (environment) => {
	it('refuses a function declared in an MDX file, and names the file and the way out', async () => {
		expect(await failureOf(build(environment, DECLARES))).toMatch(
			/note\.mdx imports serverFunction\(\).*only in a \.ts or \.tsx file.*import it from there/,
		);
	});

	it('takes an MDX file that writes about one', async () => {
		expect((await build(environment, MENTIONS)).success).toBe(true);
	});
});

it('refuses a function in a script a plugin generates, which has no file to read', async () => {
	expect(await failureOf(build('browser', MENTIONS, DECLARES))).toMatch(/made\.ts imports serverFunction\(\)/);
});
