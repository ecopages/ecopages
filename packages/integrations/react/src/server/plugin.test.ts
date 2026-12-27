import { expect, it } from 'vitest';
import { mdxDocuments } from './build/documents.test-helpers.ts';
import { createServerComponents } from './plugin.ts';

it.each([
	[
		'enters a module that declares a server component',
		`export const Panel = serverComponent({});`,
		'',
		'?react-server',
	],
	['enters it from a copy too', `export const Panel = serverComponent({});`, '?react-server', '?react-server'],
	['keeps a plain module where it is', `export const Row = () => null;`, '', ''],
	['keeps what a copy imports a copy', `export const Row = () => null;`, '?react-server', '?react-server'],
	['leaves with a client module', `'use client'; export const Menu = () => null;`, '?react-server', ''],
])('%s', (_name, source, query, expected) => {
	const file = `import { serverComponent } from '@ecopages/react/server';\n${source}`;
	const text = source.startsWith(`'use client'`) || !source.includes('serverComponent') ? source : file;
	expect(createServerComponents({}, mdxDocuments).importQuery('/app/module.tsx', text, query)).toBe(expected);
});
