import * as fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { approvePnpmBuilds } from './pnpm-build-approvals.js';

describe('approvePnpmBuilds', () => {
	let root: string;
	let project: string;
	let approvals: string;

	beforeEach(() => {
		root = fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-approvals-'));
		project = path.join(root, 'group', 'my-app');
		approvals = path.join(project, 'pnpm-workspace.yaml');
		fs.mkdirSync(project, { recursive: true });
	});

	afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

	function writeManifest(manifest: Record<string, unknown>) {
		fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify(manifest));
	}

	it.each(['dependencies', 'devDependencies'])('approves only esbuild for a project with the CLI in %s', (block) => {
		writeManifest({ [block]: { ecopages: '1.0.0', '@ecopages/image-processor': '1.0.0' } });
		approvePnpmBuilds(project);
		expect(fs.readFileSync(approvals, 'utf8')).toBe('packages:\n  - .\nallowBuilds:\n  esbuild: true\n');
	});

	it('writes nothing for a project without the CLI', () => {
		writeManifest({ dependencies: { react: '19.0.0' } });
		approvePnpmBuilds(project);
		expect(fs.existsSync(approvals)).toBe(false);
	});

	it('keeps the file a template ships', () => {
		writeManifest({ devDependencies: { ecopages: '1.0.0' } });
		fs.writeFileSync(approvals, "packages:\n  - 'app'\n");
		approvePnpmBuilds(project);
		expect(fs.readFileSync(approvals, 'utf8')).toBe("packages:\n  - 'app'\n");
	});

	it('leaves a project inside a pnpm workspace in that workspace', () => {
		fs.writeFileSync(path.join(root, 'pnpm-workspace.yaml'), "packages:\n  - 'group/*'\n");
		writeManifest({ devDependencies: { ecopages: '1.0.0' } });
		approvePnpmBuilds(project);
		expect(fs.existsSync(approvals)).toBe(false);
	});

	it.each([
		['package.json', '{"workspaces":["group/*"]}'],
		['lerna.json', '{"packages":["group/*"]}'],
	])('approves esbuild below a workspace declared by %s, which pnpm does not read', (file, content) => {
		fs.writeFileSync(path.join(root, file), content);
		writeManifest({ devDependencies: { ecopages: '1.0.0' } });
		approvePnpmBuilds(project);
		expect(fs.existsSync(approvals)).toBe(true);
	});
});
