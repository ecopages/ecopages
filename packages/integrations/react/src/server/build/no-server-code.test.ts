import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { rolldown, type Plugin } from 'rolldown';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { assertNoServerCode } from './callable-functions.ts';

const packageEntry = path.resolve(path.dirname(path.fromFileUrl(import.meta.url)), '../index.ts');
let root: string;

beforeEach(() => {
	root = path.fromNative(realpathSync(mkdtempSync(path.join(os.tmpdir(), 'no-server-code-'))));
	mkdirSync(path.join(root, 'src'));
	writeFileSync(
		path.join(root, 'src/save.ts'),
		`import { anyone } from '@ecopages/core'; import { serverFunction } from '@ecopages/react/server';
const KEY = 'SECRET_LITERAL';
export const save = serverFunction({ middleware: [anyone], handler: () => KEY });`,
	);
	writeFileSync(path.join(root, 'src/page.ts'), `import { save } from './save.ts'; console.log(save);`);
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

/** Builds the page as a minified browser script, and returns its file and code. */
async function build(plugins: Plugin[]): Promise<{ file: string; code: string }> {
	const bundle = await rolldown({
		input: path.join(root, 'src/page.ts'),
		platform: 'browser',
		external: (id) => id !== '@ecopages/react/server' && /^(?:@ecopages\/|react|node:)/.test(id),
		resolve: { alias: { '@ecopages/react/server': packageEntry } },
		plugins,
	});
	try {
		const { output } = await bundle.write({ dir: path.join(root, 'dist'), minify: true });
		return { file: path.join(root, 'dist', output[0].fileName), code: output[0].code };
	} finally {
		await bundle.close();
	}
}

it('fails when no plugin replaced a module that declares a function', async () => {
	const { file, code } = await build([]);

	expect(code).toContain('SECRET_LITERAL');
	expect(() => assertNoServerCode([file])).toThrow(
		/page\.js holds the code of a server component or server function/,
	);
});

it('passes with a stub in place of the module', async () => {
	const { file, code } = await build([
		{
			name: 'stub',
			transform: (_code, id) =>
				id.endsWith('save.ts') ? { code: 'export const save = 1;', map: null } : undefined,
		},
	]);

	expect(code).not.toContain('SECRET_LITERAL');
	expect(() => assertNoServerCode([file])).not.toThrow();
});
