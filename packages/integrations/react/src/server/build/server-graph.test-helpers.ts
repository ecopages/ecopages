import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { PassThrough } from 'node:stream';
import { text } from 'node:stream/consumers';
import type { EcoComponentConfig } from '@ecopages/core';
import { path } from '@ecopages/file-system/path';
import { createElement, type ComponentType } from 'react';
import { renderToPipeableStream } from 'react-dom/server';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import { createFixtureUserConfig } from '../../../../../core/__fixtures__/app/fixture-user-config.ts';
import { finalizeEcoPagesConfig } from '../../../../../core/src/config/assembly/finalize-config.ts';
import { reactPlugin } from '../../plugin/react.plugin.ts';

const PACKAGES = path.resolve(path.dirname(path.fromFileUrl(import.meta.url)), '../../../node_modules');
const LINKED = ['react', 'react-dom', 'react-server-dom-parcel', '@ecopages/core', 'zod'];

export const SOURCES = {
	'package.json': JSON.stringify({
		type: 'module',
		dependencies: {
			...Object.fromEntries([...LINKED, '@ecopages/react'].map((name) => [name, '*'])),
			kit: '*',
			ui: '*',
			words: '*',
		},
	}),
	'tsconfig.json': JSON.stringify({ compilerOptions: { paths: { '@/*': ['./src/*'] } } }),
	'node_modules/ui/package.json': JSON.stringify({ name: 'ui', version: '1.0.0', main: 'index.js' }),
	'node_modules/ui/index.js': `var __exportStar = function (m, e) { for (var p in m) if (p !== 'default' && !Object.prototype.hasOwnProperty.call(e, p)) e[p] = m[p]; };
Object.defineProperty(exports, '__esModule', { value: true });
var _button = _interopRequireDefault(require(\`./button\`));
function _interopRequireDefault(e) { return e && e.__esModule ? e : { default: e }; }
exports.Button = _button.default;
__exportStar(require('./label'), exports);
`,
	'node_modules/ui/button.js': `'use client';
Object.defineProperty(exports, '__esModule', { value: true });
var React = require('react');
exports.default = function Button() { return React.createElement('button', null, React.useState('press')[0]); };
`,
	'node_modules/ui/menu.js': `'use client';
var React = require('react');
function Menu() { return React.createElement('menu', null, React.useState('all')[0]); }
Menu.Item = function Item() { return React.createElement('li', null, React.useState('one')[0]); };
module.exports = Menu;
`,
	'node_modules/words/package.json': JSON.stringify({ name: 'words', version: '1.0.0', type: 'module' }),
	'node_modules/words/index.js': `export const word = 'app';\n`,
	'node_modules/kit/node_modules/words/package.json': JSON.stringify({
		name: 'words',
		version: '2.0.0',
		type: 'module',
	}),
	'node_modules/kit/node_modules/words/index.js': `export const word = 'kit';\n`,
	'node_modules/ui/label.js': `'use client';
Object.defineProperty(exports, '__esModule', { value: true });
var React = require('react');
exports.Label = function Label() { return React.createElement('label', null, React.useState('name')[0]); };
`,
	'node_modules/kit/package.json': JSON.stringify({
		name: 'kit',
		version: '1.0.0',
		type: 'module',
		main: 'index.js',
	}),
	'node_modules/kit/index.js': `export * from './theme.js';\nexport { Card } from './card.js';\nexport { store } from './store.js';\n`,
	'node_modules/kit/store.js': `export const store = { visits: 0 };\n`,
	'node_modules/kit/theme.js': `'use client';
import { createContext, createElement, useContext, useState } from 'react';
const Theme = createContext('none');
export const ThemeProvider = ({ theme, children }) => createElement(Theme, { value: theme }, children);
export const Themed = () => createElement('b', null, useContext(Theme), useState(' theme')[0]);
`,
	'node_modules/kit/card.js': `import { cache, createElement } from 'react';
import { store } from './store.js';
import { Themed } from './theme.js';
import { word } from 'words';
const count = cache(() => ({ renders: 0 }));
export const Card = async () => createElement('section', { 'data-render': ++count().renders }, createElement(Themed), createElement('var', null, store.visits), createElement('q', null, word));
`,
	'src/notes.mdx': `import { Themed } from 'kit';\nimport { Row } from './row';\n\nexport const Box = () => <samp>box</samp>;\n\n# Notes\n\n<Box />\n\n<Themed />\n\n<Row />\n`,
	'src/sort.tsx': `import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { useState } from 'react';
export const Sort = eco.component<object, ReactNode>({
	island: true,
	dependencies: { scripts: ['./sort.script.ts'] },
	render: () => <button onClick={() => undefined}>{useState('sort')[0]}</button>,
});
export const Order = () => <i>order</i>;
`,
	'src/row.tsx': `import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Order, Sort } from './sort';
export const Row = eco.component<object, ReactNode>({ render: () => <p><Order /><Sort /></p> });
`,
	'src/sort.script.ts': `export {};\n`,
	'src/pick.tsx': `import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { useState } from 'react';
const Pick = eco.component<object, ReactNode>({ island: true, render: () => <kbd>{useState('pick')[0]}</kbd> });
export default Pick;
`,
	'src/toggle.tsx': `'use client';
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { useState } from 'react';
export const Toggle = eco.component<object, ReactNode>({
	dependencies: { scripts: ['./toggle.script.ts'] },
	render: () => <u>{useState('toggle')[0]}</u>,
});
`,
	'src/toggles.ts': `'use client';\nexport { Toggle } from './toggle';\n`,
	'src/again.tsx': `import { anyone } from '@ecopages/core'; import { serverFunction } from '@ecopages/react/server';
import { Counter } from './counter';
export const again = serverFunction({ middleware: [anyone], handler: async () => <Counter /> });
`,
	'src/counter.tsx': `'use client';
import { again } from './again';
export const Counter = () => <em>{typeof again}</em>;
`,
	'src/toggle.script.ts': `export {};\n`,
	'src/footer.tsx': `import { serverComponent } from '@ecopages/react/server';
import { z } from 'zod';
export const Footer = serverComponent({
	input: z.object({}),
	render: (_input, { signal, children }) => <footer>{String(signal instanceof AbortSignal)}{children}</footer>,
});
`,
	'src/panel.tsx': `import { serverComponent } from '@ecopages/react/server';
import { Card, Themed, ThemeProvider } from 'kit';
import { Button, Label } from 'ui';
import Menu from 'ui/menu.js';
import { word } from 'words';
import { z } from 'zod';
import Notes from './notes.mdx';
import { Footer } from './footer';
import { Row } from './row';
import { Toggle } from '@/toggles';
export const Panel = serverComponent({
	input: z.object({ theme: z.string() }),
	render: ({ theme }) => <><Themed /><Button /><Label /><Menu /><Menu.Item /><s>{word}</s><ThemeProvider theme={theme}><Card /><Card /><Row /><Notes /><Toggle /><Footer><small>{theme}</small></Footer></ThemeProvider></>,
});
`,
	'src/view.tsx': `import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { store, ThemeProvider } from 'kit';
import { Counter } from './counter';
import { Panel } from './panel';
store.visits = 7;
export const View = eco.component<object, ReactNode>({
	render: () => <main><ThemeProvider theme="page"><Panel theme="dark" /></ThemeProvider><Counter /></main>,
});
`,
};

