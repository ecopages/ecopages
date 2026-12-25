import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterAll, expect, it } from 'vitest';
import { createSolidOwnership } from './solid-ownership.ts';
import { solidPlugin } from './solid.plugin.ts';

const dir = path.fromNative(mkdtempSync(path.join(os.tmpdir(), 'solid-ownership-')));
const owns = createSolidOwnership([solidPlugin()]);

afterAll(() => rmSync(dir, { recursive: true, force: true }));

it.each([
	['no pragma', 'a.tsx', 'export const A = () => <b />;', true],
	['the runtime of Solid', 'b.tsx', '/** @jsxImportSource @solidjs/web */', true],
	['another runtime', 'c.tsx', '/** @jsxImportSource @ecopages/jsx */', false],
	['another runtime named further down', 'd.tsx', "const text = '/** @jsxImportSource react */';", true],
	[
		'another runtime in the documentation of a component',
		'f.tsx',
		'/* MIT */\nexport const A = () => <b />;\n/** Unlike @jsxImportSource react files, this is Solid. */',
		true,
	],
	['another runtime after a line comment', 'g.tsx', '// MIT\n/** @jsxImportSource react */', false],
	['another extension', 'e.ts', '', false],
])('decides who compiles a file with %s', (_, name, source, expected) => {
	const file = path.join(dir, name);
	writeFileSync(file, source);

	expect(owns(file)).toBe(expected);
});

it('owns a file that is gone by its extension', () => {
	expect(owns(path.join(dir, 'deleted.tsx'))).toBe(true);
});
