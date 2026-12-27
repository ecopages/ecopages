import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@ecopages/core/integration', async (original) => ({
	...(await original<object>()),
	requireAppRuntime: () => ({ sourceKeys: { key: (file: string) => path.basename(file) } }),
}));

import { anyone, createGuard } from '@ecopages/core';
import { serverFunction } from '../index.ts';
import { createServerComponents } from '../plugin.ts';
import { callableFunctionsPath, type CallableFunctionsFile } from '../runtime/callable-functions-file.ts';
import { describeCallableFunctions, writeCallableFunctions } from './callable-functions.ts';
import { mdxDocuments } from './documents.test-helpers.ts';
import { definePartRefresh } from '../runtime/server-function.ts';
import { createDeclaredId } from './find-calls.ts';
import { findServerFunction, findServerFunctions, writeFunctionRegistry } from './function-registry.ts';
import { readBrowserStub } from './transform-plugin.ts';

let root: string;

afterEach(() => rmSync(root, { recursive: true, force: true }));

it('finds functions and refreshable parts in the app and in a linked package, and in no installed one', () => {
	root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'function-registry-')));
	const write = (name: string, source: string) => {
		mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
		writeFileSync(path.join(root, name), source);
	};
	const declare = (name: string) =>
		`import { anyone } from '@ecopages/core'; import { serverFunction } from '@ecopages/react/server'; export const ${name} = serverFunction({ middleware: [anyone], handler: () => 1 });`;
	write(
		'app/package.json',
		JSON.stringify({ dependencies: { shared: 'workspace:*', compiled: '*', installed: '1.0.0' } }),
	);
	write(
		'compiled/package.json',
		JSON.stringify({
			name: 'compiled',
			exports: { './save': { types: './src/save.ts', default: './dist/save.js' } },
		}),
	);
	write('compiled/dist/save.js', declare('built'));
	write('shared/dist/old.js', declare('stale'));
	write('app/src/save.ts', declare('save'));
	write(
		'app/src/part.tsx',
		`import { serverComponent } from '@ecopages/react/server'; export const Live = serverComponent({ input, refresh: { middleware: [guard], check: 'any-props' }, render: () => null }); export const Plain = serverComponent({ input, render: () => null });`,
	);
	write('shared/package.json', JSON.stringify({ name: 'shared' }));
	write('shared/src/load.ts', declare('load'));
	write('shared/node_modules/deep/index.ts', declare('deep'));
	write(
		'shared/src/load.test.ts',
		`import { serverFunction } from '@ecopages/react/server'; it('x', () => serverFunction({}));`,
	);
	write('app/node_modules/installed/package.json', JSON.stringify({ name: 'installed' }));
	write('app/node_modules/installed/index.ts', declare('hidden'));
	symlinkSync(path.join(root, 'shared'), path.join(root, 'app/node_modules/shared'));
	symlinkSync(path.join(root, 'compiled'), path.join(root, 'app/node_modules/compiled'));

	const app = {
		rootDir: path.join(root, 'app'),
		absolutePaths: { srcDir: path.join(root, 'app/src'), workDir: path.join(root, 'app/.eco') },
	} as unknown as Parameters<typeof writeFunctionRegistry>[0];
	const registry = readFileSync(writeFunctionRegistry(app), 'utf8');
	expect([...registry.matchAll(/import\("(.+?)"\)\)\.(\w+)/g)].map(([, file, name]) => `${name} ${file}`)).toEqual([
		'Live ../../src/part.tsx',
		'save ../../src/save.ts',
		'built ../../../compiled/dist/save.js',
		'load ../../../shared/src/load.ts',
	]);
});