export type View = ComponentType & { config: EcoComponentConfig };

let appDir: string;

/** The path of `file` in the app of the running test. */
export const inApp = (file: string): string => path.join(appDir, file);

export const write = (file: string, source: string) => {
	mkdirSync(path.dirname(path.join(appDir, file)), { recursive: true });
	writeFileSync(path.join(appDir, file), source);
};
const link = (name: string, target: string) => {
	mkdirSync(path.dirname(path.join(appDir, 'node_modules', name)), { recursive: true });
	symlinkSync(realpathSync(target), path.join(appDir, 'node_modules', name), 'dir');
};

/** A remark plugin that ends each document with an island, whose import the document does not write. */
const remarkPick = () => (tree: { children: unknown[] }) => {
	const local = { type: 'Identifier', name: 'Pick' };
	const declaration = {
		type: 'ImportDeclaration',
		specifiers: [{ type: 'ImportDefaultSpecifier', local }],
		source: { type: 'Literal', value: './pick' },
		attributes: [],
	};
	tree.children.push(
		{
			type: 'mdxjsEsm',
			value: '',
			data: { estree: { type: 'Program', sourceType: 'module', body: [declaration] } },
		},
		{ type: 'mdxJsxFlowElement', name: 'Pick', attributes: [], children: [] },
	);
};
export const createConfig = (globalScriptResolution?: 'browser-build') =>
	finalizeEcoPagesConfig(
		createFixtureUserConfig({
			rootDir: appDir,
			integrations: [
				reactPlugin({
					mdx: { remarkPlugins: [remarkPick] },
					experimental: { serverComponents: true },
				}),
			],
		}),
		{ globalScriptResolution },
	);

