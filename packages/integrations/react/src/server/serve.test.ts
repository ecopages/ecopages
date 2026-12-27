import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import type { IntegrationRuntimeContext } from '@ecopages/core/integration';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { anyone } from '@ecopages/core';
import { serverFunction } from './index.ts';
import { createServeIntegration, type ReactServerBuildHooks } from './serve.ts';

let dist: string;
beforeEach(() => {
	dist = mkdtempSync(path.join(os.tmpdir(), 'react-server-serve-'));
	mkdirSync(path.join(dist, 'server'));
});
afterEach(() => rmSync(dist, { recursive: true, force: true }));

const countRoutes = (build?: Partial<ReactServerBuildHooks>) => {
	const context = {
		appConfig: { absolutePaths: { distDir: path.join(dist, 'client'), workDir: dist }, maxRequestBodySize: 1000 },
	} as unknown as IntegrationRuntimeContext;
	return createServeIntegration({ react: {} }, build as ReactServerBuildHooks | undefined).routes!(context).length;
};
const writeList = (functions: object[]) =>
	writeFileSync(path.join(dist, 'server/server-functions.json'), JSON.stringify({ version: 1, functions }));

it('gives development and a build a route before a function is declared, since one can be added', () => {
	expect(countRoutes({})).toBe(1);
});

it('gives a production start a route only when its build lists a callable function', () => {
	expect(countRoutes()).toBe(0);
	writeList([]);
	expect(countRoutes()).toBe(0);
	writeList([{ id: 'a' }]);
	expect(countRoutes()).toBe(1);
});

it('answers the first call to a function from its source, and in production mode only one the scripts name', async () => {
	const declare = (name: string) =>
		serverFunction({ middleware: [anyone], handler: () => name }, { id: name, name, file: 'src/a.ts' } as never);
	mkdirSync(path.join(dist, 'react-server'));
	writeFileSync(path.join(dist, 'react-server/server-functions.js'), 'export const serverFunctions = new Map();');
	const file = path.join(dist, 'a.ts');
	writeFileSync(file, '');
	const module: Record<string, unknown> = { first: declare('first') };
	const context = {
		appConfig: {
			absolutePaths: { distDir: path.join(dist, 'client'), workDir: dist },
			maxRequestBodySize: 1000,
			appRuntime: { moduleLoader: { importModule: async () => module } },
		},
	} as unknown as IntegrationRuntimeContext;
	const build = {
		findFunction: (_app: unknown, id: string) => (id in module ? { file, exportName: id } : undefined),
	} as unknown as ReactServerBuildHooks;
	const [route] = createServeIntegration({ react: {} }, build).routes!(context);
	const call = async (id: string) => {
		const request = new Request('http://app.test/', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' },
		});
		const response = (await route.handler({ request, params: { id }, locals: {} } as never)) as Response;
		return response.status === 200 ? ((await response.json()) as { value: unknown }).value : response.status;
	};
	expect(await call('first')).toBe('first');
	expect(await call('added')).toBe(404);
	module.added = declare('added');
	expect(await call('added')).toBe('added');

	vi.stubEnv('NODE_ENV', 'production');
	expect(await call('added')).toBe(404);
	writeList([{ id: 'added' }]);
	expect(await call('added')).toBe('added');
	expect(await call('first')).toBe(404);
	vi.unstubAllEnvs();

	delete module.first;
	expect(await call('first')).toBe(404);
});

it.each<[string, object[], RegExp | undefined]>([
	['without a guard stops the start', [], /late \(src\/late\.ts\): everyone .* could call late/],
	['with one lets it go on', [anyone], undefined],
])('a function the build did not see %s, and a seen one is not loaded', async (_name, middleware, message) => {
	const loaded: string[] = [];
	const load = (name: string) => async () => {
		loaded.push(name);
		return serverFunction({ middleware: middleware as never, handler: () => 1 }, {
			id: name,
			name,
			file: `src/${name}.ts`,
		} as never);
	};
	writeList([
		{ id: 'seen', checked: true },
		{ id: 'late', name: 'late', file: 'src/late.ts', checked: false },
	]);
	const serverFunctions = new Map([
		['seen', load('seen')],
		['late', load('late')],
	]);
	const context = {
		appConfig: {
			absolutePaths: { distDir: path.join(dist, 'client'), workDir: dist },
			appRuntime: { moduleLoader: { importModule: async () => ({ serverFunctions }) } },
		},
	} as unknown as IntegrationRuntimeContext;
	const start = async () => await createServeIntegration({ react: {} }).setup!(context);
	if (message) await expect(start()).rejects.toThrow(message);
	else await start();
	expect(loaded).toEqual(['late']);
});
