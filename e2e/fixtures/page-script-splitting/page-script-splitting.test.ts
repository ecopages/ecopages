import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { copyFixtureApp } from '../../../packages/core/__fixtures__/app/copy-fixture-app.ts';

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const cliPath = path.join(repoRoot, 'packages/ecopages/bin/cli.js');
const fixtureDir = import.meta.dirname;
const MARKER = 'PSS_BIG_MARKER_';

let appDir: string;
let assetsDir: string;

function readPageScripts(htmlFile: string): Array<{ name: string; source: string }> {
	const html = readFileSync(path.join(appDir, 'dist/client', htmlFile), 'utf8');
	const names = [...html.matchAll(/<script[^>]*src="\/assets\/([^"]+\.js)"[^>]*type="module"[^>]*>/g)]
		.filter(([tag]) => !tag.includes('data-eco-global-script'))
		.map(([, name]) => name!);
	if (names.length === 0) {
		throw new Error(`No Page script in ${htmlFile}`);
	}
	return names.map((name) => ({ name, source: readFileSync(path.join(assetsDir, name), 'utf8') }));
}

function listChunksWithMarker(): string[] {
	return readdirSync(assetsDir)
		.filter((file) => file.endsWith('.js'))
		.filter((file) => readFileSync(path.join(assetsDir, file), 'utf8').includes(MARKER));
}

describe('page script splitting in production builds', () => {
	beforeAll(() => {
		appDir = copyFixtureApp(fixtureDir);
		assetsDir = path.join(appDir, 'dist/client/assets');
		const result = spawnSync(process.execPath, [cliPath, 'build', '--runtime', 'node'], {
			cwd: appDir,
			env: { ...process.env, VITEST: '', NODE_ENV: 'production' },
			encoding: 'utf8',
			timeout: 180_000,
		});
		if (result.status !== 0) {
			throw new Error(`ecopages build failed\n${result.stdout}\n${result.stderr}`);
		}
	}, 240_000);

	afterAll(() => {
		rmSync(appDir, { recursive: true, force: true });
	});

	it('emits the dynamically imported module as its own hashed file', () => {
		expect(listChunksWithMarker()).toHaveLength(1);
		expect(listChunksWithMarker()[0]).toMatch(/^big-[\w-]+\.js$/);
	});

	it.each([
		['two scripts', 'index.html'],
		['one script', 'single/index.html'],
	])('keeps the dynamic import out of the Page script with %s', (_label, htmlFile) => {
		const pageScripts = readPageScripts(htmlFile);
		const [bigChunk] = listChunksWithMarker();

		for (const pageScript of pageScripts) expect(pageScript.source).not.toContain(MARKER);

		const dynamicImport = new RegExp(`import\\(["'\`]\\./${bigChunk}["'\`]\\)`);
		const loaders = readdirSync(assetsDir)
			.filter((file) => file.endsWith('.js') && file !== bigChunk)
			.filter((file) => dynamicImport.test(readFileSync(path.join(assetsDir, file), 'utf8')));
		expect(loaders.length).toBeGreaterThan(0);
	});

	it('serves each script of a Page as its own file, which two Pages share', () => {
		const two = readPageScripts('index.html').map((script) => script.name);
		const one = readPageScripts('single/index.html').map((script) => script.name);

		expect(new Set(two).size).toBe(2);
		expect(one).toHaveLength(1);
		expect(two).toContain(one[0]);
	});
});
