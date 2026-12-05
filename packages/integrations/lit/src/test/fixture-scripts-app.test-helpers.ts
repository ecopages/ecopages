import { cpSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';

const PACKAGE_ROOT = path.fromFileUrl(new URL('../..', import.meta.url));

/** An app that holds a copy of this folder's fixture scripts. */
export type FixtureScriptsApp = {
	readonly rootDir: string;
	readonly fixturesDir: string;
	/** A new work directory inside the app, so each renderer builds a dev server graph of its own. */
	createWorkDir(): string;
	remove(): void;
};

/**
 * Copies the fixture scripts into an app that installs the Lit package's dependencies.
 *
 * @remarks
 * The dev server graph loads an app's own modules and keeps installed packages external, so the scripts live in an
 * app of their own: inside the `@ecopages/lit` package they would be modules of that package imported by path.
 */
export function createFixtureScriptsApp(prefix: string): FixtureScriptsApp {
	const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), prefix)));
	const fixturesDir = path.join(rootDir, 'fixtures');
	cpSync(path.fromFileUrl(new URL('./fixtures/', import.meta.url)), fixturesDir, {
		recursive: true,
		filter: (source) => path.basename(source) !== 'mixed-server-dom-app',
	});
	symlinkSync(path.join(PACKAGE_ROOT, 'node_modules'), path.join(rootDir, 'node_modules'), 'dir');
	writeFileSync(
		path.join(rootDir, 'package.json'),
		JSON.stringify({ type: 'module', dependencies: { '@ecopages/core': '*', lit: '*' } }),
	);
	return {
		rootDir,
		fixturesDir,
		createWorkDir: () => path.fromNative(mkdtempSync(path.join(rootDir, '.eco-'))),
		remove: () => rmSync(rootDir, { recursive: true, force: true }),
	};
}
