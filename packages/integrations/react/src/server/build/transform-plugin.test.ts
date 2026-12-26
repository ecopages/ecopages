import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it } from 'vitest';
import { mdxDocuments } from './documents.test-helpers.ts';
import { createBrowserStub } from './browser-stubs.ts';
import { findDeclaredCalls } from './find-calls.ts';
import { walkServerModule } from './server-walk.ts';

const roots: string[] = [];

afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function writeApp(files: Record<string, string>) {
	const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'react-server-')));
	roots.push(root);
	for (const [name, source] of Object.entries(files)) {
		mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
		writeFileSync(path.join(root, name), source);
	}
	const watched: string[] = [];
	const build = {
		addWatchFile: (file: string) => void watched.push(path.relative(root, file)),
		resolve: async () => undefined,
	};
	const find = async (entry: string) =>
		(await walkServerModule(build, path.join(root, entry), mdxDocuments)).clientModules.map(({ file, names }) =>
			[path.relative(root, file), ...(names ?? [])].join(' '),
		);
	return { find, watched };
}

const PART = `import { serverComponent } from '@ecopages/react/server';\n`;
const part = (imports: string, jsx: string) =>
	`${PART}${imports}\nexport const Panel = serverComponent({ input, render: () => ${jsx} });`;

describe('walkServerModule', () => {
	it('finds the client modules of an installed package, whose own hooks it leaves to React', async () => {
		const { find } = writeApp({
			'package.json': '{}',
			'part.tsx': part(`import { Card } from 'kit';`, '<Card />'),
			'node_modules/kit/package.json': JSON.stringify({
				name: 'kit',
				exports: { 'react-server': './server.js', default: './browser.js' },
			}),
			'node_modules/kit/server.js': `import { useState } from 'react'; import { Button } from './button.js'; const lazy = require('./legacy.cjs'); export const Card = () => { useState(0); lazy(); return Button; };`,
			'node_modules/kit/browser.js': `'use client'; export const Card = () => null;`,
			'node_modules/kit/button.js': `'use client'; export const Button = () => null;`,
			'node_modules/kit/legacy.cjs': `'use client'; module.exports = () => null;`,
		});
		expect(await find('part.tsx')).toEqual(['node_modules/kit/button.js', 'node_modules/kit/legacy.cjs']);
	});

	it('finds client modules behind server modules, and stops at each', async () => {
		const { find, watched } = writeApp({
			'part.tsx': part(
				`import { Table } from './table.tsx'; import type { T } from './types.tsx'; import './part.css';`,
				'<Table />',
			),
			'types.tsx': `'use client'; export type T = 1;`,
			'table.tsx': `import { Sort } from './sort.tsx'; import { db } from './db.ts'; const lazy = () => import('./menu.tsx'); export const Table = () => { db(); lazy(); return <Sort />; };`,
			'db.ts': `import 'node:fs'; import pg from 'pg'; export const db = () => pg;`,
			'sort.tsx': `'use client'; import './behind.tsx'; export const Sort = () => null;`,
			'behind.tsx': `'use client'; export const Behind = () => null;`,
			'menu.tsx': `import { eco } from '@ecopages/core'; export const Menu = eco.component({ island: true, render: () => null });`,
		});
		expect(await find('part.tsx')).toEqual(['menu.tsx Menu', 'sort.tsx']);
		expect([...watched].sort()).toEqual(['db.ts', 'menu.tsx', 'sort.tsx', 'table.tsx']);
	});

	it('follows only the names a part uses, through a barrel and a namespace', async () => {
		const ui = {
			'ui.tsx': `export { Card } from './card.tsx'; export * from './button.tsx';`,
			'card.tsx': `export const Card = () => <p />;`,
			'button.tsx': `import { useState } from 'react'; export function Button() { useState(0); return <button onClick={() => {}} />; }`,
		};
		expect(
			await writeApp({ ...ui, 'part.tsx': part(`import { Card } from './ui.tsx';`, '<Card />') }).find(
				'part.tsx',
			),
		).toEqual([]);
		expect(
			await writeApp({ ...ui, 'part.tsx': part(`import * as ui from './ui.tsx';`, '<ui.Card />') }).find(
				'part.tsx',
			),
		).toEqual([]);
		await expect(
			writeApp({ ...ui, 'part.tsx': part(`import { Button } from './ui.tsx';`, '<Button />') }).find('part.tsx'),
		).rejects.toThrow(/button\.tsx:1:\d+: Button uses useState\(\).*island: true/);
	});

	it('names the document that does not compile, not the module that imports it', async () => {
		const { find } = writeApp({
			'part.tsx': part(`import Notes from './notes.mdx';`, '<Notes />'),
			'notes.mdx': `# Notes {`,
		});
		await expect(find('part.tsx')).rejects.toThrow(/notes\.mdx does not compile: /);
	});

	it('finds what a document renders', async () => {
		const { find } = writeApp({
			'part.tsx': part(`import Notes from './notes.mdx';`, '<Notes />'),
			'notes.mdx': `import { Menu } from './menu.tsx'\n\n# Notes\n\n<Menu />\n`,
			'menu.tsx': `'use client'; export const Menu = () => null;`,
		});
		expect(await find('part.tsx')).toEqual(['menu.tsx']);
	});

	it('ends on an import cycle', async () => {
		const { find } = writeApp({
			'a.tsx': `import { B } from './b.tsx'; export const A = () => <B />;`,
			'b.tsx': `import { A } from './a.tsx'; export const B = () => <A />;`,
		});
		expect(await find('a.tsx')).toEqual([]);
	});

	it.each([
		[
			'a hook in the part',
			part(`import { useState } from 'react';`, 'useState(1)'),
			/part\.tsx:3:\d+: Panel uses useState\(\)/,
		],
		[
			'a hook of the React namespace',
			part(`import React from 'react';`, 'React.useEffect(() => {})'),
			/Panel uses useEffect\(\)/,
		],
		[
			'a hook behind a custom hook',
			part(`import { useCart } from './cart.ts';`, 'useCart()'),
			/cart\.ts:1:\d+: useCart uses useState\(\)/,
		],
		['an event handler', part('', '<button onClick={() => {}} />'), /Panel uses onClick on <button>/],
		[
			'a handler in a helper of the same file',
			`${part('', '<Row />')}\nconst Row = () => <a onClick={go} />;`,
			/part\.tsx:4:19: Row uses onClick on <a>/,
		],
	])('refuses %s, and names the component and the fix', async (_name, source, message) => {
		const { find } = writeApp({
			'part.tsx': source,
			'cart.ts': `import { useState } from 'react'; export const useCart = () => useState([]);`,
		});
		await expect(find('part.tsx')).rejects.toThrow(message);
		await expect(find('part.tsx')).rejects.toThrow(
			/Make the component that needs it an island: eco\.component\(\{ island: true/,
		);
	});

	it('leaves alone the hooks React runs in a server component', async () => {
		const { find } = writeApp({
			'part.tsx': part(`import { use, useId, useMemo } from 'react';`, 'useMemo(() => use(load(useId())), [])'),
		});
		expect(await find('part.tsx')).toEqual([]);
	});

	it('leaves alone a function a server component takes under a name that starts with on', async () => {
		const { find } = writeApp({
			'part.tsx': part(`import { List } from './list.tsx';`, '<List onEmpty={() => <p />} />'),
			'list.tsx': `export const List = ({ onEmpty }) => onEmpty();`,
		});
		expect(await find('part.tsx')).toEqual([]);
	});
});

describe('islands in a server component', async () => {
	const ECO = `import { eco } from '@ecopages/core';\n`;
	const island = (name: string) =>
		`const ${name} = eco.component({ island: true, render: () => <button onClick={go} /> });`;

	it('names each island a part uses, and reads the other exports of its file as server code', async () => {
		const files = {
			'part.tsx': part(`import { Row } from './row.tsx'; import Menu from './menu.tsx';`, '<><Row /><Menu /></>'),
			'row.tsx': `${ECO}export ${island('Sort')} export ${island('Other')} export const Row = () => <tr><Sort /></tr>;`,
			'menu.tsx': `${ECO}${island('Menu')} export default Menu;`,
		};
		expect(await writeApp(files).find('part.tsx')).toEqual(['menu.tsx default', 'row.tsx Sort']);
	});

	it('leaves a component without the option to the server, with what is wrong in it', async () => {
		const button = `${ECO}export const Buy = eco.component({ render: () => <button onClick={go} /> });`;
		await expect(
			writeApp({ 'part.tsx': part(`import { Buy } from './buy.tsx';`, '<Buy />'), 'buy.tsx': button }).find(
				'part.tsx',
			),
		).rejects.toThrow(/buy\.tsx:2:\d+: Buy uses onClick on <button>.*island: true/);
	});

	it.each([
		['in the file of the part', part(ECO, '<Sort />') + island('Sort'), ''],
		[
			'that is not exported',
			part(`import { Row } from './row.tsx';`, '<Row />'),
			`${ECO}${island('Sort')} export const Row = () => <Sort />;`,
		],
	])('refuses an island %s', async (_name, source, row) => {
		await expect(writeApp({ 'part.tsx': source, 'row.tsx': row }).find('part.tsx')).rejects.toThrow(
			/Sort is an island .* Export it from a file of its own/,
		);
	});
});

describe('Flight', () => {
	const flightOf = (source: string) =>
		findDeclaredCalls('/app/part.tsx', source).map(({ needsFlight, refreshes, takesChildren }) =>
			Object.entries({ needsFlight, refreshes, takesChildren }).flatMap(([name, holds]) => (holds ? [name] : [])),
		)[0];

	it('is needed for slots, refresh and a function that holds JSX, and for nothing else', () => {
		const part = (options: string) => flightOf(`${PART}export const A = serverComponent({ input, ${options} });`);
		const slots = ['needsFlight', 'takesChildren'];
		expect(part('render: ({ id }) => <p>{id}</p>')).toEqual([]);
		expect(part('render: async (input, { children }) => children')).toEqual(slots);
		expect(part('render(input, slots) { return slots.children; }')).toEqual(slots);
		expect(part('render: (input, { signal }) => load(signal)')).toEqual([]);
		expect(part('render: (input, context) => load(context.signal)')).toEqual([]);
		expect(part('render: (input, context) => wrap(context)')).toEqual(slots);
		expect(part('render: (input, { signal, ...rest }) => rest.children')).toEqual(slots);
		expect(part('refresh: { middleware: [guard] }, render: () => null')).toEqual(['needsFlight', 'refreshes']);
		const action = (handler: string) =>
			flightOf(
				`import { serverFunction } from '@ecopages/react/server';\nexport const f = serverFunction({ middleware: [guard], handler: ${handler} });`,
			);
		expect(action('() => <p />')).toEqual(['needsFlight']);
		expect(action('() => 1')).toEqual([]);
	});

	it('refuses a refresh with no guard', () => {
		expect(() =>
			flightOf(`${PART}export const A = serverComponent({ input, refresh: {}, render: () => null });`),
		).toThrow(/part\.tsx:2:52: everyone who can reach the app could call the refresh of A/);
	});

	it('is absent from the stub of a plain part and imports the client modules of another', () => {
		const calls = findDeclaredCalls(
			'/app/part.tsx',
			`${PART}export const A = serverComponent({ input, render: () => null });`,
		);
		const plain = createBrowserStub('src/part.tsx', calls);
		expect(plain).not.toContain('flight');
		expect(plain).toMatch(/export const A = .*serverPartReference\("[0-9a-f]{16}", "A"\)/);
		const flight = createBrowserStub('src/part.tsx', calls, [
			{ id: 'abc', file: '/app/sort.tsx', names: undefined },
			{ id: 'def', file: '/app/menu.tsx', names: ['Item', 'default'] },
		]);
		expect(flight).toContain(`import * as client0 from "/app/sort.tsx";`);
		expect(flight).toContain(`registerClientModule("abc", client0);`);
		expect(flight).toContain(`import { Item as client1_0, default as client1_1 } from "/app/menu.tsx";`);
		expect(flight).toContain(
			`registerIslands("def", { get Item() { return client1_0; }, get default() { return client1_1; } });`,
		);
		expect(flight).toMatch(/flightPartReference\("[0-9a-f]{16}", "A", false\)/);
		expect(flight).not.toContain('serverPartReference');
	});
});
