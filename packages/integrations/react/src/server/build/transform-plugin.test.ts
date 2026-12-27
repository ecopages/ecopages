import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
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

/** @param built - What the build answers for a specifier, as the browser build does by its own conditions. */
function writeApp(files: Record<string, string>, built: Record<string, string> = {}) {
	const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'react-server-')));
	roots.push(root);
	for (const [name, source] of Object.entries(files)) {
		mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
		writeFileSync(path.join(root, name), source);
	}
	const watched: string[] = [];
	const build = {
		addWatchFile: (file: string) => void watched.push(path.relative(root, file)),
		resolve: async (specifier: string) =>
			specifier in built ? { id: path.join(root, built[specifier]!), external: false } : undefined,
	};
	const walk = (entry: string) => walkServerModule(build, path.join(root, entry), mdxDocuments);
	const find = async (entry: string) =>
		(await walk(entry)).clientModules.map(({ file, names }) =>
			[path.relative(root, file), ...(names ?? [])].join(' '),
		);
	const elements = async (entry: string, functions: string[]) => [
		...(await walkServerModule(build, path.join(root, entry), mdxDocuments, functions)).elementFunctions,
	];
	return { root, build, walk, find, elements, watched };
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
			'ui.tsx': `export { Card } from './card.tsx'; export * from './button.js';`,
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

	it('takes a local name for itself, not for what the module declares under it', async () => {
		const { find } = writeApp({
			'part.tsx': part(
				`import { useState } from 'react';
				import * as ui from './ui.tsx';
				import { Menu } from './ui.tsx';
				const save = () => {};
				const label = <button onClick={save} />;`,
				`{
					const label = 'text';
					const show = (useState: () => string, ui: { Menu: string }, { Menu }: Record<string, string>) =>
						[useState(), ui.Menu, Menu];
					return <p title={show(() => label, { Menu: '' }, {}).join()}>{label}</p>;
				}`,
			),
			'ui.tsx': `'use client'; export const Menu = () => null;`,
		});
		expect(await find('part.tsx')).toEqual([]);
	});

	it('tells the functions whose code makes React elements, wherever that code is', async () => {
		const { elements } = writeApp({
			'package.json': '{}',
			'actions.tsx': `import { Mail, compiled } from './mail.tsx'; import { byHand } from 'kit'; import { cache } from 'react';
				const list = () => <ul />;
				const count = cache(() => 1);
				export const Part = () => <p />;
				export const inline = make({ handler: () => <p /> });
				export const helper = make({ handler: () => list() });
				export const imported = make({ handler: () => Mail() });
				export const packaged = make({ handler: () => compiled() });
				export const manual = make({ handler: () => byHand() });
				export const json = make({ handler: () => count() });`,
			'mail.tsx': `export const Mail = () => <></>; export { compiled } from 'kit';`,
			'node_modules/kit/package.json': JSON.stringify({ name: 'kit', type: 'module', exports: './index.js' }),
			'node_modules/kit/index.js': `import { jsx as _jsx } from 'react/jsx-runtime'; import React from 'react';
				export const compiled = () => _jsx('p', {}); export const byHand = () => React.createElement('p');`,
		});
		const functions = ['inline', 'helper', 'imported', 'packaged', 'manual', 'json'];
		expect(await elements('actions.tsx', functions)).toEqual(functions.slice(0, -1));
	});

	it('counts what holds the functions of React that make elements, and a value with the name of a type', async () => {
		const { elements } = writeApp({
			'actions.tsx': `import React from 'react'; import * as All from 'react';
				const { createElement: h } = React;
				const Card = () => <p />;
				type Card = { a: 1 };
				export const taken = make({ handler: () => h('p') });
				export const nested = make({ handler: () => All.default.createElement('p') });
				export const typed = make({ handler: () => Card() });
				function Row() { return <p />; }
				namespace Row { export const size = 1; }
				export const merged = make({ handler: () => Row() });
				export const memo = make({ handler: () => React.useMemo(() => 1, []) });`,
		});
		const functions = ['taken', 'nested', 'typed', 'merged', 'memo'];
		expect(await elements('actions.tsx', functions)).toEqual(functions.slice(0, -1));
	});

	it('gives the browser and the server one answer for a linked package with a file for browsers', async () => {
		const files = {
			'package.json': '{}',
			'app/actions.tsx': `import { card } from 'mail'; export const send = make({ handler: () => card() });`,
			'mail/package.json': JSON.stringify({
				name: 'mail',
				exports: { '.': { browser: './browser.js', default: './server.jsx' }, './old': './old.js' },
				browser: { './server.jsx': './browser.js' },
			}),
			'mail/old.js': `export { card } from './server.jsx';`,
			'app/old.tsx': `import { card } from 'mail/old'; export const send = make({ handler: () => card() });`,
			'mail/browser.js': 'export const card = () => null;',
			'mail/server.jsx': 'export const card = () => <p />;',
			'mock/package.json': '{}',
			'mock/mail.js': 'export const card = () => null;',
		};
		const link = ({ root }: { root: string }) => {
			mkdirSync(path.join(root, 'app/node_modules'));
			symlinkSync(path.join(root, 'mail'), path.join(root, 'app/node_modules/mail'), 'dir');
		};
		for (const [built, answer] of [
			['mail/server.jsx', ['send']],
			['mail/browser.js', ['send']],
			['mock/mail.js', []],
		] as const) {
			const app = writeApp(files, { mail: built, './server.jsx': built });
			link(app);
			for (const entry of ['app/actions.tsx', 'app/old.tsx'])
				expect(await app.elements(entry, ['send']), `${entry} ${built}`).toEqual(answer);
		}
	});

	it("names the browser's own file of a client module, and the file of the server for its id", async () => {
		const client = (name: string) => `'use client'; export const ${name} = () => null;`;
		const { root, walk } = writeApp({
			'package.json': '{}',
			'part.tsx': part(
				`import { Map } from 'maps'; import { Chart } from 'charts/chart'; import { Tab } from './tab';`,
				'<Map><Chart /><Tab /></Map>',
			),
			'tab.tsx': client('Tab'),
			'node_modules/maps/package.json': JSON.stringify({
				name: 'maps',
				exports: { browser: './browser.js', default: './server.js' },
			}),
			'node_modules/maps/browser.js': client('Map'),
			'node_modules/maps/server.js': client('Map'),
			'node_modules/charts/package.json': JSON.stringify({
				name: 'charts',
				browser: { './chart.js': './chart.browser.js' },
			}),
			'node_modules/charts/chart.js': client('Chart'),
			'node_modules/charts/chart.browser.js': client('Chart'),
		});
		const { clientModules } = await walk('part.tsx');
		const files = clientModules.map((use) => [use.file, use.browserFile].map((file) => path.relative(root, file)));
		expect(files).toEqual([
			['node_modules/charts/chart.js', 'node_modules/charts/chart.browser.js'],
			['node_modules/maps/server.js', 'node_modules/maps/browser.js'],
			['tab.tsx', 'tab.tsx'],
		]);
		const uses = clientModules.map((use) => ({ ...use, id: path.relative(root, use.file) }));
		const calls = findDeclaredCalls(path.join(root, 'part.tsx'), readFileSync(path.join(root, 'part.tsx'), 'utf8'));
		const browser = createBrowserStub('part.tsx', calls, uses);
		const maps = uses.find(({ id }) => id === 'node_modules/maps/server.js')!;
		expect(browser).toContain(`from ${JSON.stringify(maps.browserFile)}`);
		expect(browser).not.toContain(`from ${JSON.stringify(maps.file)}`);
		expect(browser).toContain('registerClientModule("node_modules/maps/server.js"');
	});

	it('watches every file for each part of a build, and reads it once', async () => {
		const reads: string[] = [];
		const documents = {
			has: (file: string) => file.endsWith('.mdx'),
			compile: async (file: string) => {
				reads.push(path.basename(file));
				return `import { Tab } from './tab'; export default () => <Tab />;`;
			},
		};
		const { root, watched, build } = writeApp({
			'first.tsx': part(`import Notes from './notes.mdx';`, '<Notes />'),
			'second.tsx': part(`import Notes from './notes.mdx';`, '<Notes />'),
			'notes.mdx': '',
			'tab.tsx': `'use client'; export const Tab = () => null;`,
		});
		const walks = await Promise.all(
			['first.tsx', 'second.tsx'].map((entry) => walkServerModule(build, path.join(root, entry), documents)),
		);
		expect(walks.map(({ clientModules }) => clientModules.length)).toEqual([1, 1]);
		expect(watched.sort()).toEqual(['notes.mdx', 'notes.mdx', 'tab.tsx', 'tab.tsx']);
		expect(reads).toEqual(['notes.mdx']);
	});

	it('follows a chain of helpers of any length', async () => {
		const helpers = Array.from(
			{ length: 3000 },
			(_, i) => `const f${i} = () => { if (f${i + 1}) return f${i + 1}(); };`,
		);
		const { elements } = writeApp({
			'actions.tsx': `${helpers.join('\n')}\nconst f3000 = () => <p />;\nexport const last = make({ handler: () => f0() });`,
		});
		expect(await elements('actions.tsx', ['last'])).toEqual(['last']);
	});

	it('refuses a call of a hook, not of what the hook holds', async () => {
		const uses = (code: string) =>
			writeApp({ 'part.tsx': part(`import { useState } from 'react';`, `<p>{${code}}</p>`) }).find('part.tsx');
		expect(await uses('useState.toString()')).toEqual([]);
		await expect(uses('useState(1)')).rejects.toThrow(/useState\(\)/);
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

	it.each([
		['useRouter', '@ecopages/react-router', 'useRouter().pathname', 'useRouter()'],
		['useIsClient', '@ecopages/react/utils/client-only', 'useIsClient()', 'useIsClient()'],
		['useRefresh', '@ecopages/react/client', 'useRefresh()', 'useRefresh()'],
		['ClientOnly', '@ecopages/react/utils/client-only', '<ClientOnly><p /></ClientOnly>', '<ClientOnly>'],
		['EcoRouter', '@ecopages/react-router/browser', '<EcoRouter />', '<EcoRouter>'],
		['PageContent', '@ecopages/react-router', '<PageContent />', '<PageContent>'],
	])('refuses %s of an Ecopages package, which runs only in the browser', async (name, from, code, problem) => {
		const jsx = code.startsWith('<') ? code : `<p>{${code}}</p>`;
		const { find } = writeApp({ 'part.tsx': part(`import { ${name} } from '${from}';`, jsx) });
		await expect(find('part.tsx')).rejects.toThrow(`Panel uses ${problem}, and it renders as part of`);
	});

	it.each([
		['@ecopages/react-router', () => import('../../../../../react-router/src/index.ts')],
		['@ecopages/react-router/browser', () => import('../../../../../react-router/browser.ts')],
		['@ecopages/react/client', () => import('../../client.ts')],
		['@ecopages/react/utils/client-only', () => import('../../app/client-only.ts')],
	])('knows every hook %s exports', async (from, load) => {
		const hooks = Object.keys(await load()).filter((name) => /^use[A-Z]/.test(name));
		expect(hooks).not.toEqual([]);
		for (const hook of hooks) {
			const { find } = writeApp({ 'part.tsx': part(`import { ${hook} } from '${from}';`, `<p>{${hook}()}</p>`) });
			await expect(find('part.tsx')).rejects.toThrow(`Panel uses ${hook}()`);
		}
	});

	it('refuses such a hook read from a namespace, and leaves the rest of the packages alone', async () => {
		const { find } = writeApp({
			'part.tsx': part(
				`import * as router from '@ecopages/react-router';`,
				'<p>{router.useRouter().pathname}</p>',
			),
			'embed.tsx': part(
				`import { EcoEmbed } from '@ecopages/react/eco-embed'; import type { PageState } from '@ecopages/react-router';`,
				'<EcoEmbed />',
			),
		});
		await expect(find('part.tsx')).rejects.toThrow('Panel uses useRouter()');
		expect(await find('embed.tsx')).toEqual([]);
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

	it('is needed for slots and refresh, and for nothing else in the call', () => {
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
			{ id: 'abc', file: '/app/sort.tsx', browserFile: '/app/sort.tsx', names: undefined },
			{ id: 'def', file: '/app/menu.tsx', browserFile: '/app/menu.tsx', names: ['Item', 'default'] },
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
