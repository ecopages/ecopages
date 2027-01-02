import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'vitest';
import {
	collectModuleSpecifiers,
	createDistManifest,
	findDeclarationClashes,
	findFixtureFiles,
	findRawTypeScriptFiles,
	findTestRunnerImports,
	findUnresolvedRelativeImports,
	type PackageManifest,
	scanPackageFiles,
} from './build-npm-packages.ts';
import { findPublishablePackageDirs, readJsonFile } from './package-utils.ts';

test('findUnresolvedRelativeImports reports relative targets missing from the tarball', () => {
	const packed = new Set(['src/a.js', 'src/lib/b.js', 'src/lib/c.js', 'src/data.json']);
	const source = [
		`import { b } from './lib/b.js';`,
		`export * from './lib/dist-missing.js';`,
		`import './data.json';`,
		`const lazy = () => import('../src/lib/c.js');`,
		`const gone = () => import("./gone.js");`,
		`import { x } from '@ecopages/core';`,
		`/** Example: import './in-comment.css' */`,
		`write('import "./generated.d.js";');`,
		"const generated = `await import('./${SERVER_BUNDLE_IMPLEMENTATION_FILENAME}')`;",
		"const templated = `result: ${import('./missing-template-expression.js')}`;",
	].join('\n');

	assert.deepEqual(findUnresolvedRelativeImports('src/a.js', source, packed), [
		'src/lib/dist-missing.js',
		'src/gone.js',
		'src/missing-template-expression.js',
	]);
});

test('findRawTypeScriptFiles reports TypeScript sources and leaves declarations and JavaScript', () => {
	const files = [
		'index.js',
		'index.d.ts',
		'a.d.mts',
		'b.d.cts',
		'src/leak.ts',
		'view.tsx',
		'c.mts',
		'd.cts',
		'e.json',
	];
	assert.deepEqual(findRawTypeScriptFiles(files), ['c.mts', 'd.cts', 'src/leak.ts', 'view.tsx']);
});

test('findTestRunnerImports ignores generated source strings', () => {
	const source = [
		`import { test } from 'vitest';`,
		`export { vi } from 'vitest/browser';`,
		`const dynamic = () => import('vitest/utils');`,
		"const generated = `import('vitest')`;",
	].join('\n');

	assert.deepEqual(findTestRunnerImports('src/a.js', source), ['vitest', 'vitest/browser', 'vitest/utils']);
});

test('findFixtureFiles reports every spelling of a fixture', () => {
	assert.deepEqual(
		findFixtureFiles([
			'src/adapters/host-policy.fixture.js',
			'src/router/navigation-head.fixture.css',
			'src/router/staged.test-fixtures.d.ts',
			'src/fixtures/page.js',
			'src/markup-fixtures.js',
			'src/plugins/tsconfig-import-resolver.js',
		]),
		[
			'src/adapters/host-policy.fixture.js',
			'src/router/navigation-head.fixture.css',
			'src/router/staged.test-fixtures.d.ts',
			'src/fixtures/page.js',
			'src/markup-fixtures.js',
		],
	);
});

test('findDeclarationClashes reports a handwritten declaration a TypeScript source would emit', () => {
	assert.deepEqual(
		findDeclarationClashes(
			['src/env.ts', 'src/view.tsx', 'src/plain.js', 'src/environment.ts'],
			['src/env.d.ts', 'src/view.d.ts', 'src/plain.d.ts', 'src/globals.d.ts'],
		),
		['src/env.d.ts', 'src/view.d.ts'],
	);
});

test('createDistManifest strips development-only manifest fields', () => {
	const distManifest = createDistManifest(
		{
			name: '@ecopages/example',
			private: true,
			files: ['src'],
			scripts: { build: 'tsc' },
			devDependencies: {
				vitest: '^4.1.6',
			},
			main: './src/index.ts',
			type: 'module',
		},
		'1.2.3',
	);

	assert.equal(distManifest.version, '1.2.3');
	assert.equal('private' in distManifest, false);
	assert.equal('files' in distManifest, false);
	assert.equal('scripts' in distManifest, false);
	assert.equal('devDependencies' in distManifest, false);
	assert.equal(distManifest.main, './src/index.js');
});

test('createDistManifest keeps publish access and drops directory', () => {
	const distManifest = createDistManifest(
		{
			name: '@ecopages/example',
			main: './src/index.ts',
			publishConfig: {
				access: 'public',
				directory: 'dist',
			},
		},
		'1.2.3',
	);

	assert.deepEqual(distManifest.publishConfig, {
		access: 'public',
	});
});

