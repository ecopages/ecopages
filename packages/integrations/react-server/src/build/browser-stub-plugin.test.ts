import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('@ecopages/core/integration', async (original) => ({
	...(await original<object>()),
	requireAppRuntime: () => ({ sourceKeys: { key: (file: string) => path.basename(file) } }),
}));

import { createBrowserStubPlugin } from './transform-plugin.ts';

let root: string;

beforeEach(() => {
	root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'browser-stub-')));
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

const FUNCTION = `import { serverFunction } from '@ecopages/react-server'; export const save = serverFunction({ middleware: [guard], handler: () => 'SERVER_CODE' });`;
const PLAIN_PART = `import { serverComponent } from '@ecopages/react-server'; export const Note = serverComponent({ input, render: () => null });`;

async function transform(name: string, source: string): Promise<string | undefined> {
	const file = path.join(root, name);
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, source);
	writeFileSync(path.join(root, 'package.json'), '{}');
	const app = { rootDir: root, absolutePaths: { srcDir: path.join(root, 'src') } } as unknown as Parameters<
		typeof createBrowserStubPlugin
	>[0];
	let result: string | undefined;
	const build = {
		resolve: async () => undefined,
		addWatchFile: () => undefined,
		transform: async (
			options: { filter: RegExp; exclude?: RegExp },
			handler: (code: string, id: string) => unknown,
		) => {
			if (!options.filter.test(file) || options.exclude?.test(file)) return;
			result = ((await handler(source, file)) as { code: string } | undefined)?.code;
		},
	};
	let running: Promise<void> | undefined;
	createBrowserStubPlugin(app).setup({
		...build,
		transform: (...args: Parameters<typeof build.transform>) => (running = build.transform(...args)),
	} as never);
	await running;
	return result;
}

it('puts a stub in place of a function in the app', async () => {
	const stub = await transform('src/save.ts', FUNCTION);
	expect(stub).toContain('save');
	expect(stub).not.toContain('SERVER_CODE');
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
