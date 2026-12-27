import { describe, expect, it } from 'vitest';
import { createDeclaredId, findDeclaredCalls } from './find-calls.ts';

const find = (source: string) => findDeclaredCalls('/app/src/parts/x.tsx', source);
const functions = `import { anyone } from '@ecopages/core'; import { serverFunction } from '@ecopages/react/server';\n`;
const parts = `import { serverComponent } from '@ecopages/react/server';\n`;

describe('findDeclaredCalls', () => {
	it('finds parts and functions, also under another local name', () => {
		const calls = find(
			`import { anyone } from '@ecopages/core'; import { serverComponent as part, serverFunction } from '@ecopages/react/server';
export type Props = { id: string };
export const Panel = part({ render: () => null });
export const save = serverFunction({ middleware: [anyone], handler: async () => 1 });`,
		);
		expect(calls.map(({ kind, exportName }) => [kind, exportName])).toEqual([
			['serverComponent', 'Panel'],
			['serverFunction', 'save'],
		]);
	});

	it.each([
		[
			'a namespace import',
			`import * as rs from '@ecopages/react/server';\nexport const save = rs.serverFunction({});`,
		],
		['another name', `${functions}const sf = serverFunction;\nexport const save = sf({});`],
		['a wrapper that takes it', `${functions}export const save = wrap(serverFunction);`],
		['a re-export', `export { serverFunction as sf } from '@ecopages/react/server';`],
		['a re-export of all', `export * from '@ecopages/react/server';`],
		['a local export', `${functions}export { serverFunction };`],
	])('refuses %s, under which it would find no call', (_name, source) => {
		expect(() => find(source)).toThrow(
			/x\.tsx:\d+:\d+: .*import \{ serverFunction \} from '@ecopages\/react\/server'/,
		);
	});

	it('leaves alone other names of the package, and keys called like its functions', () => {
		expect(
			find(
				`import { type ServerFunction } from '@ecopages/react/server';
${functions}export const save = serverFunction({ middleware: [anyone], handler: () => ({ serverFunction: 1 }) });
export type Save = typeof save;`,
			),
		).toHaveLength(1);
	});

	it('leaves alone a function of the same name from another package', () => {
		expect(find(`import { serverFunction } from './mine';\nserverFunction({});`)).toEqual([]);
	});

	it.each([
		[
			'a function with no middleware',
			`${functions}export const save = serverFunction({ handler: async () => 1 });`,
			/2:36: everyone who can reach the app could call save.*createGuard/,
		],
		[
			'options the build cannot read',
			`${functions}const o = {};\nexport const save = serverFunction(o);`,
			/object literal/,
		],
		[
			'a refresh the build cannot read',
			`${parts}const refresh = {};\nexport const Panel = serverComponent({ refresh, render: () => null });`,
			/3:\d+: refresh of Panel .*object literal.*"middleware"/,
		],
		[
			'a refresh with no middleware',
			`${parts}export const Panel = serverComponent({ refresh: {}, render: () => null });`,
			/could call the refresh of Panel/,
		],
		[
			'an empty middleware list',
			`${functions}export const save = serverFunction({ middleware: [], handler: async () => 1 });`,
			/could call save/,
		],
		[
			'a middleware list the build cannot read',
			`${functions}export const save = serverFunction({ middleware, handler: async () => 1 });`,
			/array literal.*composeMiddleware/,
		],
		[
			'a spread in the middleware list',
			`${functions}export const save = serverFunction({ middleware: [...common], handler: async () => 1 });`,
			/array literal/,
		],
		[
			'spread options',
			`${parts}const o = {};\nexport const Panel = serverComponent({ ...o, render: () => null });`,
			/spread/,
		],
		[
			'a function declared inside a component',
			`${functions}export function Page() { const save = serverFunction({ middleware: [anyone], handler: async () => 1 }); }`,
			/top-level "export const"/,
		],
		[
			'a call that is not exported',
			`${parts}const Panel = serverComponent({ render: () => null });`,
			/top-level "export const"/,
		],
		[
			'another value export',
			`${parts}export const Panel = serverComponent({ render: () => null });\nexport const LIMIT = 3;`,
			/3:1: LIMIT cannot be exported beside Panel: .*serverComponent\(\)\. Move it to a file of its own/,
		],
		[
			'a default export',
			`${parts}export const Panel = serverComponent({ render: () => null });\nexport default Panel;`,
			/A default export cannot be exported beside Panel/,
		],
		[
			"a declaration in a 'use client' file",
			`'use client';\n${functions}export const save = serverFunction({ middleware: [anyone], handler: async () => 1 });`,
			/1:1: A file with 'use client' .*serverFunction\(\)/,
		],
		[
			"'use server' at the top of a file",
			`'use server';\nexport async function save() {}`,
			/1:1: 'use server' .*serverFunction\(\)/,
		],
		[
			"'use server' in a function",
			`export async function save() { 'use server'; }`,
			/'use server' .*serverFunction\(\)/,
		],
	])('refuses %s', (_name, source, message) => {
		expect(() => find(source)).toThrow(message);
	});

	it('names a part by its file and export', () => {
		expect(createDeclaredId('src/a.tsx', 'A')).toBe(createDeclaredId('src/a.tsx', 'A'));
		expect(createDeclaredId('src/a.tsx', 'A')).not.toBe(createDeclaredId('src/a.tsx', 'B'));
	});
});
