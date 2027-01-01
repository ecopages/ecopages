import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { joinSourceKey, SourceKeys, sourceKeyDir, toSourceKey } from './source-key.ts';

const roots: string[] = [];

afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function write(file: string, content = ''): string {
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, content);
	return file;
}

/** A workspace whose app at `<base>/apps/site` links the named package `<base>/packages/ui`. */
function workspace(base = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-source-key-'))))) {
	roots.push(base);
	const rootDir = path.join(base, 'apps', 'site');
	const packageDir = path.join(base, 'packages', 'ui');
	write(path.join(packageDir, 'package.json'), JSON.stringify({ name: '@acme/ui', version: '1.2.0' }));
	mkdirSync(path.join(rootDir, 'node_modules', '@acme'), { recursive: true });
	symlinkSync(
		path.relative(path.join(rootDir, 'node_modules', '@acme'), packageDir),
		path.join(rootDir, 'node_modules', '@acme', 'ui'),
	);
	return { base, rootDir, packageDir };
}

describe('toSourceKey', () => {
	it('keys a file inside the app root by its path relative to the root', () => {
		const { rootDir } = workspace();

		expect(toSourceKey(rootDir, path.join(rootDir, 'src/pages/index.tsx'))).toBe('src/pages/index.tsx');
		expect(toSourceKey(rootDir, 'src/pages/index.tsx')).toBe('src/pages/index.tsx');
	});

	it('keys a file outside the app root by its package, whatever folder holds the package', () => {
		const { rootDir, packageDir } = workspace();
		const file = write(path.join(packageDir, 'src/button.ts'));

		expect(toSourceKey(rootDir, file)).toBe('package:@acme/ui@1.2.0/src/button.ts');
	});

	it('keys a file the same through the node_modules link of a linked package as by its real path', () => {
		const { rootDir, packageDir } = workspace();
		write(path.join(packageDir, 'src/button.ts'));

		expect(toSourceKey(rootDir, path.join(rootDir, 'node_modules/@acme/ui/src/button.ts'))).toBe(
			'package:@acme/ui@1.2.0/src/button.ts',
		);
	});

	it('keys a package copied into a node_modules store inside the app root by its package', () => {
		const { rootDir } = workspace();
		const storeDir = path.join(rootDir, 'node_modules/.pnpm/@acme+kit@2.0.0/node_modules/@acme/kit');
		write(path.join(storeDir, 'package.json'), JSON.stringify({ name: '@acme/kit', version: '2.0.0' }));
		const file = write(path.join(storeDir, 'src/card.ts'));

		expect(toSourceKey(rootDir, file)).toBe('package:@acme/kit@2.0.0/src/card.ts');
	});

	it('keys a file inside the real path of a symlinked app root by its path relative to the root', () => {
		const { base, rootDir } = workspace();
		const linkedRoot = path.join(base, 'linked-site');
		symlinkSync(rootDir, linkedRoot);

		expect(toSourceKey(linkedRoot, path.join(rootDir, 'src/app.ts'))).toBe('src/app.ts');
	});

	it('keys a file reached through a symlink to the app root by its path relative to the real root', () => {
		const { base, rootDir } = workspace();
		const linkedRoot = path.join(base, 'linked-site');
		symlinkSync(rootDir, linkedRoot);
		write(path.join(rootDir, 'src/app.ts'));

		expect(toSourceKey(rootDir, path.join(linkedRoot, 'src/app.ts'))).toBe('src/app.ts');
	});

	it('fails for a file outside the app root and outside any named package, naming both', () => {
		const { base, rootDir } = workspace();
		const stray = write(path.join(base, 'shared/util.ts'));

		expect(() => toSourceKey(rootDir, stray)).toThrow(
			`${stray} is outside the app root ${rootDir} and outside any package with a name`,
		);
	});
});

