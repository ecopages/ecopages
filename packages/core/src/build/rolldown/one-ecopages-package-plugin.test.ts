import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { assertBuildFailed } from '../../__fixtures__/build/build-result.ts';
import { assertBuildSucceeded } from '../build-log.ts';
import { RolldownBuildAdapter } from './rolldown-build-adapter.ts';

let root: string;

beforeEach(() => {
	root = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-one-browser-package-'))));
});

afterEach(() => {
	rmSync(root, { recursive: true, force: true });
});

function writeFixture(file: string, source: string): string {
	const name = path.join(root, file);
	mkdirSync(path.dirname(name), { recursive: true });
	writeFileSync(name, source);
	return name;
}

function installCore(directory: string, version: string): string {
	writeFixture(
		`${directory}/package.json`,
		JSON.stringify({
			name: '@ecopages/core',
			version,
			exports: { './client': './client.js' },
		}),
	);
	return writeFixture(`${directory}/client.js`, `export const version = ${JSON.stringify(version)};`);
}

function build(entrypoints: string[], packageChunks?: { minSize: number }) {
	return new RolldownBuildAdapter().build({
		environment: 'browser',
		format: 'esm',
		splitting: true,
		root,
		entrypoints,
		outdir: path.join(root, 'dist'),
		writeToDisk: false,
		packageChunks,
	});
}

test('two installed copies of core fail the browser build and name their importers', async () => {
	const first = installCore('node_modules/@ecopages/core', '0.10.0');
	const second = installCore('nested/node_modules/@ecopages/core', '0.11.0');
	const firstEntry = writeFixture(
		'first.script.ts',
		"import { version } from '@ecopages/core/client'; console.log(version);",
	);
	const secondEntry = writeFixture(
		'nested/second.script.ts',
		"import { version } from '@ecopages/core/client'; console.log(version);",
	);

	const result = await build([firstEntry, secondEntry], { minSize: 10 * 1024 });

	assertBuildFailed(result);
	const message = result.logs.map((log) => log.message).join('\n');
	expect(message).toContain('@ecopages/core');
	expect(message).toContain(path.dirname(first));
	expect(message).toContain(path.dirname(second));
	expect(message).toContain(firstEntry);
	expect(message).toContain(secondEntry);

	assertBuildSucceeded(
		await build([firstEntry, secondEntry]),
		'Browser builds without package chunks allow separate copies',
	);
});

test('a symlinked workspace package and its real path count as one copy', async () => {
	const client = installCore('workspace/core', '0.11.0');
	const scope = path.join(root, 'node_modules/@ecopages');
	mkdirSync(scope, { recursive: true });
	symlinkSync(path.dirname(client), path.join(scope, 'core'), 'junction');
	const entry = writeFixture(
		'entry.script.ts',
		`
		import { version as linked } from '@ecopages/core/client';
		import { version as direct } from './workspace/core/client.js';
		console.log(linked, direct);
	`,
	);

	assertBuildSucceeded(await build([entry], { minSize: 10 * 1024 }), 'The workspace package has one root');
});
