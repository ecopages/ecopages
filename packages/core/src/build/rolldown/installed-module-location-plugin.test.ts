import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { rolldown } from 'rolldown';
import { expect, it, onTestFinished } from 'vitest';
import { createInstalledModuleLocationPlugin } from './installed-module-location-plugin.ts';

/** Bundles `source` as the file `name` of an installed package, and imports the bundle. */
async function runInstalled(name: string, source: string): Promise<{ values: unknown; file: string; asked: string[] }> {
	const root = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-installed-location-'))));
	onTestFinished(() => rmSync(root, { recursive: true, force: true }));
	const file = path.join(root, 'node_modules/kit', name);
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, source);
	const asked: string[] = [];
	const dir = path.join(root, 'dist/server');
	const bundle = await rolldown({
		input: path.toNative(file),
		platform: 'node',
		plugins: [
			createInstalledModuleLocationPlugin((installed) => {
				asked.push(installed);
				return path.relative(dir, installed);
			}),
		],
	});
	await bundle.write({ dir, entryFileNames: 'out.mjs' });
	const { default: values } = (await import(path.toFileUrl(path.join(dir, 'out.mjs')).href)) as { default: unknown };
	return { values, file, asked };
}

it.each(['index.js', 'index.mjs', 'index.ts'])(
	'gives the ES module %s its own location, by each name for it',
	async (name) => {
		const { values, file } = await runInstalled(
			name,
			`#!/usr/bin/env node
const __ecoModuleLocation = 'taken';
export default [import.meta.url, import.meta.dirname, import.meta.filename, import.meta.dir, import.meta.path, import.meta.file, __ecoModuleLocation];
`,
		);
		const [native, folder] = [path.toNative(file), path.toNative(path.dirname(file))];
		expect(values).toEqual([path.toFileUrl(file).href, folder, native, folder, native, name, 'taken']);
	},
);

it.each(['index.js', 'index.cjs'])('gives the CommonJS module %s its own __dirname and __filename', async (name) => {
	const { values, file } = await runInstalled(
		name,
		`#!/usr/bin/env node
'use strict';
var __dirname = __dirname || 'none';
module.exports = [__dirname, __filename, { __dirname }];
`,
	);
	const folder = path.toNative(path.dirname(file));
	expect(values).toEqual([folder, path.toNative(file), { __dirname: folder }]);
});

it('asks for no location of a module that reads none', async () => {
	const { asked } = await runInstalled(
		'index.mjs',
		`// import.meta.url and __dirname are only named here
export default [typeof __dirname, typeof import.meta.env];
`,
	);
	expect(asked).toEqual([]);
});