describe('SourceKeys.toRootSpelledPath', () => {
	/** A workspace with a link to the app root beside it, and one to a folder of the root below it. */
	function linkedWorkspace() {
		const { base, rootDir } = workspace();
		write(path.join(rootDir, 'src/views/post.html'));
		const linkedRoot = path.join(base, 'linked-site');
		symlinkSync(rootDir, linkedRoot);
		symlinkSync(path.join(rootDir, 'src/views'), path.join(rootDir, 'src/alias'));
		return { base, rootDir, linkedRoot };
	}
	type Paths = ReturnType<typeof linkedWorkspace>;

	it.each([
		{
			name: 'respells the real path of a linked root',
			root: ({ linkedRoot }: Paths) => linkedRoot,
			file: ({ rootDir }: Paths) => path.join(rootDir, 'src/views/post.html'),
			expected: ({ linkedRoot }: Paths) => path.join(linkedRoot, 'src/views/post.html'),
		},
		{
			name: 'keeps a path under a root that is no link',
			root: ({ rootDir }: Paths) => rootDir,
			file: ({ rootDir }: Paths) => path.join(rootDir, 'src/views/post.html'),
			expected: ({ rootDir }: Paths) => path.join(rootDir, 'src/views/post.html'),
		},
		{
			name: 'keeps a path outside the real root',
			root: ({ linkedRoot }: Paths) => linkedRoot,
			file: ({ base }: Paths) => path.join(base, 'shared/post.html'),
			expected: ({ base }: Paths) => path.join(base, 'shared/post.html'),
		},
		{
			name: 'keeps a link below the root, under the respelled root',
			root: ({ linkedRoot }: Paths) => linkedRoot,
			file: ({ rootDir }: Paths) => path.join(rootDir, 'src/alias/post.html'),
			expected: ({ linkedRoot }: Paths) => path.join(linkedRoot, 'src/alias/post.html'),
		},
	])('$name', ({ root, file, expected }) => {
		const paths = linkedWorkspace();

		expect(new SourceKeys(root(paths)).toRootSpelledPath(file(paths))).toBe(expected(paths));
	});

	it('respells nothing once sealed', () => {
		const { rootDir, linkedRoot } = linkedWorkspace();
		const keys = new SourceKeys(linkedRoot);
		keys.seal({ declared: {}, paths: {} });
		const file = path.join(rootDir, 'src/views/post.html');

		expect(keys.toRootSpelledPath(file)).toBe(file);
	});
});

/** Writes a package `name@version` with `src/card.tsx` in `dir`. */
function writePackage(dir: string, name: string, version: string): string {
	write(path.join(dir, 'package.json'), JSON.stringify({ name, version }));
	return write(path.join(dir, 'src/card.tsx'));
}

function link(from: string, to: string): void {
	mkdirSync(path.dirname(from), { recursive: true });
	symlinkSync(path.relative(path.dirname(from), to), from);
}