export const render = (component: ComponentType): Promise<string> =>
	new Promise((resolve, reject) => {
		const stream = renderToPipeableStream(createElement(component), {
			onAllReady: () => resolve(text(stream.pipe(new PassThrough()))),
			onError: reject,
		});
	});

/** The names of the Components a Page with `config` collects Dependencies from, with the scripts of each. */
function listDependencies(config: EcoComponentConfig | undefined): unknown[] {
	const components = config?.dependencies?.components ?? [];
	return (typeof components === 'function' ? (components as () => View[])() : (components as View[])).flatMap(
		(component) => [...(component.config?.dependencies?.scripts ?? []), ...listDependencies(component.config)],
	);
}

export async function expectPage(view: View): Promise<void> {
	const html = await render(view);
	expect(html.match(/<b>dark<!-- --> theme<\/b>/g)).toHaveLength(3);
	expect(html).toContain('<b>page<!-- --> theme</b><button>press</button><label>name</label>');
	expect(html.match(/<var>7<\/var>/g)).toHaveLength(2);
	expect(html).toContain('<menu>all</menu><li>one</li><s>app</s>');
	expect(html.match(/<q>kit<\/q>/g)).toHaveLength(2);
	expect(html).toContain('<samp>box</samp>');
	expect(html).toContain('<kbd>pick</kbd>');
	expect(html).toContain('<em>function</em>');
	expect(html).toContain('data-render="1"');
	expect(html).toContain('data-render="2"');
	expect(html).toContain('<h1>Notes</h1>');
	expect(html.match(/<p><i>order<\/i><button>sort<\/button><\/p>/g)).toHaveLength(2);
	expect(html).toContain('<u>toggle</u>');
	expect(html).toContain('<footer>true<small>dark</small></footer>');
	expect(listDependencies(view.config)).toEqual(expect.arrayContaining(['./sort.script.ts', './toggle.script.ts']));
}

/** Gives each test an app of its own. React picks its build once per process, so a file tests one mode. */
export function useApp(mode: 'development' | 'production'): void {
	beforeEach(() => {
		vi.stubEnv('NODE_ENV', mode);
		appDir = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-server-graph-'))));
		for (const [file, source] of Object.entries(SOURCES)) write(file, source);
		for (const name of LINKED) link(name, path.join(PACKAGES, name));
		link('@ecopages/react', path.resolve(PACKAGES, '..'));
	});
	afterEach(() => {
		vi.unstubAllEnvs();
		rmSync(appDir, { recursive: true, force: true });
	});
}