it.each(['src/dist/save.ts', 'src/save.test.ts', 'src/.generated/save.ts'])(
	'refuses a stub for %s, where the build does not look for functions',
	async (name) => {
		root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'function-registry-')));
		const file = path.join(root, name);
		const source = `import { anyone } from '@ecopages/core'; import { serverFunction } from '@ecopages/react/server'; export const save = serverFunction({ middleware: [anyone], handler: () => 1 });`;
		mkdirSync(path.dirname(file), { recursive: true });
		writeFileSync(path.join(root, 'package.json'), '{}');
		writeFileSync(file, source);
		const app = {
			rootDir: root,
			absolutePaths: { srcDir: path.join(root, 'src'), workDir: path.join(root, '.eco') },
		} as unknown as Parameters<typeof writeFunctionRegistry>[0];
		const build = { addWatchFile: () => undefined, resolve: async () => undefined };

		await expect(readBrowserStub(app, build, file, source, mdxDocuments)).rejects.toThrow(
			/declares save, and the build finds functions only in/,
		);
		expect(findServerFunctions(app)).toEqual([]);
	},
);

it('lists as callable only the functions a script of the build names, with their file and who may call them', () => {
	root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'callable-functions-')));
	const write = (name: string, source: string) => {
		mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
		writeFileSync(path.join(root, name), source);
		return path.join(root, name);
	};
	write('package.json', '{}');
	write(
		'src/orders.ts',
		`import { anyone } from '@ecopages/core'; import { serverFunction } from '@ecopages/react/server';
export const read = serverFunction({ middleware: [session,
	requireRole('editor')], handler: () => 1 });
export const lazy = serverFunction({ middleware: [session, requireUser], handler: () => 1 });
export const wipe = serverFunction({ middleware: [anyone], handler: () => 1 });`,
	);
	write(
		'src/live.tsx',
		`import { serverComponent } from '@ecopages/react/server'; export const Live = serverComponent({ refresh: { middleware: [anyone, log] }, render: () => null });`,
	);
	const app = {
		rootDir: root,
		absolutePaths: {
			srcDir: path.join(root, 'src'),
			workDir: path.join(root, '.eco'),
			distDir: path.join(root, 'dist/client'),
		},
	} as unknown as Parameters<typeof writeFunctionRegistry>[0];
	const declared = findServerFunctions(app);
	const idOf = (name: string) => declared.find(({ exportName }) => exportName === name)!.id;
	const script = write(
		'dist/client/page.js',
		`call("${idOf('read')}");call("${idOf('lazy')}");part("${idOf('Live')}")`,
	);

	const guard = createGuard((_context, next) => next());
	const plain = (_context: unknown, next: () => Promise<Response>) => next();
	const define = (name: string, middleware: unknown[]) =>
		serverFunction({ middleware: middleware as never, handler: () => 1 }, {
			id: idOf(name),
			name,
			file: 'x.ts',
		} as never);
	define('read', [plain, guard]);
	define('Live', [anyone, plain]);
	writeCallableFunctions(app, [script, write('dist/client/page.css', idOf('wipe'))]);

	const { functions } = JSON.parse(readFileSync(callableFunctionsPath(app), 'utf8')) as CallableFunctionsFile;
	expect(functions).toEqual([
		{
			id: idOf('Live'),
			name: 'Live',
			kind: 'refresh',
			file: 'live.tsx',
			callers: 'anyone',
			checksInput: false,
			checked: true,
		},
		{
			id: idOf('read'),
			name: 'read',
			kind: 'function',
			file: 'orders.ts',
			callers: ["requireRole('editor')"],
			checksInput: false,
			checked: true,
		},
		{
			id: idOf('lazy'),
			name: 'lazy',
			kind: 'function',
			file: 'orders.ts',
			callers: ['session', 'requireUser'],
			checksInput: false,
			checked: false,
		},
	]);
	expect(
		describeCallableFunctions(
			functions,
			declared.filter(({ exportName }) => exportName === 'wipe'),
		),
	).toBe(
		[
			'The browser can call these functions:',
			'  refresh of Live (live.tsx): anyone',
			"  read (orders.ts): requireRole('editor')",
			'  lazy (orders.ts): session, requireUser, checked when the server starts',
			'Not callable, since no script of the app calls them: wipe (orders.ts)',
		].join('\n'),
	);
	const refresh = { id: 'a', name: 'Live', kind: 'refresh', file: 'live.tsx', callers: ['requireUser'] } as const;
	const describeOne = (checksInput: boolean) =>
		describeCallableFunctions([{ ...refresh, callers: [...refresh.callers], checksInput, checked: true }], []);
	expect(describeOne(false)).toContain('refresh of Live (live.tsx): requireUser, with any props');
	expect(describeOne(true)).not.toContain('any props');
});