describe('SourceKeys', () => {
	it('resolves a root-relative key against the app root', () => {
		const { rootDir } = workspace();

		expect(new SourceKeys(rootDir).resolve('src/pages/index.tsx')).toBe(path.join(rootDir, 'src/pages/index.tsx'));
	});

	it('resolves a key of a linked package to the folder it keyed, wherever the workspace sits', () => {
		const { rootDir, packageDir } = workspace();
		const file = write(path.join(packageDir, 'src/button.ts'));
		const keys = new SourceKeys(rootDir);

		const key = keys.key(path.join(rootDir, 'node_modules/@acme/ui/src/button.ts'));

		expect(key).toBe('package:@acme/ui@1.2.0/src/button.ts');
		expect(keys.resolve(key)).toBe(file);
	});

	it('resolves a key of a package copied into a node_modules store inside the root to that copy', () => {
		const { rootDir } = workspace();
		const file = writePackage(
			path.join(rootDir, 'node_modules/.pnpm/ui@file+packages+ui/node_modules/ui'),
			'ui',
			'1.0.0',
		);
		const keys = new SourceKeys(rootDir);

		const key = keys.key(file);

		expect(key).toBe('package:ui@1.0.0/src/card.tsx');
		expect(keys.resolve(key)).toBe(file);
		expect(keys.find(keys.resolve(key))).toBe(key);
	});

	it('refuses a package key it never keyed, as a start of an app that does not install the package carries it', () => {
		const { rootDir } = workspace();

		expect(new SourceKeys(rootDir).locate('package:ui@1.0.0/src/card.tsx')).toBeUndefined();
		expect(() => new SourceKeys(rootDir).resolve('package:ui@1.0.0/src/card.tsx')).toThrow(
			'No file for package:ui@1.0.0/src/card.tsx: this process has not compiled a file of that package',
		);
	});

	it('resolves a key of a package only another linked package depends on to that package', () => {
		const { base, rootDir, packageDir } = workspace();
		const lib2 = writePackage(path.join(base, 'packages/lib2'), 'lib2', '2.0.0');
		link(path.join(packageDir, 'node_modules/lib2'), path.join(base, 'packages/lib2'));
		const keys = new SourceKeys(rootDir);

		const key = keys.key(path.join(packageDir, 'node_modules/lib2/src/card.tsx'));

		expect(key).toBe('package:lib2@2.0.0/src/card.tsx');
		expect(keys.resolve(key)).toBe(lib2);
	});

	it('keeps two versions of one package apart, each key resolving to its own folder', () => {
		const { base, rootDir } = workspace();
		const one = writePackage(path.join(base, 'store/kit@1/node_modules/kit'), 'kit', '1.0.0');
		const two = writePackage(path.join(base, 'store/kit@2/node_modules/kit'), 'kit', '2.0.0');
		const keys = new SourceKeys(rootDir);

		const [first, second] = [keys.key(one), keys.key(two)];

		expect([first, second]).toEqual(['package:kit@1.0.0/src/card.tsx', 'package:kit@2.0.0/src/card.tsx']);
		expect([keys.resolve(first), keys.resolve(second)]).toEqual([one, two]);
	});

	it('does not resolve a key the build made for a version the app no longer installs', () => {
		const { base, rootDir } = workspace();
		const built = new SourceKeys(rootDir).key(writePackage(path.join(base, 'store/kit'), 'kit', '1.0.0'));
		writePackage(path.join(base, 'store/kit'), 'kit', '1.1.0');
		const keys = new SourceKeys(rootDir);

		expect(keys.key(path.join(base, 'store/kit/src/card.tsx'))).toBe('package:kit@1.1.0/src/card.tsx');
		expect(() => keys.resolve(built)).toThrow(`No file for ${built}`);
	});

	it('resolves the key of a file it only found, for a lookup', () => {
		const { base, rootDir } = workspace();
		const card = writePackage(path.join(base, 'store/kit@1/node_modules/kit'), 'kit', '1.0.0');
		const keys = new SourceKeys(rootDir);

		expect(keys.resolve(keys.find(card)!)).toBe(card);
	});

	it('fails when one name and version is found in two folders, naming both', () => {
		const { base, rootDir } = workspace();
		const one = writePackage(path.join(base, 'store/a/node_modules/kit'), 'kit', '1.0.0');
		const two = writePackage(path.join(base, 'store/b/node_modules/kit'), 'kit', '1.0.0');
		const keys = new SourceKeys(rootDir);
		keys.find(one);

		expect(() => keys.find(two)).toThrow('Two installed copies of "kit@1.0.0"');
		expect(() => keys.find(two)).toThrow('align the versions of its peer dependencies too');
	});

	it('fails when one name and version is keyed from two folders, naming both', () => {
		const { base, rootDir } = workspace();
		const one = writePackage(path.join(base, 'store/a/node_modules/kit'), 'kit', '1.0.0');
		const two = writePackage(path.join(base, 'store/b/node_modules/kit'), 'kit', '1.0.0');
		const keys = new SourceKeys(rootDir);
		keys.key(one);

		expect(() => keys.key(two)).toThrow(
			`Two installed copies of "kit@1.0.0" were found at ${path.join(base, 'store/a/node_modules/kit')} and ${path.join(base, 'store/b/node_modules/kit')}`,
		);
	});

	it('hands the packages it keyed to another process, which resolves their keys to the same folders', () => {
		const { base, rootDir } = workspace();
		const card = writePackage(path.join(base, 'store/kit@1/node_modules/kit'), 'kit', '1.0.0');
		const built = new SourceKeys(rootDir);
		const key = built.key(card);
		const worker = new SourceKeys(rootDir);

		worker.adoptPackageFolders(structuredClone(built.packageFolders()));

		expect(worker.resolve(key)).toBe(card);
	});

	it('fails to adopt a package folder for a name and version it keyed from another folder, naming both', () => {
		const { base, rootDir } = workspace();
		const one = writePackage(path.join(base, 'store/a/node_modules/kit'), 'kit', '1.0.0');
		const keys = new SourceKeys(rootDir);
		keys.key(one);

		expect(() => keys.adoptPackageFolders({ 'kit@1.0.0': path.join(base, 'store/b/node_modules/kit') })).toThrow(
			`Two installed copies of "kit@1.0.0" were found at ${path.join(base, 'store/a/node_modules/kit')} and ${path.join(base, 'store/b/node_modules/kit')}`,
		);
	});

	it('keys a declared path that climbs out of the root as the build did, in a sealed start of a moved app', () => {
		const { base, rootDir } = workspace();
		write(path.join(base, 'package.json'), JSON.stringify({ name: 'mono', private: true }));
		write(path.join(base, 'shared/x.ts'));
		const built = new SourceKeys(rootDir);
		const declared = built.declared('src/components', '../../../../shared/x.ts');
		const started = new SourceKeys(path.join(base, 'deploy', 'site'));

		started.seal({ declared: structuredClone(built.declaredKeys()), paths: {} });

		expect(declared).toBe('package:mono/shared/x.ts');
		expect(started.declared('src/components', '../../../../shared/x.ts')).toBe(declared);
	});

	it('keys a declared path that climbs out of its package as the build did, in a start that never compiled it', () => {
		const { base, rootDir, packageDir } = workspace();
		writePackage(path.join(base, 'packages/lib2'), 'lib2', '2.0.0');
		const built = new SourceKeys(rootDir);
		built.key(write(path.join(packageDir, 'src/view.tsx')));
		const started = new SourceKeys(rootDir);

		expect(built.declared('package:@acme/ui@1.2.0/src', '../../lib2/src/card.tsx')).toBe(
			'package:lib2@2.0.0/src/card.tsx',
		);
		started.seal({ declared: built.declaredKeys(), paths: {} });
		expect(started.declared('package:@acme/ui@1.2.0/src', '../../lib2/src/card.tsx')).toBe(
			'package:lib2@2.0.0/src/card.tsx',
		);
	});

	it('keys a declared path into node_modules by its package, the one key of that file', () => {
		const { rootDir } = workspace();
		const keys = new SourceKeys(rootDir);

		expect(keys.declared('src', '../node_modules/@acme/ui/src/card.tsx')).toBe(
			'package:@acme/ui@1.2.0/src/card.tsx',
		);
		expect(keys.declared('src', '../node_modules/@acme/ui/src/card.tsx')).toBe(
			keys.key(path.join(rootDir, 'node_modules/@acme/ui/src/card.tsx')),
		);
	});

	it('keys an absolute declared path as the build did, in a sealed start with the package gone', () => {
		const { rootDir, packageDir } = workspace();
		write(path.join(packageDir, 'src/card.css'));
		const linked = path.join(rootDir, 'node_modules/@acme/ui/src/card.css');
		const built = new SourceKeys(rootDir);
		const declared = built.declared('src/components', linked);
		rmSync(packageDir, { recursive: true });
		const started = new SourceKeys(rootDir);

		started.seal({ declared: structuredClone(built.declaredKeys()), paths: {} });

		expect(declared).toBe('package:@acme/ui@1.2.0/src/card.css');
		expect(started.declared('src/components', linked)).toBe(declared);
	});

	it('keys absolute declared paths in the root as the build did, in a sealed start at another root', () => {
		const built = workspace();
		write(path.join(built.rootDir, 'src/styles/a.css'));
		symlinkSync('styles/a.css', path.join(built.rootDir, 'src/alias.css'));
		write(path.join(built.packageDir, 'src/card.css'));
		const keys = new SourceKeys(built.rootDir);
		const declare = (rootDir: string, keys: SourceKeys) =>
			['src/styles/a.css', 'src/alias.css', 'node_modules/@acme/ui/src/card.css'].map((file) =>
				keys.declared('src/pages', path.join(rootDir, file)),
			);
		const declared = declare(built.rootDir, keys);
		const moved = workspace();
		rmSync(moved.packageDir, { recursive: true });
		const started = new SourceKeys(moved.rootDir);
		started.seal(structuredClone({ declared: keys.declaredKeys(), paths: keys.pathKeys() }));
		const reads = (['exists', 'realpath', 'readFileSync'] as const).map((method) => vi.spyOn(fileSystem, method));

		expect(declared).toEqual(['src/styles/a.css', 'src/styles/a.css', 'package:@acme/ui@1.2.0/src/card.css']);
		expect(declare(moved.rootDir, started)).toEqual(declared);
		expect(JSON.stringify(keys.declaredKeys())).not.toContain(built.base);
		expect(reads.flatMap((spy) => spy.mock.calls)).toEqual([]);
	});

	it('keys a project path the build reached through a symlink by its record, reading no file at a sealed start', () => {
		const { rootDir } = workspace();
		write(path.join(rootDir, 'src/shared/page.tsx'));
		mkdirSync(path.join(rootDir, 'src/pages'), { recursive: true });
		symlinkSync('../shared/page.tsx', path.join(rootDir, 'src/pages/linked.tsx'));
		const built = new SourceKeys(rootDir);
		const linkedKey = built.key(path.join(rootDir, 'src/pages/linked.tsx'));
		built.key(path.join(rootDir, 'src/pages/index.tsx'));
		const started = new SourceKeys(rootDir);
		started.seal({ declared: {}, paths: structuredClone(built.pathKeys()) });
		const reads = (['exists', 'realpath', 'readFileSync'] as const).map((method) => vi.spyOn(fileSystem, method));

		expect(linkedKey).toBe('src/shared/page.tsx');
		expect(built.pathKeys()).toEqual({ 'src/pages/linked.tsx': 'src/shared/page.tsx' });
		expect(started.find(path.join(rootDir, 'src/pages/linked.tsx'))).toBe(linkedKey);
		expect(started.key('src/pages/index.tsx')).toBe('src/pages/index.tsx');
		expect(reads.flatMap((spy) => spy.mock.calls)).toEqual([]);
	});

	it('keeps the package key of a file in a package at a sealed start, reading only the package and the install', () => {
		const { rootDir, packageDir } = workspace();
		const file = write(path.join(packageDir, 'src/hydrate.ts'));
		const built = new SourceKeys(rootDir);
		built.key(file);
		const started = new SourceKeys(rootDir);
		started.seal({ declared: {}, paths: {}, linkedPackages: structuredClone(built.linkedPackages()) });
		const reads = (['exists', 'realpath', 'readFileSync'] as const).map((method) => vi.spyOn(fileSystem, method));

		expect(built.linkedPackages()).toEqual(['@acme/ui']);
		expect(started.key(file)).toBe('package:@acme/ui@1.2.0/src/hydrate.ts');
		expect(started.key(path.join(rootDir, 'node_modules/@acme/ui/src/hydrate.ts'))).toBe(
			'package:@acme/ui@1.2.0/src/hydrate.ts',
		);
		const outsidePackage = reads
			.flatMap((spy) => spy.mock.calls.map(([read]) => path.resolve(String(read))))
			.filter((read) => !read.startsWith(`${packageDir}/`) && !read.split('/').includes('node_modules'));
		expect(outsidePackage).toEqual([]);
	});

	it('keys a file of a linked package at a sealed start without listing node_modules, from the packages the build recorded', () => {
		const { rootDir, packageDir } = workspace();
		for (const name of ['left-pad', 'lodash', '@acme/other']) {
			write(path.join(rootDir, 'node_modules', name, 'package.json'), JSON.stringify({ name, version: '1.0.0' }));
		}
		const file = write(path.join(packageDir, 'src/hydrate.ts'));
		const listings = vi.spyOn(fileSystem, 'readdir');
		const built = new SourceKeys(rootDir);
		built.key(file);
		const started = new SourceKeys(rootDir);
		started.seal({ declared: {}, paths: {}, linkedPackages: built.linkedPackages() });

		expect(started.key(file)).toBe('package:@acme/ui@1.2.0/src/hydrate.ts');
		expect(listings).not.toHaveBeenCalled();
	});

	it('keys a file of a package linked under an alias at a moved sealed start, listing node_modules only in the build', () => {
		const aliased = () => {
			const { base, rootDir, packageDir } = workspace();
			rmSync(path.join(rootDir, 'node_modules/@acme'), { recursive: true });
			symlinkSync(
				path.relative(path.join(rootDir, 'node_modules'), packageDir),
				path.join(rootDir, 'node_modules/ui'),
			);
			return { base, rootDir, file: write(path.join(packageDir, 'src/hydrate.ts')) };
		};
		const built = aliased();
		const keys = new SourceKeys(built.rootDir);
		const key = keys.key(built.file);
		const moved = aliased();
		const started = new SourceKeys(moved.rootDir);
		started.seal(structuredClone({ declared: {}, paths: keys.pathKeys(), linkedPackages: keys.linkedPackages() }));
		const listings = vi.spyOn(fileSystem, 'readdir');

		expect(key).toBe('package:@acme/ui@1.2.0/src/hydrate.ts');
		expect(keys.linkedPackages()).toEqual(['ui']);
		expect(keys.pathKeys()).toEqual({});
		expect(started.key(moved.file)).toBe(key);
		expect(listings).not.toHaveBeenCalled();
	});

	it('has no key at a sealed start for a file of a linked package the build never keyed a file of', () => {
		const { rootDir, packageDir } = workspace();
		const started = new SourceKeys(rootDir);
		started.seal({ declared: {}, paths: {}, linkedPackages: [] });

		expect(started.find(write(path.join(packageDir, 'src/hydrate.ts')))).toBeUndefined();
	});

	it('keys the files of a source folder beside the root the build keyed by its record, and no other file of it, reading none of it at a sealed start', () => {
		const { base, rootDir } = workspace();
		const siteDir = path.join(base, 'shared-site');
		write(path.join(siteDir, 'package.json'), JSON.stringify({ name: 'shared-site' }));
		const page = write(path.join(siteDir, 'pages/about.tsx'));
		const built = new SourceKeys(rootDir);
		const pageKey = built.key(page);
		const inlineStyleKey = built.key(`${page}.css`);
		built.key(write(path.join(base, 'packages/ui/src/card.tsx')));
		const started = new SourceKeys(rootDir);
		started.seal({
			declared: {},
			paths: structuredClone(built.pathKeys()),
			files: { [path.relative(rootDir, page)]: pageKey },
		});
		const reads = (['exists', 'realpath', 'readFileSync'] as const).map((method) => vi.spyOn(fileSystem, method));

		expect(pageKey).toBe('package:shared-site/pages/about.tsx');
		expect(built.pathKeys()).toEqual({
			'../../shared-site/pages/about.tsx': pageKey,
			'../../shared-site/pages/about.tsx.css': inlineStyleKey,
		});
		expect(started.find(page)).toBe(pageKey);
		expect(started.find(`${page}.css`)).toBe(inlineStyleKey);
		expect(started.find(path.join(siteDir, 'pages/500.tsx'))).toBeUndefined();
		const inSite = reads
			.flatMap((spy) => spy.mock.calls.map(([read]) => path.resolve(String(read))))
			.filter((read) => read === siteDir || read.startsWith(`${siteDir}/`));
		expect(inSite).toEqual([]);
	});

	it('fails a declared path a sealed start cannot key without the build, naming it', () => {
		const { rootDir } = workspace();
		const started = new SourceKeys(rootDir);
		started.seal({ declared: {}, paths: {} });

		expect(started.declared('src/components', 'card.css')).toBe('src/components/card.css');
		expect(() => started.declared('src/components', '../../../shared/x.ts')).toThrow(
			'The production build did not record ../../../shared/x.ts, declared from src/components. Run `ecopages build` again.',
		);
	});

	it('keys a shared folder of a monorepo by the root package and resolves it to that folder', () => {
		const { base, rootDir } = workspace();
		write(path.join(base, 'package.json'), JSON.stringify({ name: 'mono', private: true }));
		const shared = write(path.join(base, 'shared/x.ts'));
		const keys = new SourceKeys(rootDir);

		const key = keys.key(shared);

		expect(key).toBe('package:mono/shared/x.ts');
		expect(keys.resolve(key)).toBe(shared);
	});
});

