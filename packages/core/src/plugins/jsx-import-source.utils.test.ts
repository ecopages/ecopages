import { expect, it } from 'vitest';
import { createJsxImportSourcePragma, readJsxImportSourcePragma } from './jsx-import-source.utils.ts';

const CODE = 'export const A = () => <b />;\n';

it.each([
	['the pragma Ecopages writes', `${createJsxImportSourcePragma('react')}${CODE}`, 'react'],
	['a pragma without a space at its end', `/** @jsxImportSource react*/${CODE}`, 'react'],
	['a pragma on a line of its own', `/**\n * Shows a card.\n * @jsxImportSource react\n */\n${CODE}`, 'react'],
	['a pragma after a line comment', `// MIT\n/** @jsxImportSource react */\n${CODE}`, 'react'],
	['a pragma after a block comment', `/* MIT */\r\n\r\n/* @jsxImportSource react */\r\n${CODE}`, 'react'],
])('reads %s', (_, source, runtime) => {
	expect(readJsxImportSourcePragma(source)).toBe(runtime);
});

it.each([
	['a mention after the first code', `/* MIT */\n${CODE}/** Unlike @jsxImportSource react files. */\n${CODE}`],
	['a mention after an import', `import './a.css';\n/** @jsxImportSource react */\n${CODE}`],
	['a line comment', `// @jsxImportSource react\n${CODE}`],
	['a comment that never ends', '/* @jsxImportSource react'],
	['no comment', CODE],
	['no source', ''],
])('finds no pragma in %s', (_, source) => {
	expect(readJsxImportSourcePragma(source)).toBeUndefined();
});