test('createDistManifest rewrites workspace ranges but preserves publish metadata', () => {
	const distManifest = createDistManifest(
		{
			name: '@ecopages/example',
			dependencies: {
				'@ecopages/core': 'workspace:*',
			},
			peerDependencies: {
				'@ecopages/runtime': 'workspace:*',
			},
			optionalDependencies: {
				'@ecopages/optional-runtime': 'workspace:*',
			},
			peerDependenciesMeta: {
				'@ecopages/runtime': {
					optional: true,
				},
			},
			overrides: {
				esbuild: '^0.28.0',
			},
			exports: {
				'.': {
					default: './src/index.ts',
					types: './src/index.ts',
				},
			},
		},
		'9.9.9',
	);

	assert.deepEqual(distManifest.dependencies, {
		'@ecopages/core': '9.9.9',
	});
	assert.deepEqual(distManifest.peerDependencies, {
		'@ecopages/runtime': '9.9.9',
	});
	assert.deepEqual(distManifest.optionalDependencies, {
		'@ecopages/optional-runtime': '9.9.9',
	});
	assert.deepEqual(distManifest.peerDependenciesMeta, {
		'@ecopages/runtime': {
			optional: true,
		},
	});
	assert.deepEqual(distManifest.overrides, {
		esbuild: '^0.28.0',
	});
	assert.deepEqual(distManifest.exports, {
		'.': {
			default: './src/index.js',
			types: './src/index.d.ts',
		},
	});
});

test('collectModuleSpecifiers reads past a generic arrow function', () => {
	const source = [`export const same = <T>(value: T) => value;`, `export { a } from '@ecopages/example';`].join('\n');

	assert.deepEqual(collectModuleSpecifiers('src/a.ts', source), ['@ecopages/example']);
});

/**
 * Inside the repository an import resolves through the source manifest, so only an install from npm fails on a subpath
 * the published manifest lacks.
 */
test('every subpath a published package imports or resolves of another is one that the other publishes', () => {
	const packages = findPublishablePackageDirs(path.resolve(import.meta.dirname, '../packages')).map((packageDir) => ({
		packageDir,
		manifest: readJsonFile<PackageManifest>(path.join(packageDir, 'package.json')),
	}));
	const published = new Map(
		packages.map(({ manifest }) => [manifest.name, createDistManifest(manifest, '1.2.3').exports]),
	);
	const uses = packages.flatMap(({ packageDir, manifest }) =>
		scanPackageFiles(packageDir, manifest).codeFiles.flatMap((file) => {
			const source = readFileSync(file, 'utf8');
			if (!source.includes('@ecopages/')) return [];
			const resolved = [...source.matchAll(/\.resolve\(\s*'(@ecopages\/[^']+)'/g)].map((match) => match[1]!);
			return [...collectModuleSpecifiers(file, source), ...resolved].map((specifier) => ({ file, specifier }));
		}),
	);
	const missing = uses.filter(({ specifier }) => {
		const [scope, name, ...subpath] = specifier.split('/');
		const exported = published.get(`${scope}/${name}`);
		if (subpath.length === 0 || typeof exported !== 'object' || exported === null) return false;
		return !Object.hasOwn(exported, `./${subpath.join('/')}`);
	});

	assert.ok(uses.some(({ specifier }) => specifier === '@ecopages/core/internal/server'));
	assert.ok(uses.some(({ specifier }) => specifier === '@ecopages/core/config/write-types'));
	assert.deepEqual(missing, []);
});

test('createDistManifest keeps a stylesheet export as a path, with no types', () => {
	const distManifest = createDistManifest(
		{
			name: '@ecopages/example',
			exports: { './config': './src/config.ts', './css/button.css': './src/css/button.css' },
			type: 'module',
		},
		'1.2.3',
	);

	assert.deepEqual(distManifest.exports, {
		'./config': { types: './src/config.d.ts', default: './src/config.js' },
		'./css/button.css': './src/css/button.css',
		'./config.ts': { types: './src/config.d.ts', default: './src/config.js' },
	});
});

test('createDistManifest points the content mapper at the emitted file', () => {
	const distManifest = createDistManifest(
		{
			name: '@ecopages/example',
			typescript: {
				contentMapper: { exec: ['node', './src/mapper/main.ts'], extensions: ['.module.css'] },
			},
		},
		'1.0.0',
	);

	assert.deepEqual(distManifest.typescript, {
		contentMapper: { exec: ['node', './src/mapper/main.js'], extensions: ['.module.css'] },
	});
});
