import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, test } from 'vitest';
import { publicPackageDistDirs, rewriteWorkspaceRanges, writeJsonFile } from './package-utils.ts';

const temporaryDirs: string[] = [];

afterEach(() => {
	for (const dir of temporaryDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

test('publicPackageDistDirs maps every public package at any depth and leaves private ones out', () => {
	const repoRoot = mkdtempSync(path.join(os.tmpdir(), 'ecopages-package-utils-'));
	temporaryDirs.push(repoRoot);
	const manifests = {
		core: { name: '@ecopages/core' },
		'processors/new-processor': { name: '@ecopages/new-processor' },
		'__internals/testing': { name: '@ecopages/testing', private: true },
	};
	for (const [dir, manifest] of Object.entries(manifests)) {
		const packageDir = path.join(repoRoot, 'packages', dir);
		mkdirSync(packageDir, { recursive: true });
		writeJsonFile(path.join(packageDir, 'package.json'), manifest);
	}

	assert.deepEqual(publicPackageDistDirs(repoRoot), {
		'@ecopages/core': path.join(repoRoot, 'packages/core/dist'),
		'@ecopages/new-processor': path.join(repoRoot, 'packages/processors/new-processor/dist'),
	});
});

test('rewriteWorkspaceRanges replaces workspace protocol ranges only', () => {
	assert.deepEqual(
		rewriteWorkspaceRanges(
			{
				'@ecopages/core': 'workspace:*',
				'@ecopages/logger': '^0.2.3',
			},
			'1.2.3',
		),
		{
			'@ecopages/core': '1.2.3',
			'@ecopages/logger': '^0.2.3',
		},
	);
});
