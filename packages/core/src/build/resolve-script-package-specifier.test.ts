import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it } from 'vitest';
import { assertClassicInlineScript } from '../route-renderer/page-loading/inline-script-check.ts';
import { declareAssetEntries } from '../route-renderer/page-loading/declared-asset-collection.ts';
import { declareLazyScriptEntries } from '../route-renderer/page-loading/lazy-entry-collection.ts';
import { assignSsrPreloadScripts } from '../route-renderer/orchestration/custom-element-scripts/custom-element-script-preloader.ts';
import { bindComponentIdentity } from '../eco/component-identity.ts';
import { SourceKeys } from '../utils/source-key.ts';
import { resolveScriptPackageSpecifier } from './resolve-script-package-specifier.ts';

const roots: string[] = [];

afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function write(file: string, content = ''): string {
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, content);
	return file;
}

/**
 * An app at `<base>/apps/site` whose `node_modules` links the workspace package `@acme/ui` and holds the installed
 * package `plain-kit`.
 *
 * @remarks
 * `@acme/ui` exports `./elements` only for the `import` condition, so a `require`-style lookup cannot resolve it.
 */
function app() {
	const base = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-script-specifier-'))));
	roots.push(base);
	const rootDir = path.join(base, 'apps', 'site');
	const uiDir = path.join(base, 'packages', 'ui');
	write(
		path.join(uiDir, 'package.json'),
		JSON.stringify({
			name: '@acme/ui',
			version: '1.2.0',
			type: 'module',
			exports: {
				'./elements': { types: './lib/elements.d.ts', import: './lib/elements/index.js' },
				'./client': './lib/client.js',
			},
		}),
	);
	const elements = write(
		path.join(uiDir, 'lib/elements/index.js'),
		"customElements.define('acme-card', class {});\n",
	);
	const client = write(path.join(uiDir, 'lib/client.js'));
	mkdirSync(path.join(rootDir, 'node_modules', '@acme'), { recursive: true });
	symlinkSync(
		path.relative(path.join(rootDir, 'node_modules', '@acme'), uiDir),
		path.join(rootDir, 'node_modules', '@acme', 'ui'),
	);
	const kitDir = path.join(rootDir, 'node_modules/.pnpm/plain-kit@3.0.0/node_modules/plain-kit');
	write(path.join(kitDir, 'package.json'), JSON.stringify({ name: 'plain-kit', version: '3.0.0', main: 'main.js' }));
	const kitMain = write(path.join(kitDir, 'main.js'));
	symlinkSync(kitDir, path.join(rootDir, 'node_modules', 'plain-kit'));
	write(path.join(rootDir, 'src/includes/html.tsx'));
	const own = write(path.join(rootDir, 'src/includes/own.script.ts'));
	const keys = new SourceKeys(rootDir);
	keys.useSpecifierResolver(resolveScriptPackageSpecifier);
	return { rootDir, keys, elements, client, kitMain, own };
}

const declaringFile = 'src/includes/html.tsx';

