import { createTestAppConfig } from '@ecopages/testing';
import type { EcoBuildPlugin } from '@ecopages/core/integration/build';
import { SourceMap } from 'node:module';
import { describe, expect, it } from 'vitest';
import {
	createLazyImportPlugin,
	createLazyModuleIdPlugin,
	createServerOnlyCodePlugin,
	createSolidCompilerPlugin,
} from './compiler-plugins.ts';

type Transformed = { code: string; map?: unknown };
type Transform = (code: string, id: string) => Promise<Transformed | string | undefined>;

/** Runs the transform a plugin registers, for the ids its filter takes. */
function transformOf(plugin: EcoBuildPlugin, builder: object = {}): Transform {
	const transforms: Transform[] = [];
	void plugin.setup({
		...builder,
		transform: ({ filter, exclude }: { filter: RegExp; exclude?: RegExp }, callback: Transform) => {
			transforms.push(async (code, id) =>
				filter.test(id) && !exclude?.test(id) ? callback(code, id) : undefined,
			);
		},
	} as unknown as Parameters<EcoBuildPlugin['setup']>[0]);
	return transforms[0]!;
}

const owns = (file: string) => file.endsWith('.solid.tsx');
const codeOf = (result: Transformed | string | undefined) =>
	typeof result === 'string' ? result : (result?.code ?? '');

describe('Solid compiler plugins', () => {
	const source = 'export const View = (props: { name: string }) => <p class="a">{props.name}</p>;';

	it('compiles a module to strings for the server and to DOM calls for the browser', async () => {
		const server = codeOf(
			await transformOf(createSolidCompilerPlugin('server', { owns }))(source, '/app/a.solid.tsx'),
		);
		const browser = codeOf(
			await transformOf(createSolidCompilerPlugin('browser', { owns }))(source, '/app/a.solid.tsx'),
		);

		expect(server).toContain('ssrHydrationKey');
		expect(browser).toContain('getNextElement');
	});

	it('compiles the module behind a query under its file name', async () => {
		const transform = transformOf(createSolidCompilerPlugin('server', { owns }));

		expect(codeOf(await transform(source, '/app/a.solid.tsx?eco=1'))).toContain('ssrHydrationKey');
	});

	it.each(['/app/a.react.tsx', '/app/node_modules/pkg/a.solid.tsx', '/app/a.ts'])('leaves %s alone', async (id) => {
		expect(await transformOf(createSolidCompilerPlugin('server', { owns }))(source, id)).toBeUndefined();
		expect(await transformOf(createServerOnlyCodePlugin({ owns }))(source, id)).toBeUndefined();
	});

	it('names the file of a module that does not parse', async () => {
		const transform = transformOf(createSolidCompilerPlugin('server', { owns }));

		await expect(transform('const a = <p>;', '/app/a.solid.tsx')).rejects.toThrow('a.solid.tsx');
	});

	it('takes the server-only options of a Page out of the browser form and keeps the source map right', async () => {
		const page = [
			"import { eco } from '@ecopages/core';",
			"import { readSecret } from './secret.server.ts';",
			'export default eco.page({',
			'	props: async () => ({ secret: await readSecret() }),',
			'	render: () => <button onClick={() => markHere()}>Go</button>,',
			'});',
		].join('\n');
		const removed = await transformOf(createServerOnlyCodePlugin({ owns }))(page, '/app/a.solid.tsx');
		const { code, map } = removed as Transformed;

		expect(code).not.toContain('readSecret');
		const line = code.split('\n').findIndex((text) => text.includes('markHere'));
		const column = code.split('\n')[line]!.indexOf('markHere');
		const payload = typeof map === 'string' ? JSON.parse(map) : JSON.parse(JSON.stringify(map));
		expect(new SourceMap(payload).findEntry(line, column)).toMatchObject({ originalLine: 4 });
	});

	it('exposes each import of lazy it can read to the browser build, also from a module without JSX and from a package', async () => {
		const exposed: string[] = [];
		const transform = transformOf(createLazyImportPlugin(), {
			exposeImport: async (specifier: string) => void exposed.push(specifier),
		});

		await transform(
			"import { lazy } from 'solid-js';\nlazy(() => import('./a'));\nlazy(load);\nlazy(() => import('./b'));",
			'/app/node_modules/pkg/routes.js',
		);

		expect(exposed).toEqual(['./a', './b']);
	});

	it('parses preserved JSX in Solid MDX modules to strip server-only code and wire lazy() calls', async () => {
		const ownsMdx = (file: string) => file.endsWith('.mdx');
		const mdxJsx = [
			"import { lazy } from 'solid-js';",
			"import { readSecret } from './secret.server.ts';",
			"const Chart = lazy(() => import('./chart'));",
			'export function unused() { return readSecret(); }',
			'export default function MDXContent() { return <section><Chart /></section>; }',
		].join('\n');

		const stripped = codeOf(
			await transformOf(createServerOnlyCodePlugin({ owns: ownsMdx, mdxExtensions: ['.mdx'] }))(
				mdxJsx,
				'/app/src/pages/guide.mdx',
			),
		);
		expect(stripped).not.toContain('readSecret');
		expect(stripped).toContain('<Chart />');

		const exposed: string[] = [];
		await transformOf(createLazyImportPlugin(['.mdx']), {
			exposeImport: async (specifier: string) => void exposed.push(specifier),
		})(mdxJsx, '/app/src/pages/guide.mdx');
		expect(exposed).toEqual(['./chart']);

		const appConfig = await createTestAppConfig({ rootDir: '/app' });
		const stamped = codeOf(
			await transformOf(createLazyModuleIdPlugin(appConfig, ['.mdx']))(mdxJsx, '/app/src/pages/guide.mdx'),
		);
		expect(stamped).toContain('"src/pages/guide.mdx?import=./chart"');
	});
});
