import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import type { EcoBuildPlugin } from '@ecopages/core/integration/build';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RolldownBuildAdapter } from '../../../../../core/src/build/rolldown/rolldown-build-adapter.ts';
import { createClientGraphBoundaryPlugin } from '../../client-graph/boundary-plugin.ts';
import * as server from '../index.ts';
import { createServerImportGuardPlugin, refuseDeclaringModule, SERVER_VALUES } from './import-guard.ts';

const packageEntry = path.resolve(path.dirname(path.fromFileUrl(import.meta.url)), '../index.ts');
let root: string;

beforeEach(() => {
	root = path.fromNative(realpathSync(mkdtempSync(path.join(os.tmpdir(), 'import-guard-'))));
	mkdirSync(path.join(root, 'node_modules/lib'), { recursive: true });
	writeFileSync(path.join(root, 'node_modules/lib/package.json'), '{ "name": "lib", "main": "index.js" }');
	writeFileSync(path.join(root, 'node_modules/lib/index.js'), `export * from '@ecopages/react/server';`);
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

/** Finds the package where an app would, and under an alias. */
const resolver: EcoBuildPlugin = {
	name: 'resolver',
	setup(build) {
		build.onResolve({ filter: /^(?:@ecopages\/react\/server|@rs)$/ }, () => ({ path: packageEntry }));
	},
};

/** Builds `entrypoints` for the browser, and returns the code of the scripts or the error of the build. */
async function scriptsOf(entrypoints: Record<string, string>, plugins: EcoBuildPlugin[]): Promise<string> {
	try {
		const result = await new RolldownBuildAdapter().build({
			environment: 'browser',
			entrypoints,
			outdir: path.join(root, 'dist'),
			root,
			target: 'browser',
			format: 'esm',
			writeToDisk: false,
			plugins,
		});
		if (!result.success) return JSON.stringify(result.logs);
		const scripts = result.outputs.filter((output) => output.path.endsWith('.js'));
		return scripts.map(({ content }) => content).join('\n');
	} catch (error) {
		return String(error);
	}
}

/** Builds a script that imports `save.ts`. */
async function build(source: string, { enabled = false, file = 'save.ts' } = {}): Promise<string> {
	writeFileSync(path.join(root, file), source);
	writeFileSync(path.join(root, 'page.ts'), `import * as save from './${file}'; console.log(save);`);
	return await scriptsOf({ page: path.join(root, 'page.ts') }, [resolver, createServerImportGuardPlugin(enabled)]);
}

const OFF = /while server components are off.*experimental: \{ serverComponents: true \}/;

describe('browser code that imports @ecopages/react/server', () => {
	it.each([
		['a call', `import { serverFunction } from '@ecopages/react/server'; export const a = serverFunction({});`],
		['another name', `import { serverFunction as sf } from '@ecopages/react/server'; export const a = sf({});`],
		['a namespace', `import * as rs from '@ecopages/react/server'; export const a = rs.serverFunction({});`],
		['a default import', `import rs from '@ecopages/react/server'; export const a = rs;`],
		['an import for its effect', `import '@ecopages/react/server'; export const a = 1;`],
		['a re-export', `export { serverFunction as open } from '@ecopages/react/server';`],
		['a re-export of all', `export * from '@ecopages/react/server';`],
		['a re-export as a namespace', `export * as rs from '@ecopages/react/server';`],
		['a dynamic import', `export const load = () => import('@ecopages/react/server');`],
		['a dynamic import of a template', 'export const load = () => import(`@ecopages/react/server`);'],
		[
			'a value beside a type',
			`import { type ServerFunction, serverFunction } from '@ecopages/react/server'; export const a: ServerFunction<undefined, 1> = serverFunction as never;`,
		],
	])('fails for %s, and names the file and the option', async (_name, source) => {
		const failure = await build(source);
		expect(failure).toMatch(/save\.ts brings '@ecopages\/react\/server' into browser code/);
		expect(failure).toMatch(OFF);
	});

	it.each([
		['an alias', `export { serverFunction } from '@rs';`],
		['an installed package', `export * from 'lib';`],
		['require()', `export const rs = require('@ecopages/react/server');`],
		['a specifier written with an escape', `export * from '@ecopages/react/\\x73erver';`],
	])('fails for %s', async (_name, source) => {
		expect(await build(source)).toMatch(OFF);
	});

	it('fails with the option on for a module nothing replaced', async () => {
		const failure = await build(`export { serverFunction } from '@ecopages/react/server';`, { enabled: true });
		expect(failure).toMatch(/save\.ts brings .* into browser code, where nothing it declares may run/);
	});

	it.each([
		[
			'a type import',
			`import type { ServerFunction } from '@ecopages/react/server'; export let a: ServerFunction<undefined, 1>;`,
		],
		[
			'names marked as types',
			`import { type ServerFunction } from '@ecopages/react/server'; export let a: ServerFunction<undefined, 1>;`,
		],
		[
			'a type without a mark',
			`import { ServerFunction } from '@ecopages/react/server'; export let a: ServerFunction<undefined, 1>;`,
		],
		['a type re-export', `export type { ServerFunction } from '@ecopages/react/server'; export let a = 1;`],
		[
			're-exported names marked as types',
			`export { type ServerFunction } from '@ecopages/react/server'; export let a = 1;`,
		],
		['an inline type import', `export let a: import('@ecopages/react/server').ServerFunction<undefined, 1>;`],
		['text about it', `export let a = "import { serverFunction } from '@ecopages/react/server'";`],
	])('takes %s', async (_name, source) => {
		const code = await build(source);
		expect(code).toContain('console.log');
		expect(code).not.toContain('middleware');
	});

	it('keeps an import of types alone out of the output when the compiler leaves imports as written', async () => {
		writeFileSync(path.join(root, 'tsconfig.json'), '{ "compilerOptions": { "verbatimModuleSyntax": true } }');
		const code = await build(
			`import { type ServerFunction } from '@ecopages/react/server'; export let a: ServerFunction<undefined, 1>;`,
		);
		expect(code).toContain('console.log');
		expect(code).not.toContain('react/server');
	});
});

describe('with the server-only code taken out before the guard', () => {
	const SAVE = `import { load } from './db.server';
import { anyone } from '@ecopages/core';
import { serverFunction } from '@ecopages/react/server';
export const save = serverFunction({ middleware: [anyone], handler: () => load() });`;

	/** Everything a module imports stays outside, as in a development compile. */
	const externalImports: EcoBuildPlugin = {
		name: 'external-imports',
		setup(build) {
			build.onResolve({ filter: /.*/ }, ({ path: id, importer }) =>
				importer ? { path: id, external: true } : undefined,
			);
		},
	};

	const core: EcoBuildPlugin = {
		name: 'core',
		setup(build) {
			build.onResolve({ filter: /^@ecopages\/core$/ }, ({ path: id }) => ({ path: id, external: true }));
			build.onResolve({ filter: /^@app\// }, ({ path: id }) => ({ path: path.join(root, id.slice(5)) }));
		},
	};

	/** Builds `entry` with a boundary in front: that of React, or one that does not know about server components. */
	async function buildWithBoundary(entry: string, plugins: EcoBuildPlugin[], ofReact = true): Promise<string> {
		writeFileSync(path.join(root, 'db.server.ts'), `export const load = () => 'SERVER_CODE';`);
		writeFileSync(path.join(root, 'save.ts'), SAVE);
		const file = path.join(root, entry);
		const boundary = createClientGraphBoundaryPlugin({
			projectRoot: root,
			absWorkingDir: root,
			entrypoint: { sourceKey: entry, filepath: file },
			replaceModule: ofReact ? async (_build, name, source) => refuseDeclaringModule(name, source) : undefined,
		});
		return await scriptsOf({ [path.parse(entry).name]: file }, [
			...plugins,
			boundary,
			createServerImportGuardPlugin(false),
		]);
	}

	it('fails for a function an island calls, whatever name the import has', async () => {
		for (const specifier of ['./save.ts', '@app/save.ts']) {
			writeFileSync(
				path.join(root, 'button.tsx'),
				`import { save } from '${specifier}'; export const click = () => save();`,
			);
			const failure = await buildWithBoundary('button.tsx', [core, resolver]);
			expect(failure).toMatch(/save\.ts brings/);
			expect(failure).toMatch(OFF);
		}
	});

	it.each([
		['React', true],
		['another Integration', false],
	])('fails for the module compiled alone in development by %s', async (_name, ofReact) => {
		const failure = await buildWithBoundary('save.ts', [externalImports], ofReact);
		expect(failure).toMatch(/save\.ts brings/);
		expect(failure).toMatch(OFF);
	});

	it('takes a Page that uses the module only in what runs on the server', async () => {
		writeFileSync(
			path.join(root, 'index.tsx'),
			`import { eco } from '@ecopages/core'; import { save } from './save.ts';
export default eco.page({ props: async () => ({ name: save.name }), render: () => null });`,
		);
		const code = await buildWithBoundary('index.tsx', [core, resolver]);
		expect(code).toContain('eco.page(');
		expect(code).not.toContain('save');
	});
});

it('knows each value the package exports', () => {
	expect([...SERVER_VALUES].sort()).toEqual(Object.keys(server).sort());
});
