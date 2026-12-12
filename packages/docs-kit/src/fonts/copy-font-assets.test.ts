import { path } from '@ecopages/file-system/path';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { copyFontAssets } from './copy-font-assets.ts';

let root: string;

/** Installs a stub Fontsource package whose files hold their own name. */
function installFontsource(pkg: string, files: readonly string[]) {
	const packageRoot = path.join(root, 'node_modules', pkg);
	mkdirSync(path.join(packageRoot, 'files'), { recursive: true });
	writeFileSync(path.join(packageRoot, 'package.json'), JSON.stringify({ name: pkg, version: '1.0.0' }));
	for (const file of files) writeFileSync(path.join(packageRoot, 'files', file), file);
}

beforeEach(() => {
	root = mkdtempSync(path.join(tmpdir(), 'docs-kit-fonts-'));
	writeFileSync(path.join(root, 'package.json'), '{}');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('copyFontAssets', () => {
	it('copies each weight as <family>-latin-<weight>-normal.woff2, removes a stale file and returns the paths written', async () => {
		installFontsource('@fontsource/stub', [
			'stub-latin-400-normal.woff2',
			'stub-latin-700-normal.woff2',
			'stub-latin-900-normal.woff2',
		]);
		const destination = path.join(root, 'public/fonts');
		mkdirSync(destination, { recursive: true });
		writeFileSync(path.join(destination, 'stub-latin-900-normal.woff2'), 'stale');

		const written = await copyFontAssets({
			faces: [{ pkg: '@fontsource/stub', family: 'stub', weights: [400, 700] }],
			destination,
			resolveFrom: path.join(root, 'package.json'),
		});

		expect(written).toEqual([
			path.join(destination, 'stub-latin-400-normal.woff2'),
			path.join(destination, 'stub-latin-700-normal.woff2'),
		]);
		expect(readdirSync(destination).sort()).toEqual(['stub-latin-400-normal.woff2', 'stub-latin-700-normal.woff2']);
		expect(readFileSync(path.join(destination, 'stub-latin-700-normal.woff2'), 'utf8')).toBe(
			'stub-latin-700-normal.woff2',
		);
	});

	it('fails when the package has no file for a weight', async () => {
		installFontsource('@fontsource/stub', ['stub-latin-400-normal.woff2']);

		await expect(
			copyFontAssets({
				faces: [{ pkg: '@fontsource/stub', family: 'stub', weights: [500] }],
				destination: path.join(root, 'public/fonts'),
				resolveFrom: path.join(root, 'package.json'),
			}),
		).rejects.toThrow();
	});
});
