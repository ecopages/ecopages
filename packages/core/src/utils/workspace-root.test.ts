import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it } from 'vitest';
import { findWorkspaceRoot } from './workspace-root.ts';

describe('findWorkspaceRoot', () => {
	const roots: string[] = [];
	afterEach(() => {
		for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
	});

	function tree(files: Record<string, string>): string {
		const root = path.fromNative(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'workspace-root-'))));
		roots.push(root);
		for (const [file, source] of Object.entries(files)) {
			fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
			fs.writeFileSync(path.join(root, file), source);
		}
		return root;
	}

	it('finds the nearest folder whose package.json declares workspaces', () => {
		const root = tree({ 'package.json': '{"workspaces":["apps/*"]}', 'apps/site/package.json': '{"name":"site"}' });

		expect(findWorkspaceRoot(path.join(root, 'apps/site'))).toBe(root);
	});

	it('reads a malformed package.json above the app as no marker', () => {
		const root = tree({
			'pnpm-workspace.yaml': "packages:\n  - 'group/*'\n",
			'group/package.json': '{ not json',
			'group/site/package.json': '{"name":"site"}',
		});

		expect(findWorkspaceRoot(path.join(root, 'group/site'))).toBe(root);
	});

	it('is the app root when no folder above it marks a workspace', () => {
		const root = tree({ 'site/package.json': '{"name":"site"}' });

		expect(findWorkspaceRoot(path.join(root, 'site'))).toBe(path.join(root, 'site'));
	});
});
