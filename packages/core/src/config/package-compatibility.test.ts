import { path } from '@ecopages/file-system/path';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

type PackageManifest = {
	name?: string;
	private?: boolean;
	dependencies?: Record<string, string>;
	peerDependencies?: Record<string, string>;
};

function readManifest(relativePath: string): PackageManifest {
	const manifestPath = path.resolve(path.dirname(path.fromFileUrl(import.meta.url)), '../../../..', relativePath);
	return JSON.parse(readFileSync(manifestPath, 'utf-8')) as PackageManifest;
}

function resolveRepoPath(relativePath: string): string {
	return path.resolve(path.dirname(path.fromFileUrl(import.meta.url)), '../../../..', relativePath);
}

function collectPackageManifestPaths(relativeDir: string): string[] {
	const dirPath = resolveRepoPath(relativeDir);
	if (!existsSync(dirPath) || !statSync(dirPath).isDirectory()) {
		return [];
	}

	return readdirSync(dirPath, { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => path.join(relativeDir, entry.name, 'package.json'))
		.filter((manifestPath) => existsSync(resolveRepoPath(manifestPath)));
}

function collectCorePeerPackagePaths(): string[] {
	const packagePaths = [
		...collectPackageManifestPaths('packages/integrations'),
		...collectPackageManifestPaths('packages/processors'),
		'packages/browser-router/package.json',
	];

	return packagePaths.filter((packagePath) => {
		const manifest = readManifest(packagePath);
		return manifest.name?.startsWith('@ecopages/') && !manifest.private;
	});
}

describe('published package compatibility', () => {
	test('public integrations and processors peer @ecopages/core', () => {
		const packages = collectCorePeerPackagePaths();
		expect(packages.length).toBeGreaterThan(0);

		for (const packagePath of packages) {
			const manifest = readManifest(packagePath);
			expect(manifest.peerDependencies?.['@ecopages/core'], packagePath).toBeDefined();
			expect(manifest.dependencies?.['@ecopages/core'], packagePath).toBeUndefined();
		}
	});
});
