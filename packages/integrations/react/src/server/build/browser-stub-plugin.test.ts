import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('@ecopages/core/integration', async (original) => ({
	...(await original<object>()),
	requireAppRuntime: () => ({ sourceKeys: { key: (file: string) => path.basename(file) } }),
}));

import { mdxDocuments } from './documents.test-helpers.ts';
import { createBrowserStubPlugin, createServerIdentityPlugin } from './transform-plugin.ts';

let root: string;

beforeEach(() => {
	root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'browser-stub-')));
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

const FUNCTION = `import { serverFunction } from '@ecopages/react/server'; export const save = serverFunction({ middleware: [guard], handler: () => 'SERVER_CODE' });`;
const PLAIN_PART = `import { serverComponent } from '@ecopages/react/server'; export const Note = serverComponent({ input, render: () => null });`;

type Result = { code: string; map: unknown };

/** Runs the plugin on `name`, whose `code` other plugins may have changed. */
async function run(
	name: string,
	source: string,
	code = source,
	createPlugin: typeof createBrowserStubPlugin = createBrowserStubPlugin,
): Promise<Result | undefined> {
	const file = path.join(root, name);
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, source);
	writeFileSync(path.join(root, 'package.json'), '{}');
	const app = {
		rootDir: root,
		integrations: [],
		absolutePaths: { srcDir: path.join(root, 'src') },
	} as unknown as Parameters<typeof createBrowserStubPlugin>[0];
	let result: Result | undefined;
	const build = {
		resolve: async () => undefined,
		addWatchFile: () => undefined,
		transform: async (
			options: { filter: RegExp; exclude?: RegExp },
			handler: (code: string, id: string) => unknown,
		) => {
			if (!options.filter.test(file) || options.exclude?.test(file)) return;
			result = (await handler(code, file)) as Result | undefined;
		},
	};
	let running: Promise<void> | undefined;
	createPlugin(app, mdxDocuments).setup({
		...build,
		transform: (...args: Parameters<typeof build.transform>) => (running = build.transform(...args)),
	} as never);
	await running;
	return result;
}

const transform = async (name: string, source: string) => (await run(name, source))?.code;

it('puts a stub in place of a function in the app', async () => {
	const stub = await transform('src/save.ts', FUNCTION);
	expect(stub).toContain('save');
	expect(stub).not.toContain('SERVER_CODE');
});

it('reads what the author wrote when another plugin already took the server imports out', async () => {
	const pruned = `export const save = serverFunction({ handler: () => 'SERVER_CODE' }); const KEY = 'SERVER_CODE';`;
	const stub = await run('src/save.ts', FUNCTION, pruned);
	expect(stub?.code).toContain('serverFunctionReference(');
	expect(stub?.code).not.toContain('SERVER_CODE');
});

it('reads React elements only from a function whose code makes them, as the stand-in of a Page sends them', async () => {
	const source = `import { serverFunction } from '@ecopages/react/server'; const list = () => <ul />;
		export const show = serverFunction({ middleware: [guard], handler: () => list() });
		export const count = serverFunction({ middleware: [guard], handler: () => 1 });`;
	const stub = await transform('src/list.tsx', source);
	expect(stub).toMatch(/show = .*"show", readFlightResponse\)/);
	expect(stub).toMatch(/count = .*"count"\)/);
	const standIn = await run('src/list.tsx', source, source, createServerIdentityPlugin);
	expect(standIn?.code).toContain('show = flight.answer(server.show)');
	expect(standIn?.code).toContain('count = server.count;');
});

it('has a source map of its own, so that of the server module does not stay', async () => {
	expect((await run('src/save.ts', FUNCTION))?.map).toEqual({ version: 3, sources: [], names: [], mappings: '' });
});

it('refuses a function in a file it does not search, which nobody could call', async () => {
	await expect(transform('elsewhere/save.ts', FUNCTION)).rejects.toThrow(
		/save\.ts declares save, .*finds functions only in/,
	);
	expect(await transform('elsewhere/note.tsx', PLAIN_PART)).toContain('Note');
});

it('refuses a declaration in an installed package', async () => {
	await expect(transform('node_modules/lib/save.ts', FUNCTION)).rejects.toThrow(/save in an installed package/);
	await expect(transform('node_modules/lib/note.tsx', PLAIN_PART)).rejects.toThrow(/Note in an installed package/);
});

it('lets a stub of parts alone take its own hot updates in development', async () => {
	expect(await transform('src/note.tsx', PLAIN_PART)).not.toContain('acceptModule');
	vi.stubEnv('NODE_ENV', 'development');
	try {
		expect(await transform('src/note.tsx', PLAIN_PART)).toContain(`register(Note, import.meta.url, 'Note');`);
		expect(await transform('src/save.ts', FUNCTION)).not.toContain('acceptModule');
	} finally {
		vi.unstubAllEnvs();
	}
});