describe('source key arithmetic', () => {
	it('names the folder of a key and a file beside it, in the root and in a package', () => {
		expect(sourceKeyDir('src/components/card.tsx')).toBe('src/components');
		expect(sourceKeyDir('card.tsx')).toBe('');
		expect(sourceKeyDir('package:@acme/ui@1.2.0/card.tsx')).toBe('package:@acme/ui@1.2.0');
		expect(joinSourceKey('src/components', './card.css')).toBe('src/components/card.css');
		expect(joinSourceKey('package:@acme/ui@1.2.0/src', '../styles/card.css')).toBe(
			'package:@acme/ui@1.2.0/styles/card.css',
		);
		expect(joinSourceKey('package:@acme/ui@1.2.0', 'card.css')).toBe('package:@acme/ui@1.2.0/card.css');
	});

	it('has no key for a path that climbs out of the root or out of the package', () => {
		expect(joinSourceKey('src', '../../shared/x.css')).toBeUndefined();
		expect(joinSourceKey('package:ui@1.0.0/src', '../../other/x.css')).toBeUndefined();
		expect(joinSourceKey('src', '../node_modules/ui/src/view.tsx')).toBeUndefined();
		expect(joinSourceKey('package:ui@1.0.0', 'node_modules/dep/x.css')).toBeUndefined();
	});
});

/**
 * @remarks
 * Loads `SourceKeys` with the Windows flavor of `@ecopages/file-system/path`, resolving against a folder on drive `D:`,
 * so a root named without a drive resolves onto it as it does on Windows, on any OS.
 */
describe('SourceKeys on Windows', () => {
	it('locates an app key under the root it resolves, with its drive', async () => {
		vi.resetModules();
		vi.doMock('@ecopages/file-system/path', async (importOriginal) => {
			const actual = await importOriginal<typeof import('@ecopages/file-system/path')>();
			const windows = actual.createPath('win32');
			return {
				...actual,
				path: { ...windows, resolve: (...segments: string[]) => windows.resolve('D:/work', ...segments) },
			};
		});
		try {
			const { SourceKeys: WindowsSourceKeys } = await import('./source-key.ts');

			expect(new WindowsSourceKeys('/app').locate('src/x.ts')).toBe('D:/app/src/x.ts');
		} finally {
			vi.doUnmock('@ecopages/file-system/path');
			vi.resetModules();
		}
	});
});
