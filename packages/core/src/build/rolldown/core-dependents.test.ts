import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { path } from '@ecopages/file-system/path';
import { dependsOnCore } from './core-dependents.ts';

const roots: string[] = [];

function writePackage(root: string, name: string, manifest: Record<string, unknown>): string {
	const dir = path.join(root, 'node_modules', name);
	mkdirSync(path.join(dir, 'dist'), { recursive: true });
	writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version: '1.0.0', ...manifest }));
	writeFileSync(path.join(dir, 'dist', 'package.json'), JSON.stringify({ type: 'module' }));
	writeFileSync(path.join(dir, 'dist', 'index.js'), 'export {};\n');
	return path.join(dir, 'dist', 'index.js');
}

afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('dependsOnCore', () => {
	it("reads the package's own manifest, past a nested package.json that only sets the module type", () => {
		const root = path.fromNative(mkdtempSync(path.join(tmpdir(), 'core-dependents-')));
		roots.push(root);

		expect(dependsOnCore(writePackage(root, 'core-plugin', { peerDependencies: { '@ecopages/core': '*' } }))).toBe(
			true,
		);
		expect(dependsOnCore(writePackage(root, 'plain-lib', { dependencies: { zod: '*' } }))).toBe(false);
	});
});
