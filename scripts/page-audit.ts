import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { readTemplateManifest } from './template-manifest.ts';

const repositoryRoot = path.resolve(import.meta.dirname, '..');

/** The folders of `pnpm-workspace.yaml` that hold the published and private packages. */
const PACKAGE_FOLDERS = ['packages', 'packages/integrations', 'packages/processors', 'packages/__internals'];

/** Files beside the templates and their packages that change what the audit sees or how it looks. */
const AUDIT_FILES = [
	'e2e/app-fixture.ts',
	'e2e/fixtures/templates/pages.test.e2e.ts',
	'pnpm-lock.yaml',
	'scripts/page-audit.ts',
];

type PackageManifest = {
	name: string;
	dependencies?: Record<string, string>;
	devDependencies?: Record<string, string>;
	optionalDependencies?: Record<string, string>;
	peerDependencies?: Record<string, string>;
};

function readPackageManifest(directory: string): PackageManifest {
	return JSON.parse(readFileSync(path.join(repositoryRoot, directory, 'package.json'), 'utf8')) as PackageManifest;
}

/** The repository-relative folders of the workspace packages the templates depend on, directly or through another. */
export function findTemplatePackageDirectories(): string[] {
	const workspace = new Map<string, { directory: string; manifest: PackageManifest }>();
	for (const folder of PACKAGE_FOLDERS) {
		for (const entry of readdirSync(path.join(repositoryRoot, folder))) {
			const directory = `${folder}/${entry}`;
			if (!existsSync(path.join(repositoryRoot, directory, 'package.json'))) continue;
			const manifest = readPackageManifest(directory);
			workspace.set(manifest.name, { directory, manifest });
		}
	}

	const used = new Set<string>();
	const addDependencies = (dependencies: Record<string, string> = {}) => {
		for (const name of Object.keys(dependencies)) {
			const dependency = workspace.get(name);
			if (!dependency || used.has(dependency.directory)) continue;
			used.add(dependency.directory);
			addDependencies(dependency.manifest.dependencies);
			addDependencies(dependency.manifest.optionalDependencies);
			addDependencies(dependency.manifest.peerDependencies);
		}
	};
	for (const template of readTemplateManifest().templates) {
		const manifest = readPackageManifest(`templates/${template.source}/${template.packageDirectory}`);
		addDependencies(manifest.dependencies);
		addDependencies(manifest.devDependencies);
	}
	return [...used].sort();
}

/**
 * Whether the browser tests must check every page of every template after a change to `changedFiles`.
 *
 * @param changedFiles - Repository-relative paths, as `git diff --name-only` prints them.
 */
export function needsPageAudit(changedFiles: readonly string[]): boolean {
	const folders = ['templates', ...findTemplatePackageDirectories()].map((directory) => `${directory}/`);
	return changedFiles.some((file) => AUDIT_FILES.includes(file) || folders.some((folder) => file.startsWith(folder)));
}
