import { expect, it } from 'vitest';
import { inApp, render, SOURCES, write, type View } from './server-graph.test-helpers.ts';

const PAGE = `import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Part } from './part';
export const Page = eco.component<object, ReactNode>({ render: () => <main><Part /></main> });
`;

/** A server component that renders `jsx`, which `imports` brings. */
const part = (imports: string, jsx: string) => ({
	'src/part.tsx': `import { serverComponent } from '@ecopages/react/server';
import { z } from 'zod';
${imports}
export const Part = serverComponent({ input: z.object({}), render: () => <div>${jsx}</div> });
`,
});

const THEME = `import { eco } from '@ecopages/core';
import { Component, createContext, useContext, type ReactNode } from 'react';
const Theme = createContext('dark');
class Frame extends Component<{ children: ReactNode }> {
	override render() { return <b>{this.props.children}</b>; }
}
const Label = () => <i>{useContext(Theme)}</i>;
export const Isle = eco.component<object, ReactNode>({ island: true, render: () => <Frame><Label /></Frame> });
`;

/** An installed package whose `Note` shows what `read` gives, and that has the file `data.txt` beside its code. */
const packageOf = (name: string, main: string, source: string, folder = `node_modules/${name}`) => ({
	[`${folder}/package.json`]: JSON.stringify({ name, version: '1.0.0', main }),
	[`${folder}/${main}`]: source,
	[`${folder}/data.txt`]: `data of ${name}`,
});
const esmNote = (imports: string, read: string) =>
	`${imports}\nimport { createElement } from 'react';\nexport const Note = () => createElement('b', null, ${read});\n`;
const useNote = part(`import { Note } from 'notes';`, '<Note />');

type Case = [name: string, files: Record<string, string>, expected: string | RegExp];

const CASES: Case[] = [
	[
		'renders an island whose file makes a context and a class component',
		{ ...part(`import { Isle } from './isle';`, '<Isle />'), 'src/isle.tsx': THEME },
		'<b><i>dark</i></b>',
	],
	[
		'renders such an island beside server code, which keeps what it uses itself',
		{
			...part(`import { Isle, Title } from './isle';`, '<Isle /><Title />'),
			'src/isle.tsx': `${THEME}const TITLE = 'server';\nexport const Title = () => <h1>{TITLE}</h1>;\n`,
		},
		'<b><i>dark</i></b><h1>server</h1>',
	],
	[
		"renders a component of a 'use client' file that makes a context, through a barrel",
		{
			...part(`import { Themed } from './barrel';`, '<Themed />'),
			'src/barrel.ts': `export { Themed } from './themed';\n`,
			'src/themed.tsx': `'use client';\nimport { createContext, useContext } from 'react';\nconst Theme = createContext('client');\nexport const Themed = () => <i>{useContext(Theme)}</i>;\n`,
		},
		'<i>client</i>',
	],
	[
		'refuses a file of the app that makes a context for server code',
		{
			...part(`import { Title } from './title';`, '<Title />'),
			'src/title.tsx': `import * as React from 'react';\nexport const Theme = React.createContext('x');\nexport const Title = () => <h1>title</h1>;\n`,
		},
		/title\.tsx:2:\d+: This file makes a context as it loads.*'use client'/s,
	],
	[
		'refuses a class component beside an island, which other code of the file exports',
		{
			...part(`import { Isle } from './isle';`, '<Isle />'),
			'src/isle.tsx': THEME.replace('class Frame', 'export class Frame'),
		},
		/isle\.tsx:4:\d+: This file makes a class component as it loads/,
	],
	[
		'renders what dynamic() loads on the server too',
		{
			...part(
				`import { dynamic } from '@ecopages/react/utils/dynamic';\nconst Late = dynamic(() => import('./late'), { ssr: true });`,
				'<Late />',
			),
			'src/late.tsx': `'use client';\nexport default function Late() { return <i>late</i>; }\n`,
		},
		'<i>late</i>',
	],
	[
		'refuses dynamic() that loads in the browser only',
		{
			...part(
				`import { dynamic } from '@ecopages/react/utils/dynamic';\nconst Late = dynamic(() => import('./late'));`,
				'<Late />',
			),
			'src/late.tsx': `'use client';\nexport default function Late() { return <i>late</i>; }\n`,
		},
		/dynamic\(\) without "ssr: true"/,
	],
	[
		'lets an installed package read a file by import.meta.url',
		{
			...packageOf(
				'notes',
				'index.mjs',
				esmNote(
					`import { readFileSync } from 'node:fs';`,
					`readFileSync(new URL('./data.txt', import.meta.url), 'utf8')`,
				),
			),
			...useNote,
		},
		'<b>data of notes</b>',
	],
	[
		'lets a CommonJS package read a file by __dirname',
		{
			...packageOf(
				'notes',
				'index.cjs',
				`'use strict';\nconst { readFileSync } = require('node:fs');\nconst { createElement } = require('react');\nexports.Note = () => createElement('b', null, readFileSync(__dirname + '/data.txt', 'utf8'));\n`,
			),
			...useNote,
		},
		'<b>data of notes</b>',
	],
	[
		'lets an installed package require its own files',
		{
			...packageOf(
				'notes',
				'index.mjs',
				esmNote(
					`import { createRequire } from 'node:module';`,
					`createRequire(import.meta.url)('./package.json').name`,
				),
			),
			...useNote,
		},
		'<b>notes</b>',
	],
	[
		'uses two installed copies of one version of a package',
		{
			...packageOf('notes', 'index.mjs', esmNote('', `'note'`)),
			...packageOf('notes', 'index.mjs', esmNote('', `'held'`), 'node_modules/holder/node_modules/notes'),
			...packageOf('holder', 'index.mjs', `export { Note as Held } from 'notes';\n`),
			...part(`import { Note } from 'notes';\nimport { Held } from 'holder';`, '<Note /><Held />'),
		},
		'<b>note</b><b>held</b>',
	],
];

/** Tests what the modules a server component uses may hold. `load` builds the Page `entry` as one of the modes does. */
export function testServerModules(load: (entry: string) => Promise<{ Page: View }>): void {
	it.each(CASES)('%s', async (_name, files, expected) => {
		const manifest = JSON.parse(SOURCES['package.json']) as { dependencies: Record<string, string> };
		Object.assign(manifest.dependencies, { notes: '*', holder: '*' });
		for (const [file, source] of Object.entries({
			...files,
			'package.json': JSON.stringify(manifest),
			'src/page.tsx': PAGE,
		})) {
			write(file, source);
		}
		const html = load(inApp('src/page.tsx')).then(({ Page }) => render(Page));
		if (typeof expected === 'string') expect(await html).toContain(`<div>${expected}</div>`);
		else await expect(html).rejects.toThrow(expected);
	});
}