it('reads from the module that ran whether a refresh checks its props, where the source does not tell', () => {
	root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'evaluated-check-')));
	mkdirSync(path.join(root, 'src'));
	writeFileSync(path.join(root, 'package.json'), '{}');
	writeFileSync(
		path.join(root, 'src/order.tsx'),
		`import { serverComponent } from '@ecopages/react/server'; import { policy } from './policy'; export const Order = serverComponent({ refresh: { middleware: [guard], check: policy }, render: () => null });`,
	);
	const app = {
		rootDir: root,
		absolutePaths: { srcDir: path.join(root, 'src'), workDir: path.join(root, '.eco'), distDir: root },
	} as unknown as Parameters<typeof writeFunctionRegistry>[0];
	const id = createDeclaredId('order.tsx', 'Order');
	const script = path.join(root, 'page.js');
	writeFileSync(script, `part("${id}")`);
	const checks = () => {
		writeCallableFunctions(app, [script]);
		const { functions } = JSON.parse(readFileSync(callableFunctionsPath(app), 'utf8')) as CallableFunctionsFile;
		return functions[0]!.checksInput;
	};
	const run = (check?: () => void) =>
		definePartRefresh(() => null, {
			identity: { id, name: 'Order', file: 'order.tsx' } as never,
			middleware: [createGuard((_context, next) => next())],
			input: undefined,
			check,
			handler: () => null,
		});

	run();
	expect(checks()).toBe(false);
	run(() => undefined);
	expect(checks()).toBe(true);
});

it('finds a function beside a file that declares wrongly, whose error comes up only for an id no file has', () => {
	root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'broken-neighbour-')));
	mkdirSync(path.join(root, 'src'));
	writeFileSync(path.join(root, 'package.json'), '{}');
	const declare = (name: string) =>
		`import { anyone } from '@ecopages/core'; import { serverFunction } from '@ecopages/react/server'; export const ${name} = serverFunction({ middleware: [anyone], handler: () => 1 });`;
	writeFileSync(path.join(root, 'src/a.ts'), `${declare('edited')} export const helper = 1;`);
	writeFileSync(path.join(root, 'src/b.ts'), declare('save'));
	const app = { rootDir: root, absolutePaths: { srcDir: path.join(root, 'src') } } as unknown as Parameters<
		typeof writeFunctionRegistry
	>[0];

	expect(findServerFunction(app, createDeclaredId('b.ts', 'save'))?.exportName).toBe('save');
	expect(() => findServerFunction(app, createDeclaredId('a.ts', 'edited'))).toThrow(
		'helper cannot be exported beside edited',
	);
});

it('needs a server for the functions the browser scripts call, not for every declared one', () => {
	root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'server-requirements-')));
	const write = (name: string, source: string) => {
		mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
		writeFileSync(path.join(root, name), source);
		return path.join(root, name);
	};
	write('package.json', '{}');
	const file = write(
		'src/admin.ts',
		`import { anyone } from '@ecopages/core'; import { serverFunction } from '@ecopages/react/server';
export const wipe = serverFunction({ middleware: [anyone], handler: () => 1 });
export const read = serverFunction({ middleware: [anyone], handler: () => 1 });`,
	);
	const app = {
		rootDir: root,
		absolutePaths: {
			srcDir: path.join(root, 'src'),
			distDir: path.join(root, 'dist/client'),
			workDir: path.join(root, '.eco'),
		},
	} as unknown as Parameters<typeof writeFunctionRegistry>[0];
	const components = createServerComponents({}, mdxDocuments);
	const read = findServerFunctions(app).find(({ exportName }) => exportName === 'read')!;

	components.browserBuilt(app, [write('dist/client/other.js', 'export {};')]);
	expect(components.serverRequirements()).toEqual([]);

	components.browserBuilt(app, [write('dist/client/page.js', `call("${read.id}")`)]);
	expect(components.serverRequirements()).toEqual([{ source: file, reason: 'declares the server function read' }]);
});
