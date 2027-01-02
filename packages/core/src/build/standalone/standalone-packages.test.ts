import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import {
	cpSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import type { Worker } from 'node:worker_threads';
import { originalPositionFor, TraceMap } from '@jridgewell/trace-mapping';
import MagicString from 'magic-string';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import type { EcoBuildPlugin } from '../contracts/build-types.ts';
import { assertBuildSucceeded } from '../build-log.ts';
import { defaultResolveConditions } from '../rolldown/resolve-conditions.ts';
import { RolldownBuildAdapter } from '../rolldown/rolldown-build-adapter.ts';
import type { ServerGraphPackageImport } from '../rolldown/server-graph-plugins.ts';
import { copyStandalonePackages } from './copy-standalone-packages.ts';
import { planStandalonePackages, type StandalonePlacement } from './plan-standalone-packages.ts';
import { assertStandalonePlatform } from '../../deployment/standalone-manifest.ts';
import { writeStandaloneServer } from './write-standalone-server.ts';

const conditionSets = [defaultResolveConditions('node', []), defaultResolveConditions('bun', [])];
const tempDirs: string[] = [];

afterEach(() => {
	for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
	const dir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-standalone-')));
	tempDirs.push(dir);
	return path.fromNative(realpathSync(dir));
}

/** Writes `files` below `dir`, each path relative to it, and returns `dir`. */
function write(dir: string, files: Record<string, string | object>): string {
	for (const [file, content] of Object.entries(files)) {
		mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
		writeFileSync(path.join(dir, file), typeof content === 'string' ? content : JSON.stringify(content));
	}
	return dir;
}

function pkg(name: string, version: string, extra: object = {}, files: Record<string, string> = {}) {
	return {
		[`node_modules/${name}/package.json`]: { name, version, main: 'index.js', ...extra },
		[`node_modules/${name}/index.js`]: 'module.exports = {};',
		...Object.fromEntries(
			Object.entries(files).map(([file, content]) => [`node_modules/${name}/${file}`, content]),
		),
	};
}

function paths(placements: readonly StandalonePlacement[]): Record<string, string> {
	return Object.fromEntries(placements.map((placement) => [placement.path, placement.version]));
}

describe('planStandalonePackages', () => {
	it('adds the installed optional dependencies a package loads its native addon from', async () => {
		const app = write(tempDir(), {
			...pkg(
				'native-host',
				'1.0.0',
				{ optionalDependencies: { 'native-host-arm': '1.0.0', 'native-host-x64': '1.0.0' } },
				{ 'index.js': 'module.exports = require(`native-host-${process.arch}`);' },
			),
			...pkg('native-host-arm', '1.0.0', {}, { 'binding.node': 'binary' }),
		});

		const plan = await planStandalonePackages({
			roots: [{ specifier: 'native-host', importer: path.join(app, 'app.js') }],
			include: [],
			rootDir: app,
			conditionSets,
		});

		expect(paths(plan.placements)).toEqual({ 'native-host': '1.0.0', 'native-host-arm': '1.0.0' });
	});

	it('finds a package the build made a linked package import, though only the app installs it', async () => {
		const app = write(tempDir(), pkg('integration', '1.0.0'));
		const linked = write(tempDir(), { 'package.json': { name: 'kit' }, 'toggle.js': '' });

		const plan = await planStandalonePackages({
			roots: [{ specifier: 'integration', importer: path.join(linked, 'toggle.js') }],
			include: [],
			rootDir: app,
			conditionSets,
		});

		expect(paths(plan.placements)).toEqual({ integration: '1.0.0' });
	});

	it('reaches the packages a Bun export target imports, which a Node scan never loads', async () => {
		const app = write(tempDir(), {
			...pkg(
				'dual',
				'1.0.0',
				{ exports: { bun: './server.bun.js', default: './server.node.js' } },
				{
					'server.bun.js': "import 'bun-only';",
					'server.node.js': 'export {};',
				},
			),
			...pkg('bun-only', '1.0.0'),
		});

		const plan = await planStandalonePackages({
			roots: [{ specifier: 'dual', importer: path.join(app, 'app.js') }],
			include: [],
			rootDir: app,
			conditionSets,
		});

		expect(paths(plan.placements)).toEqual({ dual: '1.0.0', 'bun-only': '1.0.0' });
	});

	it('follows the module a literal import.meta.resolve names, which the package imports by its URL', async () => {
		const app = write(tempDir(), {
			...pkg(
				'serves-script',
				'1.0.0',
				{ type: 'module' },
				{
					'index.js': "export const script = await import(import.meta.resolve('browser-script/client.js'));",
				},
			),
			...pkg('browser-script', '2.0.0', {}, { 'client.js': "import 'its-import';" }),
			...pkg('its-import', '1.0.0'),
		});

		const plan = await planStandalonePackages({
			roots: [{ specifier: 'serves-script', importer: path.join(app, 'app.js') }],
			include: [],
			rootDir: app,
			conditionSets,
		});

		expect(paths(plan.placements)).toEqual({
			'serves-script': '1.0.0',
			'browser-script': '2.0.0',
			'its-import': '1.0.0',
		});
	});

	it('adds the installed peer dependencies a package loads by a computed name, with their dependencies', async () => {
		const app = write(tempDir(), {
			...pkg(
				'renderer',
				'1.0.0',
				{
					peerDependencies: { 'dom-server': '^1', 'optional-peer': '^1', 'absent-peer': '^1' },
					peerDependenciesMeta: { 'optional-peer': { optional: true } },
				},
				{
					'index.js':
						"module.exports = (from) => require('node:module').createRequire(from)('dom-' + 'server');",
				},
			),
			...pkg('dom-server', '1.0.0', { dependencies: { scheduler: '^1' } }),
			...pkg('scheduler', '1.1.0'),
			...pkg('optional-peer', '1.0.0'),
		});

		const plan = await planStandalonePackages({
			roots: [{ specifier: 'renderer', importer: path.join(app, 'app.js') }],
			include: [],
			rootDir: app,
			conditionSets,
		});

		expect(paths(plan.placements)).toEqual({ renderer: '1.0.0', 'dom-server': '1.0.0', scheduler: '1.1.0' });
	});

	it('adds no peer of a package that loads nothing by a computed name, such as a peer it declares for its types', async () => {
		const app = write(tempDir(), {
			...pkg('typed-logger', '1.0.0', { peerDependencies: { compiler: '^1' } }),
			...pkg('compiler', '1.0.0'),
		});

		const plan = await planStandalonePackages({
			roots: [{ specifier: 'typed-logger', importer: path.join(app, 'app.js') }],
			include: [],
			rootDir: app,
			conditionSets,
		});

		expect(paths(plan.placements)).toEqual({ 'typed-logger': '1.0.0' });
	});

	it.each([
		[
			'require.resolve() of a variable',
			"module.exports = (name) => require('node:fs').readFileSync(require.resolve(name));",
		],
		['an alias of require', 'const load = require; module.exports = (name) => load(name);'],
		['require passed as a value', 'module.exports = (loadWith, name) => loadWith(require, name);'],
		['module.require()', 'module.exports = (name) => module.require(name);'],
		['__non_webpack_require__', 'module.exports = (name) => __non_webpack_require__(name);'],
	])('adds the peer a package loads through %s', async (_form, code) => {
		const app = write(tempDir(), {
			...pkg('loader', '1.0.0', { peerDependencies: { 'its-peer': '^1' } }, { 'index.js': code }),
			...pkg('its-peer', '1.0.0'),
		});

		const plan = await planStandalonePackages({
			roots: [{ specifier: 'loader', importer: path.join(app, 'app.js') }],
			include: [],
			rootDir: app,
			conditionSets,
		});

		expect(paths(plan.placements)).toEqual({ loader: '1.0.0', 'its-peer': '1.0.0' });
	});

	it('adds no peer of a package that loads only by literal names and reads require without calling it', async () => {
		const app = write(tempDir(), {
			...pkg(
				'literal-loader',
				'1.0.0',
				{ peerDependencies: { 'its-peer': '^1' } },
				{
					'index.js': [
						"require('./sibling.js');",
						"require.resolve('./sibling.js');",
						"import('./sibling.js');",
						"if (typeof require === 'function' && require.main === module) delete require.cache[__filename];",
						"module.exports = { require: './sibling.js' };",
						'// eslint-disable-next-line require-atomic-updates',
						"throw new TypeError('Decorators require a method target');",
					].join('\n'),
					'sibling.js': 'module.exports = {};',
				},
			),
			...pkg('its-peer', '1.0.0'),
		});

		const plan = await planStandalonePackages({
			roots: [{ specifier: 'literal-loader', importer: path.join(app, 'app.js') }],
			include: [],
			rootDir: app,
			conditionSets,
		});

		expect(paths(plan.placements)).toEqual({ 'literal-loader': '1.0.0' });
	});

	it('adds no manifest dependency of a peer the package imports literally, whose reached modules the scan walks', async () => {
		const app = write(tempDir(), {
			...pkg(
				'renderer',
				'1.0.0',
				{ peerDependencies: { framework: '^1' } },
				{
					'index.js':
						"require('framework/serve'); module.exports = (from) => require('node:module').createRequire(from);",
				},
			),
			...pkg('framework', '1.0.0', { dependencies: { bundler: '^1' } }, { 'serve.js': 'module.exports = {};' }),
			...pkg('bundler', '1.0.0'),
		});

		const plan = await planStandalonePackages({
			roots: [{ specifier: 'renderer', importer: path.join(app, 'app.js') }],
			include: [],
			rootDir: app,
			conditionSets,
		});

		expect(paths(plan.placements)).toEqual({ renderer: '1.0.0', framework: '1.0.0' });
	});

	it('copies a package build.standalone.include names, with its manifest dependencies', async () => {
		const app = write(tempDir(), {
			...pkg('loaded-by-name', '1.0.0', { dependencies: { 'its-dependency': '^1.0.0' } }),
			...pkg('its-dependency', '1.2.0'),
		});

		const plan = await planStandalonePackages({
			roots: [],
			include: ['loaded-by-name'],
			rootDir: app,
			conditionSets,
		});

		expect(paths(plan.placements)).toEqual({ 'loaded-by-name': '1.0.0', 'its-dependency': '1.2.0' });
	});

	it('adds the manifest dependencies of an included package the graph also imports', async () => {
		const app = write(tempDir(), {
			...pkg('imported', '1.0.0', { dependencies: { 'loaded-by-name': '^1.0.0' } }),
			...pkg('loaded-by-name', '1.0.0'),
		});

		const plan = await planStandalonePackages({
			roots: [{ specifier: 'imported', importer: path.join(app, 'app.js') }],
			include: ['imported'],
			rootDir: app,
			conditionSets,
		});

		expect(paths(plan.placements)).toEqual({ imported: '1.0.0', 'loaded-by-name': '1.0.0' });
	});

	it('places an npm alias at its alias, beside the package it aliases', async () => {
		const app = write(tempDir(), {
			...pkg('string-width', '5.0.0'),
			...pkg('cliui', '8.0.0', {}, { 'index.js': "require('string-width-cjs');" }),
			'node_modules/string-width-cjs/package.json': {
				name: 'string-width',
				version: '4.2.3',
				main: 'index.js',
			},
			'node_modules/string-width-cjs/index.js': 'module.exports = {};',
		});

		const plan = await planStandalonePackages({
			roots: [
				{ specifier: 'string-width', importer: path.join(app, 'app.js') },
				{ specifier: 'cliui', importer: path.join(app, 'app.js') },
			],
			include: [],
			rootDir: app,
			conditionSets,
		});

		expect(paths(plan.placements)).toEqual({
			'string-width': '5.0.0',
			cliui: '8.0.0',
			'string-width-cjs': '4.2.3',
		});
	});

	it('nests a second version below the package that imports it', async () => {
		const app = write(tempDir(), {
			...pkg('shared', '1.0.0'),
			...pkg('user', '1.0.0', {}, { 'index.js': "require('shared');" }),
			'node_modules/user/node_modules/shared/package.json': {
				name: 'shared',
				version: '2.0.0',
				main: 'index.js',
			},
			'node_modules/user/node_modules/shared/index.js': 'module.exports = {};',
		});

		const plan = await planStandalonePackages({
			roots: [
				{ specifier: 'shared', importer: path.join(app, 'app.js') },
				{ specifier: 'user', importer: path.join(app, 'app.js') },
			],
			include: [],
			rootDir: app,
			conditionSets,
		});

		expect(paths(plan.placements)).toEqual({ shared: '1.0.0', user: '1.0.0', 'user/node_modules/shared': '2.0.0' });
	});

	it('fails when the graph itself imports two versions of one package, naming both', async () => {
		const app = write(tempDir(), {
			...pkg('shared', '1.0.0'),
			'lib/node_modules/shared/package.json': { name: 'shared', version: '2.0.0', main: 'index.js' },
			'lib/node_modules/shared/index.js': 'module.exports = {};',
		});

		await expect(
			planStandalonePackages({
				roots: [
					{ specifier: 'shared', importer: path.join(app, 'app.js') },
					{ specifier: 'shared', importer: path.join(app, 'lib/view.js') },
				],
				include: [],
				rootDir: app,
				conditionSets,
			}),
		).rejects.toThrow(
			/imports shared at two versions, 1\.0\.0 from .*node_modules\/shared and 2\.0\.0 from .*lib\/node_modules\/shared/u,
		);
	});

	it('fails for an import of a package that is not installed', async () => {
		const app = tempDir();

		await expect(
			planStandalonePackages({
				roots: [{ specifier: 'missing-package', importer: path.join(app, 'app.js') }],
				include: [],
				rootDir: app,
				conditionSets,
			}),
		).rejects.toThrow(/imports missing-package from .*app\.js, which does not resolve there/u);
	});
});

function placement(dir: string, name: string, version: string, at: string, workspace = false): StandalonePlacement {
	return { name, version, dir, workspace, path: at };
}

/** Every entry below `dir`, relative to it. */
function entries(dir: string): string[] {
	return readdirSync(dir, { recursive: true, encoding: 'utf8' }).map(path.fromNative);
}

/** Every link below `dir`, relative to it. */
function links(dir: string): string[] {
	return entries(dir).filter((entry) => lstatSync(path.join(dir, entry)).isSymbolicLink());
}

describe('copyStandalonePackages', () => {
	it('writes each placement at its folder, nesting a second version, as files and never links', async () => {
		const source = write(tempDir(), {
			'shared-1/package.json': { name: 'shared', version: '1.0.0' },
			'shared-2/package.json': { name: 'shared', version: '2.0.0' },
			'user/package.json': { name: 'user', version: '1.0.0' },
			'user/index.js': 'export {};',
			'user/node_modules/ignored/package.json': { name: 'ignored', version: '1.0.0' },
		});
		symlinkSync('index.js', path.join(source, 'user/alias.js'));
		const serverDir = tempDir();

		const copied = await copyStandalonePackages(
			[
				placement(path.join(source, 'shared-1'), 'shared', '1.0.0', 'shared'),
				placement(path.join(source, 'user'), 'user', '1.0.0', 'user'),
				placement(path.join(source, 'shared-2'), 'shared', '2.0.0', 'user/node_modules/shared'),
			],
			serverDir,
			{ pinnedConditions: [] },
		);

		const nodeModules = path.join(serverDir, 'node_modules');
		expect(
			JSON.parse(readFileSync(path.join(nodeModules, 'user/node_modules/shared/package.json'), 'utf8')),
		).toEqual({
			name: 'shared',
			version: '2.0.0',
		});
		expect(readFileSync(path.join(nodeModules, 'user/alias.js'), 'utf8')).toBe('export {};');
		expect(links(serverDir)).toEqual([]);
		expect(readdirSync(path.join(nodeModules, 'user/node_modules'))).toEqual(['shared']);
		expect(copied.packages.map((pkg) => pkg.path)).toEqual(['shared', 'user', 'user/node_modules/shared']);
	});

	it('leaves the dotfiles of a package linked from outside node_modules behind, and copies an installed one whole', async () => {
		const linked = write(tempDir(), {
			'package.json': { name: '@acme/db', version: '1.0.0' },
			'index.js': 'export {};',
			'.env': 'DATABASE_URL=postgres://secret',
			'.env.local': 'TOKEN=secret',
			'.git/config': '[core]',
			'.npmrc': '//registry.npmjs.org/:_authToken=secret',
		});
		const installed = write(tempDir(), {
			'node_modules/data/package.json': { name: 'data', version: '1.0.0' },
			'node_modules/data/.data/table.json': '{}',
		});
		const serverDir = tempDir();

		await copyStandalonePackages(
			[
				placement(linked, '@acme/db', '1.0.0', '@acme/db'),
				placement(path.join(installed, 'node_modules/data'), 'data', '1.0.0', 'data'),
			],
			serverDir,
			{ pinnedConditions: [] },
		);

		const nodeModules = path.join(serverDir, 'node_modules');
		expect(readdirSync(path.join(nodeModules, '@acme/db')).sort()).toEqual(['index.js', 'package.json']);
		expect(readFileSync(path.join(nodeModules, 'data/.data/table.json'), 'utf8')).toBe('{}');
	});

	it('copies the links of an installed package that stay inside it, and skips one that escapes, dangles or loops', async () => {
		const installed = write(tempDir(), {
			'secret.txt': 'TOKEN=secret',
			'node_modules/linked/package.json': { name: 'linked', version: '1.0.0' },
			'node_modules/linked/index.js': 'export {};',
			'node_modules/linked/sub/part.js': 'export {};',
		});
		const dir = path.join(installed, 'node_modules/linked');
		symlinkSync('index.js', path.join(dir, 'alias.js'));
		symlinkSync('sub', path.join(dir, 'lib'));
		symlinkSync('..', path.join(dir, 'sub/up'));
		symlinkSync('../../secret.txt', path.join(dir, 'cfg'));
		symlinkSync('missing.js', path.join(dir, 'gone.js'));
		const serverDir = tempDir();

		await copyStandalonePackages([placement(dir, 'linked', '1.0.0', 'linked')], serverDir, {
			pinnedConditions: [],
		});

		const copy = path.join(serverDir, 'node_modules/linked');
		expect(entries(copy).sort()).toEqual([
			'alias.js',
			'index.js',
			'lib',
			'lib/part.js',
			'package.json',
			'sub',
			'sub/part.js',
		]);
		expect(links(serverDir)).toEqual([]);
	});

	it('skips a link of a package linked from outside node_modules that names a dotfile or dangles', async () => {
		const linked = write(tempDir(), {
			'package.json': { name: '@acme/db', version: '1.0.0' },
			'index.js': 'export {};',
			'.env': 'DATABASE_URL=postgres://secret',
			'.secrets/key': 'secret',
		});
		symlinkSync('.env', path.join(linked, 'settings'));
		symlinkSync('.secrets', path.join(linked, 'keys'));
		symlinkSync('missing.js', path.join(linked, 'gone.js'));
		const serverDir = tempDir();

		await copyStandalonePackages([placement(linked, '@acme/db', '1.0.0', '@acme/db')], serverDir, {
			pinnedConditions: [],
		});

		expect(readdirSync(path.join(serverDir, 'node_modules/@acme/db')).sort()).toEqual(['index.js', 'package.json']);
	});

	it('fails for a link of a package linked from outside node_modules that leads out of it, naming the link', async () => {
		const root = write(tempDir(), {
			'.env': 'DATABASE_URL=postgres://secret',
			'packages/db/package.json': { name: '@acme/db', version: '1.0.0' },
			'packages/db/index.js': 'export {};',
		});
		const linked = path.join(root, 'packages/db');
		symlinkSync('../../.env', path.join(linked, 'cfg'));

		await expect(
			copyStandalonePackages([placement(linked, '@acme/db', '1.0.0', '@acme/db')], tempDir(), {
				pinnedConditions: [],
			}),
		).rejects.toThrow(`${linked}/cfg links to ${root}/.env, outside the package`);
	});

	it('leaves the type declarations and source maps of a package behind, which no start loads', async () => {
		const installed = write(tempDir(), {
			'node_modules/typed/package.json': { name: 'typed', version: '1.0.0', types: './index.d.ts' },
			'node_modules/typed/index.js': 'export {};\n//# sourceMappingURL=index.js.map',
			'node_modules/typed/index.js.map': '{}',
			'node_modules/typed/index.d.ts': 'export {};',
			'node_modules/typed/index.d.mts': 'export {};',
			'node_modules/typed/index.d.ts.map': '{}',
			'node_modules/typed/schema.json': '{}',
		});
		const serverDir = tempDir();

		await copyStandalonePackages(
			[placement(path.join(installed, 'node_modules/typed'), 'typed', '1.0.0', 'typed')],
			serverDir,
			{ pinnedConditions: [] },
		);

		expect(readdirSync(path.join(serverDir, 'node_modules/typed')).sort()).toEqual([
			'index.js',
			'package.json',
			'schema.json',
		]);
	});

	it('copies a package that build.standalone.include names whole, its type declarations and source maps too', async () => {
		const installed = write(tempDir(), {
			'node_modules/typescript/package.json': { name: 'typescript', version: '5.0.0' },
			'node_modules/typescript/lib/typescript.js': 'export {};',
			'node_modules/typescript/lib/lib.es5.d.ts': 'interface Array<T> {}',
			'node_modules/typescript/lib/typescript.js.map': '{}',
		});
		const serverDir = tempDir();

		await copyStandalonePackages(
			[placement(path.join(installed, 'node_modules/typescript'), 'typescript', '5.0.0', 'typescript')],
			serverDir,
			{ pinnedConditions: [], whole: new Set(['typescript']) },
		);

		expect(readdirSync(path.join(serverDir, 'node_modules/typescript/lib')).sort()).toEqual([
			'lib.es5.d.ts',
			'typescript.js',
			'typescript.js.map',
		]);
	});

	it('compiles a workspace package to JavaScript that Node loads, renaming its specifiers and export map', async () => {
		const workspace = write(tempDir(), {
			'package.json': {
				name: '@acme/ui',
				version: '0.1.0',
				type: 'module',
				exports: {
					'.': './src/index.ts',
					'./button': { types: './src/button.ts', import: './src/button.tsx' },
				},
			},
			'src/index.ts': "import { label } from './label.ts';\nexport const greeting: string = `hello ${label}`;",
			'src/label.ts': "export const label: string = 'ui';",
			'src/button.tsx': 'export const button = (): string => "button";',
			'src/index.test.ts': "throw new Error('a test was copied');",
			'src/__fixtures__/page.ts': "throw new Error('a fixture was copied');",
		});
		const serverDir = tempDir();

		const copied = await copyStandalonePackages(
			[placement(workspace, '@acme/ui', '0.1.0', '@acme/ui', true)],
			serverDir,
			{ pinnedConditions: [] },
		);

		const dir = path.join(serverDir, 'node_modules/@acme/ui');
		expect(readdirSync(path.join(dir, 'src')).sort()).toEqual(['button.js', 'index.js', 'label.js']);
		expect(JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')).exports).toEqual({
			'.': './src/index.js',
			'./button': { types: './src/button.ts', import: './src/button.js' },
		});
		write(serverDir, { 'probe.mjs': "export { greeting } from '@acme/ui';" });
		const probe = await import(path.toFileUrl(path.join(serverDir, 'probe.mjs')).href);
		expect(probe.greeting).toBe('hello ui');
		expect(copied.keys).toEqual({
			'package:@acme/ui@0.1.0/src/button.js': 'package:@acme/ui@0.1.0/src/button.tsx',
			'package:@acme/ui@0.1.0/src/index.js': 'package:@acme/ui@0.1.0/src/index.ts',
			'package:@acme/ui@0.1.0/src/label.js': 'package:@acme/ui@0.1.0/src/label.ts',
		});
	});

	it('renames a workspace main and module written without ./ to the modules it compiles them to', async () => {
		const workspace = write(tempDir(), {
			'package.json': {
				name: '@acme/lib',
				version: '0.1.0',
				type: 'module',
				main: 'src/index.ts',
				module: 'src/index.mts',
			},
			'src/index.ts': "export const name: string = 'lib';",
			'src/index.mts': "export const name: string = 'lib';",
		});
		const serverDir = tempDir();

		await copyStandalonePackages([placement(workspace, '@acme/lib', '0.1.0', '@acme/lib', true)], serverDir, {
			pinnedConditions: [],
		});

		expect(
			JSON.parse(readFileSync(path.join(serverDir, 'node_modules/@acme/lib/package.json'), 'utf8')),
		).toMatchObject({ main: 'src/index.js', module: 'src/index.mjs' });
		write(serverDir, { 'probe.mjs': "export { name } from '@acme/lib';" });
		const probe = await import(path.toFileUrl(path.join(serverDir, 'probe.mjs')).href);
		expect(probe.name).toBe('lib');
	});

	it('pins export maps to the conditions the build added, so a plain run loads the target the build did', async () => {
		const source = write(tempDir(), {
			'package.json': {
				name: 'cond-pkg',
				version: '1.0.0',
				exports: { 'edge-light': './edge.js', default: './node.js' },
			},
		});
		const serverDir = tempDir();

		await copyStandalonePackages([placement(source, 'cond-pkg', '1.0.0', 'cond-pkg')], serverDir, {
			pinnedConditions: ['edge-light'],
		});

		expect(
			JSON.parse(readFileSync(path.join(serverDir, 'node_modules/cond-pkg/package.json'), 'utf8')).exports,
		).toBe('./edge.js');
	});

	it('keeps the target an earlier condition chose over an added one, as the build resolved it', async () => {
		const source = write(tempDir(), {
			'package.json': {
				name: 'cond-pkg',
				version: '1.0.0',
				exports: { import: './esm.mjs', 'edge-light': './edge.cjs' },
			},
			'esm.mjs': "export const target = 'esm';",
			'edge.cjs': "exports.target = 'edge';",
		});
		const serverDir = tempDir();

		await copyStandalonePackages([placement(source, 'cond-pkg', '1.0.0', 'cond-pkg')], serverDir, {
			pinnedConditions: ['edge-light'],
		});

		write(serverDir, {
			'probe.mjs': "export { target } from 'cond-pkg';",
			'probe.cjs': "module.exports = require('cond-pkg').target;",
		});
		const probe = await import(path.toFileUrl(path.join(serverDir, 'probe.mjs')).href);
		expect(probe.target).toBe('esm');
		expect(createRequire(import.meta.url)(path.join(serverDir, 'probe.cjs'))).toBe('edge');
	});

	it('leaves a declaration file specifier of a compiled workspace package as it is', async () => {
		const workspace = write(tempDir(), {
			'package.json': { name: '@acme/types', version: '0.1.0', type: 'module', exports: './index.ts' },
			'index.ts': "export const declarations: string = './index.d.ts';",
		});
		const serverDir = tempDir();

		await copyStandalonePackages([placement(workspace, '@acme/types', '0.1.0', '@acme/types', true)], serverDir, {
			pinnedConditions: [],
		});

		expect(readFileSync(path.join(serverDir, 'node_modules/@acme/types/index.js'), 'utf8')).toMatch(
			/["']\.\/index\.d\.ts["']/u,
		);
	});

	it('records the build platform of a package that holds a native addon', async () => {
		const source = write(tempDir(), {
			'package.json': { name: 'native', version: '1.0.0' },
			'native.node': 'binary',
		});
		const serverDir = tempDir();

		const copied = await copyStandalonePackages([placement(source, 'native', '1.0.0', 'native')], serverDir, {
			pinnedConditions: [],
		});

		expect(copied.packages[0]?.native).toMatchObject({ platform: process.platform, arch: process.arch });
	});
});

describe('writeStandaloneServer', () => {
	function appConfigWith(rootDir: string, imports: { specifier: string; importer?: string; emittedAs: string }[]) {
		return {
			rootDir,
			build: { standalone: { include: [] } },
			appRuntime: {
				serverGraphPackageImports: new Map(
					imports.map((entry) => [entry.emittedAs, { importer: undefined, ...entry }]),
				),
			},
		} as unknown as EcoPagesAppConfig;
	}

	/** Builds the server graph of `app/app.ts`, and returns its entry and the packages it imports. */
	async function buildServerGraph(app: string, plugins: EcoBuildPlugin[] = []) {
		const imports: ServerGraphPackageImport[] = [];
		const built = await new RolldownBuildAdapter().build({
			environment: 'server',
			entrypoints: { app: path.join(app, 'app.ts') },
			outdir: path.join(app, 'dist/server'),
			target: 'node',
			format: 'esm',
			externalPackages: true,
			preserveModules: true,
			root: app,
			plugins,
			serverGraph: {
				entryPath: path.join(app, 'app.ts'),
				appRoot: app,
				cwd: '.',
				integrations: [],
				onPackageImport: (packageImport) => imports.push(packageImport),
			},
		});
		assertBuildSucceeded(built, 'Build failed');
		const entry = built.outputs.find(({ path: output }) => path.basename(output).startsWith('app'))!;
		return { entry: entry.path, imports };
	}

	it('points an undeclared package the graph imports by its installed path at its bare name, and copies it', async () => {
		const app = write(tempDir(), {
			...pkg('undeclared', '1.0.0'),
			'dist/server/app.mjs': "import '../../node_modules/undeclared/index.js';\nexport {};",
		});
		const serverDir = path.join(app, 'dist/server');

		const standalone = await writeStandaloneServer(
			appConfigWith(app, [
				{
					specifier: 'undeclared',
					importer: path.join(app, 'src/app.ts'),
					emittedAs: '../../node_modules/undeclared/index.js',
				},
			]),
			serverDir,
		);

		expect(readFileSync(path.join(serverDir, 'app.mjs'), 'utf8')).toBe("import 'undeclared';\nexport {};");
		expect(standalone?.packages).toEqual([{ name: 'undeclared', version: '1.0.0', path: 'undeclared' }]);
		expect(readFileSync(path.join(serverDir, 'node_modules/undeclared/index.js'), 'utf8')).toBe(
			'module.exports = {};',
		);
	});

	it('points an installed file the graph names by its path at the copy, which no export of its package has to name', async () => {
		const app = write(tempDir(), {
			...pkg('@scope/kit', '1.0.0', { exports: { '.': './index.js' } }, { 'lib/store.js': '' }),
			'dist/server/app.mjs': "import '../../node_modules/@scope/kit/lib/store.js';\nexport {};",
		});
		const serverDir = path.join(app, 'dist/server');

		const standalone = await writeStandaloneServer(
			appConfigWith(app, [
				{
					specifier: path.join(app, 'node_modules/@scope/kit/lib/store.js'),
					importer: path.join(app, 'src/app.ts'),
					emittedAs: '../../node_modules/@scope/kit/lib/store.js',
				},
			]),
			serverDir,
		);

		expect(readFileSync(path.join(serverDir, 'app.mjs'), 'utf8')).toBe(
			"import './node_modules/@scope/kit/lib/store.js';\nexport {};",
		);
		expect(standalone?.packages).toEqual([{ name: '@scope/kit', version: '1.0.0', path: '@scope/kit' }]);
	});

	it('runs a package the graph compiles from its copy: it reads its own files, and starts its own worker', async () => {
		const app = write(tempDir(), {
			'package.json': { name: 'app', type: 'module', dependencies: { kit: '1.0.0' } },
			'node_modules/kit/package.json': { name: 'kit', version: '1.0.0', type: 'module', exports: './index.ts' },
			'node_modules/kit/index.ts': `import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
export const read = (): string => readFileSync(new URL('./mail.html', import.meta.url), 'utf8');
export const start = (): Worker => new Worker(new URL('./worker.ts', import.meta.url));
`,
			'node_modules/kit/worker.ts': `import { parentPort } from 'node:worker_threads';
parentPort!.postMessage('ready' as string);
`,
			'node_modules/kit/mail.html': 'mail',
			'app.ts': `export { read, start } from 'kit';
export const file: string = import.meta.resolve('kit');
`,
		});
		const serverDir = path.join(app, 'dist/server');
		const { entry, imports } = await buildServerGraph(app);

		await writeStandaloneServer(appConfigWith(app, imports), serverDir);
		renameSync(path.join(app, 'node_modules'), path.join(app, 'not_deployed'));

		const kit = (await import(path.toFileUrl(entry).href)) as { read(): string; start(): Worker };
		expect(kit.read()).toBe('mail');
		const worker = kit.start();
		onTestFinished(async () => void (await worker.terminate()));
		expect(await once(worker, 'message')).toEqual(['ready']);
	});

	it('points a location at the copied file, also when the graph imports the same file by the name of its package', async () => {
		const app = write(tempDir(), {
			'package.json': { name: 'app', type: 'module' },
			'node_modules/kit/package.json': { name: 'kit', version: '1.0.0', type: 'module', exports: './index.js' },
			'node_modules/kit/index.js': 'export const url = import.meta.url;\n',
			'app.ts': "export { url, urlOfInstalled } from 'kit?compiled';\n",
			'later.ts': "export { url } from 'kit';\n",
		});
		const serverDir = path.join(app, 'dist/server');
		const file = path.join(app, 'node_modules/kit/index.js');
		const { entry, imports } = await buildServerGraph(app, [
			{
				name: 'compiles-a-copy',
				setup(setup) {
					setup.onResolve({ filter: /^kit\?compiled$/ }, () => ({ path: `${file}?compiled` }));
					setup.onLoad({ filter: /index\.js\?compiled$/ }, () => ({
						contents:
							"export const url = import.meta.url;\nexport { url as urlOfInstalled } from '../../later.ts';\n",
						loader: 'js',
					}));
				},
			},
		]);
		expect(imports.filter(({ specifier }) => ['kit', file].includes(specifier))).toHaveLength(2);

		await writeStandaloneServer(appConfigWith(app, imports), serverDir);

		const location = path.toFileUrl(path.join(serverDir, 'node_modules/kit/index.js')).href;
		expect(await import(path.toFileUrl(entry).href)).toMatchObject({ url: location, urlOfInstalled: location });
	});

	it('holds a second version of a package beside the first when the graph names a file of it by its path', async () => {
		const shared = (dir: string, version: string) => ({
			[`${dir}/node_modules/shared/package.json`]: {
				name: 'shared',
				version,
				type: 'module',
				exports: './index.js',
			},
			[`${dir}/node_modules/shared/index.js`]: `import { depth } from 'depth';\nexport const version = '${version}/' + depth;`,
			[`${dir}/node_modules/shared/node_modules/depth/package.json`]: {
				name: 'depth',
				version,
				type: 'module',
				exports: './index.js',
			},
			[`${dir}/node_modules/shared/node_modules/depth/index.js`]: `export const depth = '${version}';`,
		});
		const app = write(tempDir(), {
			...shared('.', '1.0.0'),
			...shared('node_modules/kit', '2.0.0'),
			'node_modules/kit/package.json': { name: 'kit', version: '1.0.0' },
			'dist/server/app.mjs':
				"import { version } from 'shared';\nimport { version as nested } from '../../node_modules/kit/node_modules/shared/index.js';\nconsole.log(version, nested);",
		});
		const serverDir = path.join(app, 'dist/server');

		await writeStandaloneServer(
			appConfigWith(app, [
				{ specifier: 'shared', importer: path.join(app, 'src/app.ts'), emittedAs: 'shared' },
				{
					specifier: path.join(app, 'node_modules/kit/node_modules/shared/index.js'),
					importer: path.join(app, 'node_modules/kit/card.js'),
					emittedAs: '../../node_modules/kit/node_modules/shared/index.js',
				},
			]),
			serverDir,
		);
		rmSync(path.join(app, 'node_modules'), { recursive: true });

		const { stdout, stderr } = spawnSync(process.execPath, [path.join(serverDir, 'app.mjs')], { encoding: 'utf8' });
		expect(stderr).toBe('');
		expect(stdout.trim()).toBe('1.0.0/1.0.0 2.0.0/2.0.0');
	});

	it('copies what a package imports on a Bun with module-sync and on one without it', async () => {
		const app = write(tempDir(), {
			...pkg(
				'dual',
				'1.0.0',
				{ exports: { bun: { 'module-sync': './sync.js', default: './plain.js' }, default: './index.js' } },
				{ 'sync.js': "require('for-sync');", 'plain.js': "require('for-plain');" },
			),
			...pkg('for-sync', '1.0.0'),
			...pkg('for-plain', '1.0.0'),
			'dist/server/app.mjs': "import 'dual';",
		});

		const standalone = await writeStandaloneServer(
			appConfigWith(app, [{ specifier: 'dual', emittedAs: 'dual' }]),
			path.join(app, 'dist/server'),
		);

		expect(standalone?.packages.map(({ name }) => name).sort()).toEqual(['dual', 'for-plain', 'for-sync']);
	});

	/**
	 * @remarks
	 * The build runs with `--conditions=edge-light`, through `NODE_OPTIONS`, and the graph imports `cond-pkg` by its
	 * bare name. A copy of the server folder alone, run by a plain `node` with no flags, loads the `edge-light` target.
	 */
	it('makes a plain run of a copy load the export the build chose under its own --conditions', async () => {
		const app = write(tempDir(), {
			'node_modules/cond-pkg/package.json': {
				name: 'cond-pkg',
				version: '1.0.0',
				type: 'module',
				exports: { 'edge-light': './edge.js', default: './node.js' },
			},
			'node_modules/cond-pkg/edge.js': "export const target = 'edge';",
			'node_modules/cond-pkg/node.js': "export const target = 'node';",
			'dist/server/app.mjs': "import { target } from 'cond-pkg';\nconsole.log(target);",
		});
		vi.stubEnv('NODE_OPTIONS', '--conditions=edge-light');
		try {
			await writeStandaloneServer(
				appConfigWith(app, [{ specifier: 'cond-pkg', emittedAs: 'cond-pkg' }]),
				path.join(app, 'dist/server'),
			);
		} finally {
			vi.unstubAllEnvs();
		}
		const copy = tempDir();
		cpSync(path.join(app, 'dist/server'), path.join(copy, 'server'), { recursive: true });

		const run = spawnSync(process.execPath, [path.join(copy, 'server/app.mjs')], {
			env: { PATH: process.env.PATH ?? '' },
			encoding: 'utf8',
		});

		expect(run.stderr).toBe('');
		expect(run.stdout.trim()).toBe('edge');
	});

	it('keeps the source map of a module whose import it renames pointing at the original columns', async () => {
		const original = "import 'undeclared'; export const marker = 1;";
		const emitted = new MagicString(original);
		emitted.overwrite(8, 18, '../../node_modules/undeclared/index.js');
		const app = write(tempDir(), {
			...pkg('undeclared', '1.0.0'),
			'dist/server/app.mjs': `${emitted.toString()}\n//# sourceMappingURL=app.mjs.map`,
			'dist/server/app.mjs.map': emitted.generateMap({ source: '../../src/app.ts', hires: true }).toString(),
		});
		const serverDir = path.join(app, 'dist/server');

		await writeStandaloneServer(
			appConfigWith(app, [
				{
					specifier: 'undeclared',
					importer: path.join(app, 'src/app.ts'),
					emittedAs: '../../node_modules/undeclared/index.js',
				},
			]),
			serverDir,
		);

		const code = readFileSync(path.join(serverDir, 'app.mjs'), 'utf8');
		const map = new TraceMap(readFileSync(path.join(serverDir, 'app.mjs.map'), 'utf8'));
		expect(code.startsWith("import 'undeclared';")).toBe(true);
		expect(originalPositionFor(map, { line: 1, column: code.indexOf('marker') })).toMatchObject({
			source: '../../src/app.ts',
			line: 1,
			column: original.indexOf('marker'),
		});
	});

	it('copies nothing when the config opts out', async () => {
		const app = write(tempDir(), { ...pkg('declared', '1.0.0'), 'dist/server/app.mjs': "import 'declared';" });
		const appConfig = appConfigWith(app, [{ specifier: 'declared', emittedAs: 'declared' }]);
		appConfig.build = { standalone: false, output: 'auto', inlineStylesheets: 'auto' };

		expect(await writeStandaloneServer(appConfig, path.join(app, 'dist/server'))).toBeUndefined();
		expect(readdirSync(path.join(app, 'dist/server'))).toEqual(['app.mjs']);
	});
});

describe('assertStandalonePlatform', () => {
	it('names the native package and both platforms when the build targets another one', () => {
		expect(() =>
			assertStandalonePlatform(
				{
					packages: [
						{ name: 'plain', version: '1.0.0', path: 'plain' },
						{
							name: '@img/sharp-linux-x64',
							version: '0.34.0',
							path: '@img/sharp-linux-x64',
							native: { platform: 'linux', arch: 'x64', libc: 'glibc' },
						},
					],
					keys: {},
				},
				'dist',
				{ platform: 'darwin', arch: 'arm64' },
			),
		).toThrow(
			'dist was built on linux-x64-glibc and cannot run on darwin-arm64: @img/sharp-linux-x64@0.34.0 holds a native addon for linux-x64-glibc. Build on the platform that runs the server, such as in its container image.',
		);
		expect(() =>
			assertStandalonePlatform(
				{
					packages: [
						{ name: 'n', version: '1.0.0', path: 'n', native: { platform: 'darwin', arch: 'arm64' } },
					],
					keys: {},
				},
				'dist',
				{ platform: 'darwin', arch: 'arm64' },
			),
		).not.toThrow();
	});
});