describe('declaredScript', () => {
	it('keys a path relative to the declaring file as it always did', () => {
		const { keys, own } = app();

		expect(keys.declaredScript(declaringFile, './own.script.ts')).toBe('src/includes/own.script.ts');
		expect(keys.resolve(keys.declaredScript(declaringFile, './own.script.ts'))).toBe(own);
	});

	it('resolves a package specifier through the package exports to the key of the file it names', () => {
		const { keys, elements, client } = app();

		const key = keys.declaredScript(declaringFile, '@acme/ui/elements');

		expect(key).toBe('package:@acme/ui@1.2.0/lib/elements/index.js');
		expect(keys.resolve(key)).toBe(elements);
		expect(keys.resolve(keys.declaredScript(declaringFile, '@acme/ui/client'))).toBe(client);
	});

	it('keys an installed package by its package, not by the path through node_modules', () => {
		const { keys, kitMain } = app();

		const key = keys.declaredScript(declaringFile, 'plain-kit');

		expect(key).toBe('package:plain-kit@3.0.0/main.js');
		expect(keys.resolve(key)).toBe(kitMain);
	});

	it('names the specifier and the declaring file when no package provides it', () => {
		const { keys } = app();

		expect(() => keys.declaredScript(declaringFile, '@acme/ui/missing')).toThrow(
			/src\/includes\/html\.tsx.*`@acme\/ui\/missing`/s,
		);
		expect(() => keys.declaredScript(declaringFile, 'own.script.ts')).toThrow(/`own\.script\.ts`.*`\.\/`/s);
	});

	it('finds a package installed after the first lookup missed', () => {
		const { keys, rootDir } = app();
		expect(() => keys.declaredScript(declaringFile, 'late-kit')).toThrow(/`late-kit`/);

		const lateDir = path.join(rootDir, 'node_modules/late-kit');
		write(path.join(lateDir, 'package.json'), JSON.stringify({ name: 'late-kit', version: '1.0.0' }));
		write(path.join(lateDir, 'index.js'));

		expect(keys.declaredScript(declaringFile, 'late-kit')).toBe('package:late-kit@1.0.0/index.js');
	});

	it.each([
		['.env.js', ''],
		['link.js', ', which leads to node_modules/denied-kit/.env.js'],
	])('refuses a package file that leads to a file browser code may not hold: %s', (entry, leadsTo) => {
		const { keys, rootDir } = app();
		const denied = path.join(rootDir, 'node_modules/denied-kit');
		write(
			path.join(denied, 'package.json'),
			JSON.stringify({ name: 'denied-kit', version: '1.0.0', exports: `./${entry}` }),
		);
		write(path.join(denied, 'production.js'));
		symlinkSync('production.js', path.join(denied, '.env.js'));
		symlinkSync('.env.js', path.join(denied, 'link.js'));

		expect(() => keys.declaredScript(declaringFile, 'denied-kit')).toThrow(
			`a page loads node_modules/denied-kit/${entry}${leadsTo}\n`,
		);
	});

	it('refuses a script beside the declaring file that links to a file browser code may not hold', () => {
		const { keys, rootDir } = app();
		const dir = path.join(rootDir, 'src/includes');
		write(path.join(dir, 'production.js'));
		symlinkSync('production.js', path.join(dir, '.env.js'));
		symlinkSync('.env.js', path.join(dir, 'link.js'));

		expect(() => keys.declaredScript(declaringFile, './link.js')).toThrow(
			'a page loads src/includes/link.js, which leads to src/includes/.env.js\n',
		);
	});

	it('is replayed from the build record at a sealed start, which resolves nothing', () => {
		const { keys, rootDir } = app();
		const key = keys.declaredScript(declaringFile, '@acme/ui/elements');
		const started = new SourceKeys(rootDir);
		started.seal(structuredClone({ declared: keys.declaredKeys(), paths: keys.pathKeys() }));

		expect(started.declaredScript(declaringFile, '@acme/ui/elements')).toBe(key);
		expect(() => started.declaredScript(declaringFile, '@acme/ui/client')).toThrow(
			/did not record @acme\/ui\/client/,
		);
	});

	it('fails without a build runtime to resolve it, naming the specifier and the declaring file', () => {
		const { rootDir } = app();

		expect(() => new SourceKeys(rootDir).declaredScript(declaringFile, '@acme/ui/elements')).toThrow(
			/src\/includes\/html\.tsx.*`@acme\/ui\/elements`/s,
		);
	});
});

describe('script declarations', () => {
	const errors = { invalidStylesheetEntry: 'invalid stylesheet', invalidScriptEntry: 'invalid script' };

	it('declares an eager script by its specifier as a script asset of the package file', () => {
		const { keys } = app();

		const [declared] = declareAssetEntries({
			stylesheetEntries: [],
			scriptEntries: [{ src: '@acme/ui/elements', ssr: true }, '@acme/ui/client'],
			componentDir: 'src/includes',
			componentFile: declaringFile,
			keys,
			errors,
			checkInlineScript: assertClassicInlineScript,
		});

		expect(declared?.asset).toMatchObject({
			kind: 'script',
			source: 'file',
			sourceKey: 'package:@acme/ui@1.2.0/lib/elements/index.js',
		});
	});

	it('declares a lazy script by its specifier, with no predicted URL, and a relative one with its URL', () => {
		const { keys } = app();

		const [bySpecifier, byPath] = declareLazyScriptEntries({
			scriptEntries: [
				{ src: '@acme/ui/elements', lazy: { 'on:idle': true } },
				{ src: './own.script.ts', lazy: { 'on:idle': true } },
			],
			keys,
			componentDir: 'src/includes',
			componentFile: declaringFile,
			resolveLazyScripts: () => '/assets/includes/own.script.js',
			lazyScriptMissingSrcMessage: 'a lazy script needs src',
		});

		expect(bySpecifier?.fallbackUrl).toBeUndefined();
		expect(bySpecifier?.createAsset('entry')).toMatchObject({
			sourceKey: 'package:@acme/ui@1.2.0/lib/elements/index.js',
		});
		expect(byPath?.fallbackUrl).toBe('/assets/includes/own.script.js');
		expect(byPath?.createAsset('entry')).toMatchObject({ sourceKey: 'src/includes/own.script.ts' });
	});

	it('assigns an ssr script declared by specifier under the key of the package file', () => {
		const { keys, rootDir } = app();
		const html = bindComponentIdentity(
			{ id: 'html', integration: 'lit', file: path.join(rootDir, declaringFile) },
			{ dependencies: { scripts: [{ src: '@acme/ui/elements', ssr: true }] } },
		);

		const assignment = assignSsrPreloadScripts(
			[{ config: html }],
			(componentFile, src) => keys.declaredScript(keys.toKey(componentFile), src),
			[{ name: 'lit', ssrScriptPreload: 'own-and-foreign' }],
		);

		expect(assignment.get('lit')).toEqual(['package:@acme/ui@1.2.0/lib/elements/index.js']);
	});
});
