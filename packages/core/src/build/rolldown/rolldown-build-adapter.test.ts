import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { path } from '@ecopages/file-system/path';

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { appLogger } from '../../global/app-logger.ts';
import type { BuildOptions } from '../contracts/build-contracts.ts';
import { resolveRolldownOptions } from './rolldown-adapter-helpers.ts';
import { createBuildModuleRecords } from './rolldown-plugin-bridge.ts';
import { discoverComponentImports } from '../../plugins/component-import-discovery.ts';
import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import { RolldownBuildAdapter } from './rolldown-build-adapter.ts';
import type { ServerGraphPackageImport } from './server-graph-plugins.ts';
import { defaultResolveConditions } from './resolve-conditions.ts';
import { planStandalonePackages } from '../standalone/plan-standalone-packages.ts';
import { attributeComponentIdentity } from '../../plugins/eco-component-meta-plugin.ts';
import { Processor } from '../../plugins/processor.ts';
import { createStylesheetKinds } from '../../plugins/stylesheet-kinds.ts';
import type { EcoBuildPlugin } from '../contracts/build-types.ts';
import { assertBuildSucceeded } from '../build-log.ts';
import { assertBuildFailed } from '../../__fixtures__/build/build-result.ts';

/** Logs each outside-root report, as the deploy step logs what the server graph recorded. */
const reportToLogger = ({ warning }: { warning: string }) => appLogger.warn(warning);

let workDir: string;

beforeEach(() => {
	workDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'rolldown-adapter-test-')));
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
	rmSync(workDir, { recursive: true, force: true });
});

function writeFixture(filename: string, source: string): string {
	const fullPath = path.join(workDir, filename);
	writeFileSync(fullPath, source);
	return fullPath;
}

function relativeImportPath(outputPath: string, targetPath: string): string {
	return path
		.relative(path.dirname(path.fromNative(realpathSync(outputPath))), targetPath)
		.split('/')
		.join('/');
}

function writeAppPackageJson(fields: Record<string, unknown> = {}): void {
	writeFixture(
		'package.json',
		JSON.stringify(
			{
				name: 'test-app',
				private: true,
				...fields,
			},
			null,
			2,
		),
	);
}

describe('RolldownBuildAdapter', () => {
	test('bundles the exported server-only predicate for the browser without Node dependencies', async () => {
		const predicatePath = createRequire(import.meta.url).resolve('@ecopages/core/build/contracts');
		const entrypoint = writeFixture(
			'entry.ts',
			`export { isServerOnlyModuleSpecifier } from ${JSON.stringify(predicatePath)};`,
		);
		const result = await new RolldownBuildAdapter().build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'browser',
			format: 'esm',
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		expect(readFileSync(result.outputs[0]!.path, 'utf8')).toContain('isServerOnlyModuleSpecifier');
	});

	test('bundles the public client entry for the browser without Node dependencies', async () => {
		const clientPath = createRequire(import.meta.url).resolve('@ecopages/core/client');
		const entrypoint = writeFixture(
			'entry.ts',
			`export { ensurePageConfigLayouts } from ${JSON.stringify(clientPath)};`,
		);
		const result = await new RolldownBuildAdapter().build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'browser',
			format: 'esm',
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		expect(readFileSync(result.outputs[0]!.path, 'utf8')).toContain('ensurePageConfigLayouts');
	});

	test.each([
		"import { secret } from './db.server.ts'; export { secret };",
		"export { secret } from './db.server';",
		"export const load = () => import('./db.server.ts');",
		"import './db.server.ts'; export const ready = true;",
		"export { secret } from './db.server?raw';",
		"export { secret } from './db.server#module';",
	])('rejects server-only browser imports and names the importer: %s', async (source) => {
		writeFixture('db.server.ts', 'export const secret = "server-secret";');
		const entrypoint = writeFixture('lit-browser.ts', source);
		const result = await new RolldownBuildAdapter().build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'browser',
			format: 'esm',
			root: workDir,
			plugins: [
				{
					name: 'query-module-resolver',
					setup(build) {
						build.onResolve({ filter: /\.server[?#]/ }, () => ({
							path: path.join(workDir, 'db.server.ts'),
						}));
					},
				},
			],
		});

		assertBuildFailed(result);
		expect(result.logs.map((log) => log.message).join('\n')).toContain('server-only');
		expect(result.logs.map((log) => log.message).join('\n')).toContain(entrypoint);
	});

	describe('a module that several entries reach', () => {
		/** Rewrites the marker in the files it owns, the `component.ts` files, whichever entry reached them. */
		const markerPlugin: EcoBuildPlugin = {
			name: 'marker-rewrite',
			setup(build) {
				build.transform({ filter: /component\.ts$/ }, (code) => code.replaceAll('MARKER', 'TRANSFORMED'));
			},
		};

		/**
		 * Holds back the load of `slowFile`, so the entry that does not import through it reaches `component.ts`
		 * first, and records the importer that reached `component.ts` first.
		 */
		function createLoadOrderPlugin(slowFile: string, firstImporters: string[]): EcoBuildPlugin {
			return {
				name: 'load-order',
				setup(build) {
					build.onResolve({ filter: /component\.ts$/ }, (args) => {
						if (args.importer) firstImporters.push(path.basename(args.importer));
						return undefined;
					});
					build.onLoad({ filter: /\.ts$/ }, async (args) => {
						if (path.basename(args.path) === slowFile)
							await new Promise((resolve) => setTimeout(resolve, 50));
						return undefined;
					});
				},
			};
		}

		async function buildWithSlowFile(slowFile: string) {
			const firstImporters: string[] = [];
			const result = await new RolldownBuildAdapter().build({
				environment: 'browser' as const,
				entrypoints: {
					lit: path.join(workDir, 'lit-entry.ts'),
					react: path.join(workDir, 'react-entry.ts'),
				},
				outdir: path.join(workDir, 'dist'),
				target: 'browser',
				format: 'esm',
				root: workDir,
				splitting: true,
				plugins: [createLoadOrderPlugin(slowFile, firstImporters), markerPlugin],
			});
			assertBuildSucceeded(result, 'Build failed');
			const output = result.outputs
				.filter((output) => output.path.endsWith('.js'))
				.map((output) => readFileSync(output.path, 'utf8'))
				.join('\n');
			return { firstImporter: firstImporters[0], output };
		}

		test('compiles the module the same way in either load order', async () => {
			writeFixture('component.ts', "export const component = 'MARKER-component';");
			writeFixture('barrel.ts', "export { component } from './component.ts';");
			writeFixture('lit-entry.ts', "import { component } from './component.ts'; console.log(component);");
			writeFixture('react-entry.ts', "import { component } from './barrel.ts'; console.log(component);");

			const litFirst = await buildWithSlowFile('barrel.ts');
			const reactFirst = await buildWithSlowFile('lit-entry.ts');

			expect(litFirst.firstImporter).toBe('lit-entry.ts');
			expect(reactFirst.firstImporter).toBe('barrel.ts');
			for (const { output } of [litFirst, reactFirst]) {
				expect(output.match(/TRANSFORMED-component/g)).toHaveLength(1);
				expect(output).not.toContain('MARKER-component');
			}
		});
	});

	test('rejects a server-only module reached through a package.json import alias in a browser build', async () => {
		writeFixture('package.json', JSON.stringify({ name: 'app', imports: { '#db': './db.server.ts' } }));
		writeFixture('db.server.ts', 'export const secret = "server-secret";');
		const entrypoint = writeFixture('entry.ts', "export { secret } from '#db';");
		const result = await new RolldownBuildAdapter().build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'browser',
			format: 'esm',
			root: workDir,
		});

		assertBuildFailed(result);
		const message = result.logs.map((log) => log.message).join('\n');
		expect(message).toContain('server-only');
		expect(message).toContain(entrypoint);
	});

	test('allows server-only imports in server builds', async () => {
		writeFixture('db.server.ts', 'export const secret = "server-secret";');
		const entrypoint = writeFixture('entry.ts', "export { secret } from './db.server.ts';");
		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		expect(readFileSync(result.outputs[0]!.path, 'utf8')).toContain('server-secret');
	});

	test('bundles a module marked use client without a module-level directive warning', async () => {
		writeFixture('widget.ts', "'use client';\nexport const widget = 'widget';\n");
		const entrypoint = writeFixture(
			'index.ts',
			"import { widget } from './widget.ts';\nexport const answer = widget;\n",
		);
		const adapter = new RolldownBuildAdapter();

		const result = await adapter.build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'browser',
			format: 'esm',
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		assert.deepEqual(
			(result.warnings ?? []).filter((warning) => warning.message.includes('use client')),
			[],
			'no warning about the use client directive',
		);
	});

	test('builds a single entrypoint and reports outputs', async () => {
		const entrypoint = writeFixture('index.ts', 'export const answer = 42;\n');
		const adapter = new RolldownBuildAdapter();
		const outdir = path.join(workDir, 'dist');

		const result = await adapter.build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir,
			target: 'browser',
			format: 'esm',
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		assert.ok(result.outputs.length > 0, 'at least one output file');
		const firstOutput = result.outputs[0]!;
		assert.ok(firstOutput.path.startsWith(outdir), 'output path is under outdir');
		assert.ok(firstOutput.path.endsWith('.js'), `browser output has .js extension, got: ${firstOutput.path}`);
		assert.ok(
			readFileSync(firstOutput.path, 'utf-8').includes('answer'),
			'bundled output contains exported symbol',
		);
	});

	test('adds a file a plugin declares to the closure of each entry that holds the module, and no other', async () => {
		const first = path.fromNative(
			realpathSync(writeFixture('first.ts', "import './inlined.ts';\nexport const first = 1;\n")),
		);
		const second = path.fromNative(realpathSync(writeFixture('second.ts', 'export const second = 2;\n')));
		writeFixture('inlined.ts', 'export const greeting = INLINED;\n');
		const data = path.fromNative(realpathSync(writeFixture('greeting.txt', 'hello')));

		const result = await new RolldownBuildAdapter().build({
			environment: 'browser',
			entrypoints: [first, second],
			outdir: path.join(workDir, 'dist'),
			target: 'browser',
			format: 'esm',
			root: workDir,
			plugins: [
				{
					name: 'inline-greeting',
					setup(build) {
						build.transform({ filter: /inlined\.ts$/ }, (code) => {
							build.addWatchFile(data);
							return code.replace('INLINED', JSON.stringify(readFileSync(data, 'utf8')));
						});
					},
				},
			],
		});

		assertBuildSucceeded(result, 'Build failed');
		expect(result.dependencyGraph.entrypoints[first]).toContain(data);
		expect(result.dependencyGraph.entrypoints[second]).not.toContain(data);
	});

	test('rejects addWatchFile outside an onResolve, onLoad or transform callback', async () => {
		const entrypoint = writeFixture('entry.ts', 'export const value = 1;\n');

		const result = await new RolldownBuildAdapter().build({
			environment: 'browser',
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'browser',
			format: 'esm',
			root: workDir,
			plugins: [{ name: 'eager-watch', setup: (build) => build.addWatchFile(entrypoint) }],
		});

		assertBuildFailed(result);
		expect(result.logs[0]).toMatchObject({
			plugin: 'eager-watch',
			message: expect.stringContaining('outside an onResolve, onLoad or transform callback'),
		});
	});

	test('externalPackages keeps bare package imports external', async () => {
		writeAppPackageJson({ dependencies: { react: '^19.0.0' } });
		const entrypoint = writeFixture('entry.ts', "import { useState } from 'react';\nexport { useState };\n");
		const adapter = new RolldownBuildAdapter();
		const outdir = path.join(workDir, 'dist');

		const result = await adapter.build({
			environment: 'server' as const,
			entrypoints: [entrypoint],
			outdir,
			target: 'es2022',
			format: 'esm',
			externalPackages: true,
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		assert.ok(result.outputs.length > 0, 'at least one output file');
		const firstOutput = result.outputs[0]!;
		const code = readFileSync(firstOutput.path, 'utf-8');
		expect(code).toMatch(/from ['"]react['"]/);
	});

	test('externalPackages still bundles source-export package imports', async () => {
		const packageDir = path.join(workDir, 'node_modules', 'source-pkg');
		const packageEntrypoint = path.join(packageDir, 'shell.tsx');
		writeAppPackageJson({ dependencies: { 'source-pkg': '1.0.0' } });
		mkdirSync(packageDir, { recursive: true });
		writeFileSync(
			path.join(packageDir, 'package.json'),
			JSON.stringify({
				name: 'source-pkg',
				type: 'module',
				exports: './shell.tsx',
			}),
		);
		writeFileSync(packageEntrypoint, "export const shell = 'bundled-source-package';\n");
		const entrypoint = writeFixture('entry.ts', "import { shell } from 'source-pkg';\nexport { shell };\n");
		const adapter = new RolldownBuildAdapter();
		const outdir = path.join(workDir, 'dist');

		const result = await adapter.build({
			environment: 'server' as const,
			entrypoints: [entrypoint],
			outdir,
			target: 'es2022',
			format: 'esm',
			externalPackages: true,
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		assert.ok(result.outputs.length > 0, 'at least one output file');
		const firstOutput = result.outputs[0]!;
		const code = readFileSync(firstOutput.path, 'utf-8');
		expect(code).not.toMatch(/from ['"]source-pkg['"]/);
		expect(code).toContain('bundled-source-package');
	});

	test('externalPackages bundles a source package installed after an earlier build left its import external', async () => {
		writeAppPackageJson({ dependencies: { 'late-pkg': '1.0.0' } });
		const entrypoint = writeFixture('entry.ts', "import { late } from 'late-pkg';\nexport { late };\n");
		const adapter = new RolldownBuildAdapter();
		const build = () =>
			adapter.build({
				environment: 'server' as const,
				entrypoints: [entrypoint],
				outdir: path.join(workDir, 'dist'),
				target: 'es2022',
				format: 'esm',
				externalPackages: true,
				root: workDir,
			});
		const before = await build();
		assertBuildSucceeded(before, 'Build failed');
		expect(readFileSync(before.outputs[0]!.path, 'utf-8')).toMatch(/from ['"]late-pkg['"]/);

		const packageDir = path.join(workDir, 'node_modules', 'late-pkg');
		mkdirSync(packageDir, { recursive: true });
		writeFileSync(
			path.join(packageDir, 'package.json'),
			JSON.stringify({ name: 'late-pkg', type: 'module', exports: './late.ts' }),
		);
		writeFileSync(path.join(packageDir, 'late.ts'), "export const late = 'bundled-late-package';\n");
		const after = await build();

		assertBuildSucceeded(after, 'Build failed');
		const code = readFileSync(after.outputs[0]!.path, 'utf-8');
		expect(code).not.toMatch(/from ['"]late-pkg['"]/);
		expect(code).toContain('bundled-late-package');
	});

	test('externalPackages bundles a declared package whose import-only export resolves to source', async () => {
		const packageDir = path.join(workDir, 'node_modules', 'import-only-pkg');
		writeAppPackageJson({ dependencies: { 'import-only-pkg': '1.0.0' } });
		mkdirSync(packageDir, { recursive: true });
		writeFileSync(
			path.join(packageDir, 'package.json'),
			JSON.stringify({
				name: 'import-only-pkg',
				type: 'module',
				exports: { './view': { import: './view.tsx' } },
			}),
		);
		writeFileSync(path.join(packageDir, 'view.tsx'), "export const view = 'bundled-import-only-view';\n");
		const entrypoint = writeFixture('entry.ts', "import { view } from 'import-only-pkg/view';\nexport { view };\n");
		const outdir = path.join(workDir, 'dist');

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: [entrypoint],
			outdir,
			target: 'es2022',
			format: 'esm',
			externalPackages: true,
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		const code = readFileSync(result.outputs[0]!.path, 'utf-8');
		expect(code).not.toMatch(/from ['"]import-only-pkg\/view['"]/);
		expect(code).toContain('bundled-import-only-view');
	});

	test('a server graph build fails, naming the fixes, for an HTML view a declared package exports', async () => {
		const packageDir = path.join(workDir, 'node_modules', 'html-pkg');
		writeAppPackageJson({ dependencies: { 'html-pkg': '1.0.0' } });
		mkdirSync(packageDir, { recursive: true });
		writeFileSync(
			path.join(packageDir, 'package.json'),
			JSON.stringify({
				name: 'html-pkg',
				version: '1.0.0',
				type: 'module',
				exports: { './page': './page.html' },
			}),
		);
		writeFileSync(path.join(packageDir, 'page.html'), '<h1>page</h1>\n');
		const entrypoint = writeFixture('app.ts', "import page from 'html-pkg/page';\nexport default page;\n");

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: { app: entrypoint },
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			externalPackages: true,
			preserveModules: true,
			preserveModulesRoot: workDir,
			naming: '[name]-[hash].[ext]',
			root: workDir,
			writeToDisk: false,
			serverGraph: {
				entryPath: entrypoint,
				appRoot: workDir,
				cwd: '.',
				integrations: [{ name: 'html-pages', extensions: ['.html'], compilesPageModules: true }],
			},
		});

		assertBuildFailed(result);
		expect(result.logs.map((log) => log.message).join('\n')).toMatch(
			/app\.ts imports \S*node_modules\/html-pkg\/page\.html, a \.html view of a package.*Move the view into the app/su,
		);
	});

	/** Declares `name` at 1.0.0 and installs it with `exports['./entry']` and `files`, then builds an import of it. */
	async function buildDeclaredPackageImport(
		name: string,
		entryExport: unknown,
		files: Record<string, string>,
		options: { conditions?: string[]; entry?: [file: string, source: string] } = {},
	): Promise<string> {
		const packageDir = path.join(workDir, 'node_modules', name);
		writeAppPackageJson({ dependencies: { [name]: '1.0.0' } });
		mkdirSync(packageDir, { recursive: true });
		writeFileSync(
			path.join(packageDir, 'package.json'),
			JSON.stringify({ name, version: '1.0.0', type: 'module', exports: { './entry': entryExport } }),
		);
		for (const [file, source] of Object.entries(files)) writeFileSync(path.join(packageDir, file), source);
		const [entryFile, entrySource] = options.entry ?? [
			'entry.ts',
			`import * as entry from '${name}/entry';\nexport { entry };\n`,
		];
		const entrypoint = writeFixture(entryFile, entrySource);
		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'es2022',
			format: 'esm',
			externalPackages: true,
			root: workDir,
			conditions: options.conditions,
		});
		assertBuildSucceeded(result, 'Build failed');
		return readFileSync(result.outputs[0]!.path, 'utf-8');
	}

	test.each([
		['a WebAssembly module', './entry.wasm', { 'entry.wasm': 'not wasm' }],
		['an extensionless JavaScript file', './entry', { entry: 'export const entry = 1;\n' }],
	])(
		'externalPackages keeps a declared package import that resolves to %s external',
		async (_label, target, files) => {
			const code = await buildDeclaredPackageImport('native-pkg', target, files);

			expect(code).toMatch(/from ['"]native-pkg\/entry['"]/);
		},
	);

	test('externalPackages bundles the source the build request conditions select, not the runtime default', async () => {
		const code = await buildDeclaredPackageImport(
			'explicit-condition-pkg',
			{ source: './source.ts', default: './compiled.js' },
			{
				'compiled.js': 'export const entry = "compiled";\n',
				'source.ts': 'export const entry: string = "source";\n',
			},
			{ conditions: ['source'] },
		);

		expect(code).toContain('"source"');
		expect(code).not.toMatch(/explicit-condition-pkg\/entry/);
	});

	test('externalPackages bundles the source a require() selects where the import export is compiled', async () => {
		const code = await buildDeclaredPackageImport(
			'require-source-pkg',
			{ require: './source.ts', import: './compiled.js' },
			{
				'compiled.js': 'export const entry = "compiled";\n',
				'source.ts': 'export const entry: string = "source";\n',
			},
			{ entry: ['entry.cjs', "module.exports = require('require-source-pkg/entry');\n"] },
		);

		expect(code).toContain('"source"');
		expect(code).not.toMatch(/require-source-pkg\/entry/);
	});

	test('externalPackages keeps a require() external where it selects a compiled file and the import export is source', async () => {
		const code = await buildDeclaredPackageImport(
			'require-compiled-pkg',
			{ require: './compiled.cjs', import: './source.ts' },
			{
				'compiled.cjs': 'exports.entry = "compiled";\n',
				'source.ts': 'export const entry: string = "source";\n',
			},
			{ entry: ['entry.cjs', "module.exports = require('require-compiled-pkg/entry');\n"] },
		);

		expect(code).toMatch(/require-compiled-pkg\/entry/);
		expect(code).not.toContain('"source"');
		expect(code).not.toContain('"compiled"');
	});

	test('externalPackages selects the export Node selects, with its default conditions', async () => {
		const code = await buildDeclaredPackageImport(
			'sync-pkg',
			{ 'module-sync': './compiled.js', default: './source.ts' },
			{ 'compiled.js': 'export const entry = 1;\n', 'source.ts': 'export const entry: number = 2;\n' },
		);

		expect(code).toMatch(/from ['"]sync-pkg\/entry['"]/);
	});

	test('externalPackages selects the export a user condition of the build process selects', async () => {
		vi.stubEnv('NODE_OPTIONS', '--conditions=edge-light');
		const code = await buildDeclaredPackageImport(
			'condition-pkg',
			{ 'edge-light': './compiled.js', default: './source.ts' },
			{ 'compiled.js': 'export const entry = 1;\n', 'source.ts': 'export const entry: number = 2;\n' },
		);
		vi.unstubAllEnvs();

		expect(code).toMatch(/from ['"]condition-pkg\/entry['"]/);
	});

	test('externalPackages bundles the source a user condition of the build process selects, not the default', async () => {
		vi.stubEnv('NODE_OPTIONS', '--conditions=edge-light');
		const code = await buildDeclaredPackageImport(
			'condition-source-pkg',
			{ 'edge-light': './source.ts', default: './compiled.js' },
			{
				'compiled.js': 'export const entry = "compiled";\n',
				'source.ts': 'export const entry: string = "source";\n',
			},
		);
		vi.unstubAllEnvs();

		expect(code).toContain('"source"');
		expect(code).not.toContain('"compiled"');
	});

	test('externalPackages reads --conditions=a,b as the one condition Node and Bun read it as', async () => {
		vi.stubEnv('NODE_OPTIONS', '--conditions=edge-light,worker');
		const code = await buildDeclaredPackageImport(
			'comma-condition-pkg',
			{ worker: './compiled.js', default: './source.ts' },
			{
				'compiled.js': 'export const entry = "compiled";\n',
				'source.ts': 'export const entry: string = "source";\n',
			},
		);
		vi.unstubAllEnvs();

		expect(code).toContain('"source"');
	});

	test.each([['--no-addons', 'node-addons']])(
		'externalPackages honours %s, which drops the %s condition',
		async (flag, condition) => {
			vi.stubEnv('NODE_OPTIONS', flag);
			const code = await buildDeclaredPackageImport(
				`no-${condition}-pkg`,
				{ [condition]: './compiled.js', default: './source.ts' },
				{
					'compiled.js': 'export const entry = "compiled";\n',
					'source.ts': 'export const entry: string = "source";\n',
				},
			);
			vi.unstubAllEnvs();

			expect(code).toContain('"source"');
		},
	);

	test('a server graph makes a View Reference of the eco.page a user condition selects from a package', async () => {
		vi.stubEnv('NODE_OPTIONS', '--conditions=edge-light');
		writeAppPackageJson({ dependencies: { 'condition-views': '1.0.0' } });
		const packageDir = path.join(workDir, 'node_modules/condition-views');
		mkdirSync(packageDir, { recursive: true });
		writeFileSync(
			path.join(packageDir, 'package.json'),
			JSON.stringify({
				name: 'condition-views',
				version: '1.0.0',
				type: 'module',
				exports: { './post': { 'edge-light': './post.tsx', default: './post.js' } },
			}),
		);
		writeFileSync(path.join(packageDir, 'post.tsx'), 'export default eco.page({ render: () => "post" });\n');
		writeFileSync(path.join(packageDir, 'post.js'), 'export default { compiled: true };\n');
		const entrypoint = writeFixture('app.ts', "import post from 'condition-views/post';\nexport default post;\n");

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: { app: entrypoint },
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			externalPackages: true,
			preserveModules: true,
			preserveModulesRoot: workDir,
			naming: '[name]-[hash].[ext]',
			root: workDir,
			writeToDisk: false,
			serverGraph: {
				entryPath: entrypoint,
				appRoot: workDir,
				cwd: '.',
				integrations: [{ name: 'jsx', extensions: ['.tsx'], compilesPageModules: false }],
			},
		});
		vi.unstubAllEnvs();

		assertBuildSucceeded(result, 'Build failed');
		const code = result.outputs.map((output) => String(output.content)).join('\n');
		expect(code).toContain('createViewReference("package:condition-views@1.0.0/post.tsx"');
		expect(code).not.toContain('compiled: true');
	});

	test('a server graph with a .js Integration keeps the app React external, so a hooks Page renders on the runtime React', async () => {
		writeAppPackageJson({ type: 'module', dependencies: { react: '19.0.0', 'react-dom': '19.0.0' } });
		const reactIntegration = path.fromFileUrl(new URL('../../../../integrations/react/', import.meta.url));
		mkdirSync(path.join(workDir, 'node_modules'), { recursive: true });
		for (const name of ['react', 'react-dom']) {
			symlinkSync(
				realpathSync(path.join(reactIntegration, 'node_modules', name)),
				path.join(workDir, 'node_modules', name),
				'dir',
			);
		}
		const entrypoint = writeFixture(
			'app.ts',
			[
				"import { createElement, useState } from 'react';",
				'export function Page() {',
				'\tconst [count] = useState(1);',
				"\treturn createElement('p', null, count);",
				'}',
			].join('\n'),
		);

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: { app: entrypoint },
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			externalPackages: true,
			root: workDir,
			serverGraph: {
				entryPath: entrypoint,
				appRoot: workDir,
				cwd: '.',
				integrations: [{ name: 'js-views', extensions: ['.js'], compilesPageModules: false }],
			},
		});

		assertBuildSucceeded(result, 'Build failed');
		const output = result.outputs.find((entry) => entry.path.endsWith('.js') || entry.path.endsWith('.mjs'))!;
		const run = spawnSync(
			process.execPath,
			[
				'--input-type=module',
				'-e',
				[
					"import { createElement } from 'react';",
					"import { renderToString } from 'react-dom/server';",
					`const { Page } = await import(${JSON.stringify(path.toFileUrl(output.path).href)});`,
					'console.log(renderToString(createElement(Page)));',
				].join('\n'),
			],
			{ cwd: workDir, encoding: 'utf8' },
		);
		expect(run.stderr).toBe('');
		expect(run.stdout.trim()).toBe('<p>1</p>');
	});

	test('a server graph with a .js Integration still makes a View Reference of an eco.page a package .js file declares', async () => {
		writeAppPackageJson({ type: 'module', dependencies: { 'js-views': '1.0.0' } });
		const packageDir = path.join(workDir, 'node_modules/js-views');
		mkdirSync(packageDir, { recursive: true });
		writeFileSync(
			path.join(packageDir, 'package.json'),
			JSON.stringify({ name: 'js-views', version: '1.0.0', type: 'module', exports: { './post': './post.js' } }),
		);
		writeFileSync(path.join(packageDir, 'post.js'), 'export default eco.page({ render: () => "post" });\n');
		const entrypoint = writeFixture('app.ts', "import post from 'js-views/post';\nexport default post;\n");

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: { app: entrypoint },
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			externalPackages: true,
			preserveModules: true,
			preserveModulesRoot: workDir,
			naming: '[name]-[hash].[ext]',
			root: workDir,
			writeToDisk: false,
			serverGraph: {
				entryPath: entrypoint,
				appRoot: workDir,
				cwd: '.',
				integrations: [{ name: 'js-views', extensions: ['.js'], compilesPageModules: false }],
			},
		});

		assertBuildSucceeded(result, 'Build failed');
		const code = result.outputs.map((output) => String(output.content)).join('\n');
		expect(code).toContain('createViewReference("package:js-views@1.0.0/post.js"');
	});

	test('a server graph resolves each import of the entry graph once', async () => {
		writeAppPackageJson({ type: 'module', dependencies: { 'compiled-dep': '1.0.0' } });
		const packageDir = path.join(workDir, 'node_modules/compiled-dep');
		mkdirSync(packageDir, { recursive: true });
		writeFileSync(
			path.join(packageDir, 'package.json'),
			JSON.stringify({ name: 'compiled-dep', version: '1.0.0', type: 'module', exports: './index.js' }),
		);
		writeFileSync(path.join(packageDir, 'index.js'), 'export const dep = "compiled";\n');
		writeFixture('util.ts', 'export const util = "local";\n');
		const entrypoint = writeFixture(
			'app.ts',
			"import { dep } from 'compiled-dep';\nimport { util } from './util.ts';\nexport default [dep, util];\n",
		);
		const resolves = new Map<string, number>();

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: { app: entrypoint },
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			externalPackages: true,
			preserveModules: true,
			preserveModulesRoot: workDir,
			naming: '[name]-[hash].[ext]',
			root: workDir,
			writeToDisk: false,
			plugins: [
				{
					name: 'count-resolves',
					setup(build) {
						build.onResolve({ filter: /^(?:compiled-dep|\.\/util\.ts)$/u }, (args) => {
							resolves.set(args.path, (resolves.get(args.path) ?? 0) + 1);
							return undefined;
						});
					},
				},
			],
			serverGraph: {
				entryPath: entrypoint,
				appRoot: workDir,
				cwd: '.',
				integrations: [{ name: 'jsx', extensions: ['.tsx'], compilesPageModules: false }],
			},
		});

		assertBuildSucceeded(result, 'Build failed');
		expect(Object.fromEntries(resolves)).toEqual({ 'compiled-dep': 1, './util.ts': 1 });
	});

	test('externalPackages compiles a CSS Module a declared package exports, so the server output holds its class map', async () => {
		writeAppPackageJson({ type: 'module', dependencies: { 'ui-kit': '1.0.0' } });
		const packageDir = path.join(workDir, 'node_modules/ui-kit');
		mkdirSync(packageDir, { recursive: true });
		writeFileSync(
			path.join(packageDir, 'package.json'),
			JSON.stringify({
				name: 'ui-kit',
				version: '1.0.0',
				type: 'module',
				exports: { './button.module.css': './button.module.css' },
			}),
		);
		writeFileSync(path.join(packageDir, 'button.module.css'), '.kit { color: red; }\n');
		const entrypoint = writeFixture(
			'kit-entry.ts',
			"import styles from 'ui-kit/button.module.css';\nexport const kit = styles.kit;\n",
		);

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			externalPackages: true,
			root: workDir,
			deliveredStylesheets: [path.join(packageDir, 'button.module.css')],
			stylesheets: {
				extensions: ['.css'],
				compileModule: async () => ({ code: 'export default { kit: "ui-kit_kit" };' }),
			},
		});

		assertBuildSucceeded(result, 'Build failed');
		const output = result.outputs.find((entry) => entry.path.endsWith('.js') || entry.path.endsWith('.mjs'))!;
		const run = spawnSync(
			process.execPath,
			[
				'--input-type=module',
				'-e',
				`const { kit } = await import(${JSON.stringify(path.toFileUrl(output.path).href)}); console.log(kit);`,
			],
			{ encoding: 'utf8' },
		);
		expect(run.stderr).toBe('');
		expect(run.stdout.trim()).toBe('ui-kit_kit');
	});

	test('externalPackages keeps the stylesheet hook result for a side-effect import of a declared package stylesheet', async () => {
		writeAppPackageJson({ type: 'module', dependencies: { 'ui-kit': '1.0.0' } });
		const packageDir = path.join(workDir, 'node_modules/ui-kit');
		mkdirSync(packageDir, { recursive: true });
		writeFileSync(
			path.join(packageDir, 'package.json'),
			JSON.stringify({
				name: 'ui-kit',
				version: '1.0.0',
				type: 'module',
				exports: { './reset.css': './reset.css' },
			}),
		);
		writeFileSync(path.join(packageDir, 'reset.css'), 'body { margin: 0; }\n');
		const entrypoint = writeFixture(
			'reset-entry.ts',
			"import 'ui-kit/reset.css';\nexport const ready = 'styled';\n",
		);

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			externalPackages: true,
			root: workDir,
			stylesheets: { extensions: ['.css'], compileModule: async () => ({ code: 'export default "";' }) },
		});

		assertBuildSucceeded(result, 'Build failed');
		const output = result.outputs.find((entry) => entry.path.endsWith('.js') || entry.path.endsWith('.mjs'))!;
		const run = spawnSync(
			process.execPath,
			[
				'--input-type=module',
				'-e',
				`const { ready } = await import(${JSON.stringify(path.toFileUrl(output.path).href)}); console.log(ready);`,
			],
			{ encoding: 'utf8' },
		);
		expect(run.stderr).toBe('');
		expect(run.stdout.trim()).toBe('styled');
	});

	test('externalPackages names the Processor to add for an installed package that imports an image no Processor loads', async () => {
		writeAppPackageJson({ type: 'module', dependencies: { 'ui-kit': '1.0.0' } });
		const packageDir = path.join(workDir, 'node_modules/ui-kit');
		mkdirSync(packageDir, { recursive: true });
		writeFileSync(
			path.join(packageDir, 'package.json'),
			JSON.stringify({ name: 'ui-kit', version: '1.0.0', type: 'module', exports: './index.js' }),
		);
		writeFileSync(path.join(packageDir, 'index.js'), "import logo from './logo.png';\nexport { logo };\n");
		writeFileSync(path.join(packageDir, 'logo.png'), 'png');
		const entrypoint = writeFixture('logo-entry.ts', "export { logo } from 'ui-kit';\n");

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			externalPackages: true,
			root: workDir,
		});

		if (result.success) throw new Error('the build passed');
		expect(result.logs.map(({ message }) => message).join('\n')).toMatch(/logo\.png[^]*imageProcessorPlugin\(\)/);
	});

	test('externalPackages resolves a declared package import with its import attributes', async () => {
		writeAppPackageJson({ type: 'module', dependencies: { 'ui-kit': '1.0.0' } });
		const packageDir = path.join(workDir, 'node_modules/ui-kit');
		mkdirSync(packageDir, { recursive: true });
		writeFileSync(
			path.join(packageDir, 'package.json'),
			JSON.stringify({ name: 'ui-kit', version: '1.0.0', type: 'module', exports: { './notes': './notes.js' } }),
		);
		writeFileSync(path.join(packageDir, 'notes.js'), 'export default "compiled";\n');
		const textModule = writeFixture('notes-text.ts', 'export default "from-attribute";\n');
		const entrypoint = writeFixture(
			'notes-entry.ts',
			"import notes from 'ui-kit/notes' with { type: 'text' };\nexport { notes };\n",
		);

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			externalPackages: true,
			importAttributes: true,
			root: workDir,
			plugins: [
				{
					name: 'text-attribute',
					setup(build) {
						build.onResolve({ filter: /^ui-kit\/notes$/u }, (args) =>
							args.attributes?.type === 'text' ? { path: textModule } : undefined,
						);
					},
				},
			],
		});

		assertBuildSucceeded(result, 'Build failed');
		const code = result.outputs
			.map((output) => String(output.content ?? readFileSync(output.path, 'utf8')))
			.join('\n');
		expect(code).toContain('from-attribute');
		expect(code).not.toMatch(/ui-kit\/notes/u);
	});

	test('externalPackages keeps compiled packages that a bundled workspace package imports external as relative paths', async () => {
		writeAppPackageJson({ type: 'module', dependencies: { 'source-lib': 'workspace:*' } });
		const writePackage = (dir: string, files: Record<string, string>): void => {
			mkdirSync(dir, { recursive: true });
			for (const [name, source] of Object.entries(files)) writeFileSync(path.join(dir, name), source);
		};
		writePackage(path.join(workDir, 'packages/source-lib'), {
			'package.json': JSON.stringify({ name: 'source-lib', type: 'module', exports: './index.ts' }),
			'index.ts':
				"import { loadBinding } from 'native-like';\nimport { shared } from 'shared-lib';\nexport const binding: { native: boolean } = loadBinding();\nexport { shared };\n",
		});
		writePackage(path.join(workDir, 'packages/shared-lib'), {
			'package.json': JSON.stringify({ name: 'shared-lib', type: 'module', exports: './index.js' }),
			'index.js': "export const shared = 'bundled-workspace-package';\n",
		});
		writePackage(path.join(workDir, 'node_modules/native-like'), {
			'package.json': JSON.stringify({ name: 'native-like', type: 'module', exports: './index.js' }),
			'index.js':
				"import { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);\nexport const loadBinding = () => require(`./binding-${process.platform}.cjs`);\n",
			[`binding-${process.platform}.cjs`]: 'module.exports = { native: true };\n',
		});
		symlinkSync(path.join(workDir, 'packages/source-lib'), path.join(workDir, 'node_modules/source-lib'), 'dir');
		symlinkSync(path.join(workDir, 'packages/shared-lib'), path.join(workDir, 'node_modules/shared-lib'), 'dir');
		const entrypoint = writeFixture(
			'entry.ts',
			"import { binding, shared } from 'source-lib';\nexport { binding, shared };\n",
		);

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			externalPackages: true,
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		const outputPath = result.outputs[0]!.path;
		const code = readFileSync(outputPath, 'utf-8');
		const nativeEntry = path.join(path.fromNative(realpathSync(workDir)), 'node_modules/native-like/index.js');
		expect(code).toContain(`from "${relativeImportPath(outputPath, nativeEntry)}"`);
		expect(code).toContain('bundled-workspace-package');
		const loaded = execFileSync(
			process.execPath,
			[
				'--input-type=module',
				'-e',
				`const m = await import(${JSON.stringify(path.toFileUrl(outputPath).href)}); console.log(JSON.stringify(m.binding));`,
			],
			{ encoding: 'utf8' },
		);
		expect(JSON.parse(loaded)).toEqual({ native: true });
	});

	test('a server build names a module of a linked package outside the root by its package, in files, maps and code', async () => {
		const workspace = path.fromNative(realpathSync(workDir));
		const appRoot = path.join(workspace, 'apps', 'site');
		const packageDir = path.join(workspace, 'packages', 'ui');
		mkdirSync(path.join(appRoot, 'src'), { recursive: true });
		mkdirSync(path.join(packageDir, 'src'), { recursive: true });
		writeFileSync(path.join(packageDir, 'package.json'), JSON.stringify({ name: '@acme/ui', version: '1.0.0' }));
		writeFileSync(path.join(packageDir, 'src', 'card.ts'), "export const card = 'card';\n");
		writeFileSync(path.join(appRoot, 'src', 'local.ts'), "export const local = 'local';\n");
		const entrypoint = path.join(appRoot, 'src', 'index.ts');
		writeFileSync(
			entrypoint,
			"import { card } from '../../../packages/ui/src/card.ts';\nimport { local } from './local.ts';\nexport const both = `${card}${local}`;\n",
		);
		const outdir = path.join(appRoot, 'dist');

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: { 'src-index': entrypoint },
			outdir,
			target: 'node',
			format: 'esm',
			preserveModules: true,
			preserveModulesRoot: appRoot,
			naming: '[name]-[hash].[ext]',
			sourcemap: 'linked',
			root: appRoot,
		});

		assertBuildSucceeded(result, 'Build failed');
		const files = readdirSync(outdir);
		const cardFile = files.find((file) => file.endsWith('.mjs') && file.includes('card'));
		expect(cardFile).toMatch(/^package@acme-ui@1\.0\.0-src-card-/u);
		for (const file of files) {
			const content = readFileSync(path.join(outdir, file), 'utf8');
			expect(content, file).not.toContain(workspace);
			expect(content, file).not.toMatch(/^\/\/ /mu);
		}
		const sources = files
			.filter((file) => file.endsWith('.map'))
			.flatMap(
				(file) => (JSON.parse(readFileSync(path.join(outdir, file), 'utf8')) as { sources: string[] }).sources,
			);
		expect(sources).toContain('package:@acme/ui@1.0.0/src/card.ts');
		expect(sources).toContain('../src/local.ts');
	});

	test('a stack through a server build names a root module by its file and a linked package module by its package', async () => {
		const workspace = path.fromNative(realpathSync(workDir));
		const appRoot = path.join(workspace, 'apps', 'site');
		const packageDir = path.join(workspace, 'packages', 'ui');
		mkdirSync(path.join(appRoot, 'src'), { recursive: true });
		mkdirSync(path.join(packageDir, 'src'), { recursive: true });
		writeFileSync(path.join(packageDir, 'package.json'), JSON.stringify({ name: '@acme/ui', version: '1.0.0' }));
		writeFileSync(
			path.join(packageDir, 'src', 'card.ts'),
			"export function card(): string {\n\tthrow new Error('card failed');\n}\n",
		);
		const local = path.join(appRoot, 'src', 'local.ts');
		writeFileSync(
			local,
			"import { card } from '../../../packages/ui/src/card.ts';\nexport function render(): string {\n\treturn card();\n}\n",
		);
		const entrypoint = path.join(appRoot, 'src', 'index.ts');
		writeFileSync(entrypoint, "export { render } from './local.ts';\n");
		const outdir = path.join(appRoot, 'dist');

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: { 'src-index': entrypoint },
			outdir,
			target: 'node',
			format: 'esm',
			preserveModules: true,
			preserveModulesRoot: appRoot,
			naming: '[name]-[hash].[ext]',
			sourcemap: 'linked',
			root: appRoot,
		});

		assertBuildSucceeded(result, 'Build failed');
		const stack = execFileSync(
			process.execPath,
			[
				'--enable-source-maps',
				'--input-type=module',
				'-e',
				`const m = await import(${JSON.stringify(path.toFileUrl(result.entryOutputs[entrypoint]!).href)}); try { m.render(); } catch (error) { console.log(error.stack); }`,
			],
			{ encoding: 'utf8' },
		);
		const frames = stack.replaceAll('\\', '/');
		expect(frames).toContain('package:@acme/ui@1.0.0/src/card.ts:2');
		expect(frames).toContain(`${local}:3`);
	});

	test('preserveModules writes every module flat in outdir, so nested modules resolve externals and serverFiles', async () => {
		mkdirSync(path.join(workDir, 'src/pages'), { recursive: true });
		mkdirSync(path.join(workDir, 'src/layouts'), { recursive: true });
		writeFixture(
			'src/layouts/base.ts',
			"import { parseSync } from 'oxc-parser';\nexport const dir = import.meta.dirname;\nexport const parse = typeof parseSync;\n",
		);
		const entrypoint = writeFixture('src/pages/index.ts', "export { dir, parse } from '../layouts/base.ts';\n");
		const outdir = path.join(workDir, 'dist');

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: { 'src-pages-index': entrypoint },
			outdir,
			target: 'node',
			format: 'esm',
			externalPackages: true,
			preserveModules: true,
			preserveModulesRoot: workDir,
			naming: '[name]-[hash].[ext]',
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		const outputs = Object.keys(result.outputGraph).map((outputPath) => path.relative(outdir, outputPath));
		expect(outputs.length).toBeGreaterThan(1);
		expect(outputs.filter((output) => output.includes('/'))).toEqual([]);
		const layoutSource = path.fromNative(realpathSync(path.join(workDir, 'src/layouts/base.ts')));
		const layoutChunk = Object.values(result.outputGraph).find((chunk) =>
			chunk.modules.some((moduleId) => path.fromNative(realpathSync(moduleId)) === layoutSource),
		);
		expect(path.basename(layoutChunk!.fileName)).toMatch(/layouts-base-/);
		const entryOutput = result.entryOutputs[entrypoint];
		const loaded = execFileSync(
			process.execPath,
			[
				'--input-type=module',
				'-e',
				`const m = await import(${JSON.stringify(path.toFileUrl(entryOutput!).href)}); console.log(JSON.stringify({ dir: m.dir, parse: m.parse }));`,
			],
			{ encoding: 'utf8' },
		);
		expect(JSON.parse(loaded)).toEqual({ dir: realpathSync(outdir), parse: 'function' });
	});

	test('an emitted server module can call require, as a source module can through the global require', async () => {
		const entrypoint = writeFixture('req.ts', "export const sep = require('node:path').sep;\n");
		const outdir = path.join(workDir, 'dist');

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: { req: entrypoint },
			outdir,
			target: 'node',
			format: 'esm',
			externalPackages: true,
			preserveModules: true,
			preserveModulesRoot: workDir,
			naming: '[name]-[hash].[ext]',
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		const loaded = execFileSync(
			process.execPath,
			[
				'--input-type=module',
				'-e',
				`const m = await import(${JSON.stringify(path.toFileUrl(result.entryOutputs[entrypoint]!).href)}); console.log(m.sep);`,
			],
			{ encoding: 'utf8' },
		);
		expect(loaded.trim()).toBe(process.platform === 'win32' ? '\\' : '/');
	});

	function writeCompiledPackage(name: string, packageJson: Record<string, unknown>): void {
		const packageDir = path.join(workDir, 'node_modules', name);
		mkdirSync(packageDir, { recursive: true });
		writeFileSync(
			path.join(packageDir, 'package.json'),
			JSON.stringify({ name, version: '1.0.0', type: 'module', main: './index.js', ...packageJson }),
		);
		writeFileSync(path.join(packageDir, 'index.js'), `export const name = ${JSON.stringify(name)};\n`);
	}

	function writeLinkedPackage(
		name: string,
		files: Record<string, string>,
		exportsField: Record<string, string>,
	): void {
		const packageDir = path.join(workDir, 'packages', name.replace('/', '-'));
		mkdirSync(packageDir, { recursive: true });
		writeFileSync(
			path.join(packageDir, 'package.json'),
			JSON.stringify({ name, type: 'module', exports: exportsField }),
		);
		for (const [file, source] of Object.entries(files)) writeFileSync(path.join(packageDir, file), source);
		mkdirSync(path.join(workDir, 'node_modules/@ecopages'), { recursive: true });
		symlinkSync(packageDir, path.join(workDir, 'node_modules', name), 'dir');
	}

	test('a server graph build keeps core and the Ecopages packages external, linked or not, and binds createApp to the graph', async () => {
		writeAppPackageJson({
			dependencies: {
				'@ecopages/core': '*',
				'@ecopages/fixtures': '*',
				'@ecopages/esm-only': '*',
				'core-plugin': '1.0.0',
			},
		});
		writeLinkedPackage('@ecopages/esm-only', { 'path.ts': 'export const sep: string = "/";\n' }, {
			'./path': { import: './path.ts' },
		} as unknown as Record<string, string>);
		writeLinkedPackage(
			'@ecopages/core',
			{
				'index.ts': 'export const core: string = "core";\n',
				'create-app.ts': 'export const createAppFromServerGraph = (graph: unknown) => graph;\n',
			},
			{ '.': './index.ts', './create-app': './create-app.ts' },
		);
		writeLinkedPackage(
			'@ecopages/fixtures',
			{ 'shell.tsx': 'export const shell = <div />;\n' },
			{ './shell': './shell.tsx' },
		);
		writeCompiledPackage('core-plugin', { peerDependencies: { '@ecopages/core': '*' } });
		const entrypoint = writeFixture(
			'app.ts',
			[
				"import { core } from '@ecopages/core';",
				"import { createApp } from '@ecopages/core/create-app';",
				"import { shell } from '@ecopages/fixtures/shell';",
				"import { name as plugin } from 'core-plugin';",
				"import { sep } from '@ecopages/esm-only/path';",
				'export default [core, createApp, shell, plugin, sep];',
				'',
			].join('\n'),
		);

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: { app: entrypoint },
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			externalPackages: true,
			preserveModules: true,
			preserveModulesRoot: workDir,
			naming: '[name]-[hash].[ext]',
			root: workDir,
			writeToDisk: false,
			serverGraph: { entryPath: entrypoint, appRoot: workDir, cwd: '.', integrations: [] },
		});

		assertBuildSucceeded(result, 'Build failed');
		const app = result.outputs.find((output) => path.basename(output.path) === 'app.mjs');
		const binding = result.outputs.find((output) => String(output.content).includes('createAppFromServerGraph'));
		expect(app?.content).toContain('from "@ecopages/core"');
		expect(app?.content).toContain('from "core-plugin"');
		expect(app?.content).toContain('from "@ecopages/esm-only/path"');
		expect(app?.content).not.toContain('from "@ecopages/core/create-app"');
		expect(app?.content).not.toContain('@ecopages/fixtures');
		expect(binding?.content).toContain('from "@ecopages/core/serve"');
		expect(binding?.content).not.toContain('from "@ecopages/core/create-app"');
		const emitted = result.outputs.map((output) => path.basename(output.path));
		expect(emitted.some((file) => file.includes('ecopages-fixtures-shell'))).toBe(true);
		expect(emitted.some((file) => file.includes('ecopages-core'))).toBe(false);
	});

	test('a server graph build reports a package an app module names in a literal import.meta.resolve', async () => {
		writeAppPackageJson({ dependencies: { 'browser-script': '1.0.0' } });
		writeCompiledPackage('browser-script', {});
		const entrypoint = writeFixture(
			'app.ts',
			"export const script: string = import.meta.resolve('browser-script/index.js');\n",
		);
		const imports: ServerGraphPackageImport[] = [];

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: { app: entrypoint },
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			externalPackages: true,
			root: workDir,
			writeToDisk: false,
			serverGraph: {
				entryPath: entrypoint,
				appRoot: workDir,
				cwd: '.',
				integrations: [],
				onPackageImport: (packageImport) => imports.push(packageImport),
			},
		});

		assertBuildSucceeded(result, 'Build failed');
		expect(imports).toContainEqual({
			specifier: 'browser-script/index.js',
			importer: path.fromNative(realpathSync(entrypoint)),
			emittedAs: 'browser-script/index.js',
		});
	});

	/**
	 * @remarks
	 * The app root is a temp folder with no `node_modules`, as under an isolated install: the module cannot resolve
	 * `@standard-schema/utils`, so the build resolves it from core, and a standalone build must resolve it there too.
	 */
	test('a server graph build reports an undeclared core dependency from where it resolved', async () => {
		const entrypoint = writeFixture(
			'app.ts',
			"import { SchemaError } from '@standard-schema/utils';\nexport { SchemaError };\n",
		);
		const imports: ServerGraphPackageImport[] = [];

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: { app: entrypoint },
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			externalPackages: true,
			root: workDir,
			writeToDisk: false,
			serverGraph: {
				entryPath: entrypoint,
				appRoot: workDir,
				cwd: '.',
				integrations: [],
				onPackageImport: (packageImport) => imports.push(packageImport),
			},
		});

		assertBuildSucceeded(result, 'Build failed');
		const plan = await planStandalonePackages({
			roots: imports.map(({ specifier, importer }) => ({
				specifier,
				importer: importer ?? path.join(workDir, 'package.json'),
			})),
			include: [],
			rootDir: workDir,
			conditionSets: [defaultResolveConditions('node', [])],
		});
		expect(plan.roots.get('@standard-schema/utils')?.name).toBe('@standard-schema/utils');
	});

	test('a server graph build emits the View Reference of a linked package view outside the root under the output folder', async () => {
		const workspace = path.fromNative(
			realpathSync(mkdtempSync(path.join(tmpdir(), 'rolldown-adapter-workspace-'))),
		);
		try {
			writeFileSync(path.join(workspace, 'package.json'), JSON.stringify({ name: '@acme/ui', version: '1.0.0' }));
			writeFileSync(
				path.join(workspace, 'card.kita.tsx'),
				'export default eco.page({ render: () => "card" });\n',
			);
			mkdirSync(path.join(workDir, 'node_modules/@acme'), { recursive: true });
			symlinkSync(workspace, path.join(workDir, 'node_modules/@acme/ui'), 'dir');
			writeAppPackageJson({ dependencies: { '@acme/ui': '*' } });
			const entrypoint = writeFixture(
				'app.ts',
				"import Card from '@acme/ui/card.kita.tsx';\nexport default Card;\n",
			);
			const outdir = path.join(workDir, 'dist');

			const result = await new RolldownBuildAdapter().build({
				environment: 'server' as const,
				entrypoints: { app: entrypoint },
				outdir,
				target: 'node',
				format: 'esm',
				externalPackages: true,
				preserveModules: true,
				preserveModulesRoot: workDir,
				naming: '[name]-[hash].[ext]',
				root: workDir,
				writeToDisk: false,
				serverGraph: {
					entryPath: entrypoint,
					appRoot: workDir,
					cwd: '.',
					integrations: [{ name: 'kitajs', extensions: ['.kita.tsx'], compilesPageModules: false }],
				},
			});

			assertBuildSucceeded(result, 'Build failed');
			const reference = result.outputs.find((output) =>
				String(output.content).includes(
					'createViewReference("package:@acme/ui@1.0.0/card.kita.tsx", "kitajs")',
				),
			);
			expect(reference).toBeDefined();
			expect(path.relative(outdir, path.fromNative(reference!.path))).toMatch(
				/^_virtual-_ecopages_view-ref_package_@acme-ui@1\.0\.0-card\.kita-[\w-]+\.mjs$/u,
			);
		} finally {
			rmSync(workspace, { recursive: true, force: true });
		}
	});

	test('a server graph build fails on a source-path import of a linked Ecopages package, naming the import', async () => {
		writeAppPackageJson({ dependencies: { '@ecopages/core': '*' } });
		writeLinkedPackage(
			'@ecopages/core',
			{ 'index.ts': 'export const core: string = "core";\n' },
			{ '.': './index.ts' },
		);
		const entrypoint = writeFixture('app.ts', "import { core } from '@ecopages/core';\nexport default core;\n");
		const route = writeFixture(
			'route.ts',
			"import { core } from './packages/@ecopages-core/index.ts';\nexport default core;\n",
		);

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: { app: entrypoint, route },
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			externalPackages: true,
			preserveModules: true,
			preserveModulesRoot: workDir,
			naming: '[name]-[hash].[ext]',
			root: workDir,
			writeToDisk: false,
			serverGraph: { entryPath: entrypoint, appRoot: workDir, cwd: '.', integrations: [] },
		});

		assertBuildFailed(result);
		expect(result.logs.map((log) => log.message).join('\n')).toMatch(
			/route\.ts imports .*index\.ts, a module of @ecopages\/core, by its path/u,
		);
	});

	test('shortens flattened preserved module names from deep pnpm store paths', async () => {
		const entrypoint = writeFixture('entry.ts', 'export {};\n');
		const outdir = path.join(workDir, 'dist');
		const options: BuildOptions = {
			environment: 'server',
			entrypoints: { entry: entrypoint },
			outdir,
			target: 'node',
			format: 'esm',
			preserveModules: true,
			preserveModulesRoot: workDir,
			naming: '[name]-[hash].[ext]',
			root: workDir,
		};
		const resolved = await resolveRolldownOptions(options, workDir, outdir, new Map(), createBuildModuleRecords());
		const entryFileNames = resolved.outputOptions.entryFileNames;
		if (typeof entryFileNames !== 'function') {
			throw new Error('Expected preserved module naming to use a function.');
		}

		const deepStoreName = `node_modules/.pnpm/deep-package@1.0.0_${'peer-'.repeat(40)}/node_modules/deep-package/dist/`;
		const outputNames = [`${deepStoreName}index`, `${deepStoreName}index-copy`].map((name) =>
			entryFileNames({ name } as Parameters<typeof entryFileNames>[0]),
		);

		expect(new Set(outputNames).size).toBe(outputNames.length);
		expect(outputNames.every((name) => Buffer.byteLength(name) < 255)).toBe(true);
	});

	test('externalPackages keeps preserved virtual modules importable', async () => {
		const entrypoint = writeFixture('virtual-entry.ts', "export { parseSync } from 'virtual:parser';\n");
		const virtualModulePlugin: EcoBuildPlugin = {
			name: 'virtual-parser',
			setup(build) {
				build.module('virtual:parser', () => ({
					contents: "import { parseSync } from 'oxc-parser';\nexport { parseSync };\n",
					loader: 'js',
				}));
			},
		};
		const outdir = path.join(workDir, 'virtual-dist');

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: [entrypoint],
			outdir,
			target: 'node',
			format: 'esm',
			externalPackages: true,
			preserveModules: true,
			preserveModulesRoot: workDir,
			plugins: [virtualModulePlugin],
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		const entryOutput = result.entryOutputs[entrypoint];
		expect(entryOutput).toBeDefined();
		const loaded = execFileSync(
			process.execPath,
			[
				'--input-type=module',
				'-e',
				`const m = await import(${JSON.stringify(path.toFileUrl(entryOutput!).href)}); console.log(typeof m.parseSync);`,
			],
			{ encoding: 'utf8' },
		);
		expect(loaded.trim()).toBe('function');
	});

	test('externalPackages keeps node builtins external for node-target builds', async () => {
		const entrypoint = writeFixture(
			'node-builtin-entry.ts',
			"import { readFileSync } from 'node:fs';\nexport const read = readFileSync;\n",
		);
		const adapter = new RolldownBuildAdapter();
		const outdir = path.join(workDir, 'dist');

		const result = await adapter.build({
			environment: 'server' as const,
			entrypoints: [entrypoint],
			outdir,
			target: 'node',
			format: 'esm',
			externalPackages: true,
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		assert.ok(result.outputs.length > 0, 'at least one output file');
		const code = readFileSync(result.outputs[0]!.path, 'utf-8');
		expect(code).toMatch(/from ['"]node:fs['"]/);
	});

	test.each(['fs', 'fs/promises', 'path/posix', 'node:test', 'node:sea'])(
		'a node-target build keeps the builtin %s external',
		async (specifier) => {
			const entrypoint = writeFixture(
				'builtin-entry.ts',
				`import * as builtin from '${specifier}';\nexport { builtin };\n`,
			);

			const result = await new RolldownBuildAdapter().build({
				environment: 'server' as const,
				entrypoints: [entrypoint],
				outdir: path.join(workDir, 'dist'),
				target: 'node',
				format: 'esm',
				root: workDir,
			});

			assertBuildSucceeded(result, 'Build failed');
			expect(readFileSync(result.outputs[0]!.path, 'utf-8')).toContain(`from "${specifier}"`);
		},
	);

	test.each(['fs', 'fs/promises', 'node:path'])('a browser build rejects the builtin %s', async (specifier) => {
		const entrypoint = writeFixture('browser-builtin.ts', `export * from '${specifier}';\n`);

		const result = await new RolldownBuildAdapter().build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'browser',
			format: 'esm',
			root: workDir,
		});

		assertBuildFailed(result);
		expect(result.logs.map((log) => log.message).join('\n')).toContain(`Node builtin "${specifier}"`);
	});

	test('a browser build names the app module and the import chain that reached a Node builtin', async () => {
		const pgDir = path.join(workDir, 'node_modules/pg');
		mkdirSync(path.join(pgDir, 'lib'), { recursive: true });
		writeFileSync(
			path.join(pgDir, 'package.json'),
			JSON.stringify({ name: 'pg', type: 'module', main: 'index.js' }),
		);
		writeFileSync(path.join(pgDir, 'index.js'), "import './lib/client.js';\nexport const pg = 1;\n");
		writeFileSync(path.join(pgDir, 'lib/client.js'), "import net from 'net';\nexport default net;\n");
		const entrypoint = writeFixture('page.ts', "import 'pg';\nexport const page = 1;\n");

		const result = await new RolldownBuildAdapter().build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'browser',
			format: 'esm',
			root: workDir,
		});

		assertBuildFailed(result);
		const message = result.logs.map((log) => log.message).join('\n');
		expect(message).toContain('Node builtin "net"');
		expect(message).toMatch(/page\.ts\b.*pg\/index\.js.*pg\/lib\/client\.js.*net/s);
		expect(message).toContain('.server');
	});

	test.each(['server', 'browser'] as const)(
		'a %s build turns a side-effect stylesheet import into an empty module and emits no stylesheet',
		async (environment) => {
			writeFixture('styles.css', 'body { color: red; }');
			const entrypoint = writeFixture('css-entry.ts', "import './styles.css';\nexport const ready = true;\n");

			const result = await new RolldownBuildAdapter().build({
				environment,
				entrypoints: [entrypoint],
				outdir: path.join(workDir, 'dist'),
				target: environment === 'server' ? 'node' : 'browser',
				format: 'esm',
				root: workDir,
				stylesheets: {
					extensions: ['.css'],
					compileModule: async () => ({ code: 'export default "compiled";' }),
				},
			});

			assertBuildSucceeded(result, 'Build failed');
			expect(result.outputs.some((output) => output.path.endsWith('.css'))).toBe(false);
			const code = readFileSync(result.outputs[0]!.path, 'utf-8');
			expect(code).not.toContain('color');
			expect(code).not.toContain('compiled');
		},
	);

	test.each(['server', 'browser'] as const)(
		'a %s build gives a binding stylesheet import the module the stylesheets compiler returns',
		async (environment) => {
			const stylesheet = writeFixture('card.css', '.card { @apply text-red; }');
			writeFixture('side-effect.ts', "import './card.css';\nexport const sideEffect = true;\n");
			const entrypoint = writeFixture(
				'card-entry.ts',
				"import styles from './card.css';\nimport { sideEffect } from './side-effect.ts';\nexport default [styles, sideEffect];\n",
			);
			const compiled: string[] = [];

			const result = await new RolldownBuildAdapter().build({
				environment,
				entrypoints: [entrypoint],
				outdir: path.join(workDir, 'dist'),
				target: environment === 'server' ? 'node' : 'browser',
				format: 'esm',
				root: workDir,
				writeToDisk: false,
				stylesheets: {
					extensions: ['.css'],
					compileModule: async (file) => {
						compiled.push(file);
						return { code: 'export default ".card { color: red; }";' };
					},
				},
			});

			assertBuildSucceeded(result, 'Build failed');
			expect(result.outputs[0]!.content).toContain('.card { color: red; }');
			expect(result.outputs[0]!.content).not.toContain('@apply');
			expect(compiled.map((file) => path.fromNative(realpathSync(file)))).toEqual([
				path.fromNative(realpathSync(stylesheet)),
			]);
		},
	);

	test('a stylesheet import another plugin externalizes stays external', async () => {
		writeFixture('card.css', '.card { color: red; }');
		writeFixture('theme.css', '.theme { color: blue; }');
		const entrypoint = writeFixture(
			'external-entry.ts',
			"import styles from './card.css';\nimport './theme.css';\nexport default styles;\n",
		);
		const externalize: EcoBuildPlugin = {
			name: 'externalize-imports',
			setup(build) {
				build.onResolve({ filter: /.*/u }, (args) =>
					args.importer ? { path: args.path, external: true } : undefined,
				);
			},
		};

		const result = await new RolldownBuildAdapter().build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'browser',
			format: 'esm',
			root: workDir,
			writeToDisk: false,
			plugins: [externalize],
		});

		assertBuildSucceeded(result, 'Build failed');
		expect(result.outputs[0]!.content).toContain('"./card.css"');
		expect(result.outputs[0]!.content).toContain('"./theme.css"');
		expect(result.outputs[0]!.content).not.toContain('color');
	});

	test.each([
		{
			scenario: 'a module imports the stylesheet both for its side effects and with a binding',
			source: "import './card.css';\nimport styles from './card.css';\nexport default styles;\n",
		},
		{
			scenario: 'the side-effect scan cannot parse the module',
			source: "import styles from './card.css';\nexport default styles;\nconst broken = <div>{</div>;\n",
		},
	])('a build compiles the stylesheet when $scenario', async ({ source }) => {
		writeFixture('card.css', '.card {}');
		const entrypoint = writeFixture('both-entry.tsx', source);

		const result = await new RolldownBuildAdapter().build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'browser',
			format: 'esm',
			root: workDir,
			writeToDisk: false,
			stylesheets: {
				extensions: ['.css'],
				compileModule: async () => ({ code: 'export default "compiled card";' }),
			},
		});

		if (source.includes('broken')) {
			assertBuildFailed(result);
			return;
		}
		assertBuildSucceeded(result, 'Build failed');
		expect(result.outputs[0]!.content).toContain('compiled card');
	});

	function writeCssWidgetPackage(): string {
		writeAppPackageJson();
		const packageDir = path.join(workDir, 'node_modules', 'css-widget');
		mkdirSync(packageDir, { recursive: true });
		writeFileSync(
			path.join(packageDir, 'package.json'),
			JSON.stringify({ name: 'css-widget', version: '1.0.0', type: 'module', main: './index.js' }),
		);
		writeFileSync(path.join(packageDir, 'index.js'), "import './style.css';\nexport const widget = 'widget';\n");
		writeFileSync(path.join(packageDir, 'style.css'), '.css-widget-marker { color: red; }\n');
		return writeFixture('widget-entry.ts', "import { widget } from 'css-widget';\nconsole.log(widget);\n");
	}

	test.each([
		['server', 'node'],
		['browser', 'browser'],
	] as const)(
		"a %s build fails on a package's own side-effect stylesheet import no Page gets, naming both files",
		async (environment, target) => {
			const entrypoint = writeCssWidgetPackage();

			const result = await new RolldownBuildAdapter().build({
				environment,
				entrypoints: [entrypoint],
				outdir: path.join(workDir, 'dist'),
				target,
				format: 'esm',
				root: workDir,
				writeToDisk: false,
			});

			assertBuildFailed(result);
			const message = result.logs.map((log) => log.message).join('\n');
			expect(message).toContain('css-widget/index.js');
			expect(message).toContain('"./style.css"');
			expect(message).toContain('never reaches a Page');
		},
	);

	test.each([
		['the Pages it builds for', (css: string) => ({ deliveredStylesheets: [css] })],
		[
			'every Page that loads the script',
			(css: string, entry: string) => ({
				deliveredStylesheets: [],
				deliveredStylesheetsByEntry: { [entry]: [css] },
			}),
		],
	])("a browser build takes a package's own side-effect stylesheet that %s deliver", async (_case, delivery) => {
		const entrypoint = writeCssWidgetPackage();
		const css = path.join(workDir, 'node_modules/css-widget/style.css');

		const result = await new RolldownBuildAdapter().build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'browser',
			format: 'esm',
			root: workDir,
			writeToDisk: false,
			...delivery(css, entrypoint),
		});

		assertBuildSucceeded(result, 'Build failed');
		expect(result.outputs[0]!.content).not.toContain('css-widget-marker');
	});

	test("a build takes a package's own stylesheet as delivered when discovery reached it, without a list", async () => {
		const entrypoint = writeCssWidgetPackage();
		const page = writeFixture('page.ts', "import { widget } from 'css-widget';\nexport default widget;\n");
		const root = path.fromNative(realpathSync(workDir));
		discoverComponentImports(
			parseModuleSource(page, readFileSync(page, 'utf-8')).program,
			path.join(root, 'page.ts'),
			workDir,
		);
		const reported: string[] = [];

		const result = await new RolldownBuildAdapter().build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'browser',
			format: 'esm',
			root: workDir,
			writeToDisk: false,
			stylesheets: {
				extensions: ['.css'],
				compileModule: async () => ({ code: 'export default "compiled";' }),
				reportUndeliverable: (error) => reported.push(error.message),
			},
		});

		assertBuildSucceeded(result, 'Build failed');
		expect(reported).toEqual([]);
	});

	test("a browser build fails on a package's own side-effect stylesheet that only another script's Pages deliver", async () => {
		const entrypoint = writeCssWidgetPackage();
		const css = path.join(workDir, 'node_modules/css-widget/style.css');

		const result = await new RolldownBuildAdapter().build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'browser',
			format: 'esm',
			root: workDir,
			writeToDisk: false,
			deliveredStylesheets: [css],
			deliveredStylesheetsByEntry: { [entrypoint]: [] },
		});

		assertBuildFailed(result);
		expect(result.logs.map((log) => log.message).join('\n')).toContain('css-widget/index.js');
	});

	test("a browser build hands a package's own side-effect stylesheet import to the reporter and builds", async () => {
		const entrypoint = writeCssWidgetPackage();
		const reported: string[] = [];

		const result = await new RolldownBuildAdapter().build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'browser',
			format: 'esm',
			root: workDir,
			writeToDisk: false,
			stylesheets: {
				extensions: ['.css'],
				compileModule: async () => ({ code: 'export default "compiled";' }),
				reportUndeliverable: (error) => reported.push(error.message),
			},
		});

		assertBuildSucceeded(result, 'Build failed');
		expect(result.outputs[0]!.content).not.toContain('css-widget-marker');
		expect(reported).toHaveLength(1);
		expect(reported[0]).toContain('css-widget/index.js');
	});

	function writeKitPackage(): string {
		writeAppPackageJson();
		const packageDir = path.join(workDir, 'node_modules', 'ui-kit');
		mkdirSync(packageDir, { recursive: true });
		writeFileSync(
			path.join(packageDir, 'package.json'),
			JSON.stringify({ name: 'ui-kit', version: '1.0.0', type: 'module', main: './index.js' }),
		);
		writeFileSync(
			path.join(packageDir, 'index.js'),
			"import styles from './button.module.css';\nexport const kit = styles.kit;\n",
		);
		writeFileSync(path.join(packageDir, 'button.module.css'), '.kit { color: red; }\n');
		return writeFixture('kit-entry.ts', "import { kit } from 'ui-kit';\nconsole.log(kit);\n");
	}

	test.each(['server', 'browser'] as const)(
		"a %s build fails on a package module's own CSS Module that no declaration reaches, naming both files",
		async (environment) => {
			const entrypoint = writeKitPackage();

			const result = await new RolldownBuildAdapter().build({
				environment,
				entrypoints: [entrypoint],
				outdir: path.join(workDir, 'dist'),
				target: environment === 'server' ? 'node' : 'browser',
				format: 'esm',
				root: workDir,
				writeToDisk: false,
				stylesheets: {
					extensions: ['.css'],
					compileModule: async () => ({ code: 'export default {};' }),
				},
			});

			assertBuildFailed(result);
			const message = result.logs.map((log) => log.message).join('\n');
			expect(message).toContain('ui-kit/index.js');
			expect(message).toContain('"./button.module.css"');
			expect(message).toContain('CSS Module');
			expect(message).toContain('never reaches a Page');
		},
	);

	function buildCardScript(
		deliveredStylesheets: readonly string[],
		deliveredStylesheetsByEntry?: (entrypoint: string) => Record<string, readonly string[]>,
	) {
		writeAppPackageJson();
		writeFixture('card.module.css', '.card { color: red; }\n');
		const entrypoint = writeFixture(
			'card.script.ts',
			"import styles from './card.module.css';\nconsole.log(styles.card);\n",
		);
		return new RolldownBuildAdapter().build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'browser',
			format: 'esm',
			root: workDir,
			writeToDisk: false,
			deliveredStylesheets,
			deliveredStylesheetsByEntry: deliveredStylesheetsByEntry?.(entrypoint),
			stylesheets: {
				extensions: ['.css'],
				compileModule: async () => ({ code: 'export default { card: "x_card" };' }),
			},
		});
	}

	test("a browser build fails on a script's CSS Module that only another Page delivers", async () => {
		const card = path.join(workDir, 'card.module.css');
		const result = await buildCardScript([card], (entrypoint) => ({ [entrypoint]: [] }));

		assertBuildFailed(result);
		expect(result.logs.map((log) => log.message).join('\n')).toContain('"./card.module.css"');
	});

	test("a browser build takes a script's CSS Module as delivered when every Page that loads the script delivers it", async () => {
		const card = path.join(workDir, 'card.module.css');
		const result = await buildCardScript([card], (entrypoint) => ({ [entrypoint]: [card] }));

		assertBuildSucceeded(result, 'Build failed');
	});

	test("a browser build takes a script's CSS Module as delivered when the Pages it builds for deliver it", async () => {
		const result = await buildCardScript([path.join(workDir, 'card.module.css')]);

		assertBuildSucceeded(result, 'Build failed');
	});

	test('a browser build fails on a CSS Module that none of the Pages it builds for deliver, naming both files', async () => {
		const result = await buildCardScript([path.join(workDir, 'other.module.css')]);

		assertBuildFailed(result);
		const message = result.logs.map((log) => log.message).join('\n');
		expect(message).toContain('card.script.ts');
		expect(message).toContain('"./card.module.css"');
		expect(message).toContain('never reaches a Page');
	});

	test.each([true, false])(
		"a browser build with the delivered list takes a package module's CSS Module as delivered only when listed (listed: %s)",
		async (listed) => {
			const entrypoint = writeKitPackage();
			const cssFile = path.join(workDir, 'node_modules', 'ui-kit', 'button.module.css');

			const result = await new RolldownBuildAdapter().build({
				environment: 'browser' as const,
				entrypoints: [entrypoint],
				outdir: path.join(workDir, 'dist'),
				target: 'browser',
				format: 'esm',
				root: workDir,
				writeToDisk: false,
				deliveredStylesheets: listed ? [cssFile] : [],
				stylesheets: {
					extensions: ['.css'],
					compileModule: async () => ({ code: 'export default { kit: "x_kit" };' }),
				},
			});

			if (listed) {
				assertBuildSucceeded(result, 'Build failed');
				return;
			}
			assertBuildFailed(result);
			expect(result.logs.map((log) => log.message).join('\n')).toContain('ui-kit/index.js');
		},
	);

	test("a build hands a package module's unreached CSS Module to the reporter and builds", async () => {
		const entrypoint = writeKitPackage();
		const reported: string[] = [];

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			root: workDir,
			writeToDisk: false,
			stylesheets: {
				extensions: ['.css'],
				compileModule: async () => ({ code: 'export default { kit: "x_kit" };' }),
				reportUndeliverable: (error) => reported.push(error.message),
			},
		});

		assertBuildSucceeded(result, 'Build failed');
		expect(reported).toHaveLength(1);
		expect(reported[0]).toContain('ui-kit/index.js');
	});

	function writeAppToast(): string {
		writeFixture('toast.module.css', '.toast { color: red; }\n');
		writeFixture('toast.ts', "import styles from './toast.module.css';\nexport const toast = styles.toast;\n");
		return writeFixture('toast-entry.ts', "export const load = () => import('./toast.ts');\n");
	}

	function buildAppToast(entrypoint: string, reportUndeliverable?: (error: Error) => void) {
		return new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			root: workDir,
			writeToDisk: false,
			stylesheets: {
				extensions: ['.css'],
				compileModule: async () => ({ code: 'export default { toast: "x_toast" };' }),
				...(reportUndeliverable ? { reportUndeliverable } : {}),
			},
		});
	}

	class ScopingProcessor extends Processor {
		async setup(): Promise<void> {}
	}
	const scopingKinds = createStylesheetKinds([
		new ScopingProcessor({
			name: 'scoping',
			capabilities: [{ kind: 'stylesheet', extensions: ['*.css'], cssModules: true }],
		}),
	]);

	test("a build fails on an app module's CSS Module that no declaration reaches, naming both files", async () => {
		const result = await buildAppToast(writeAppToast());

		assertBuildFailed(result);
		const message = result.logs.map((log) => log.message).join('\n');
		expect(message).toContain('toast.ts');
		expect(message).toContain('"./toast.module.css"');
		expect(message).toContain('never reaches a Page');
	});

	test("a build hands an app module's unreached CSS Module to the reporter once and builds", async () => {
		const reported: string[] = [];

		const result = await buildAppToast(writeAppToast(), (error) => reported.push(error.message));

		assertBuildSucceeded(result, 'Build failed');
		expect(reported).toHaveLength(1);
		expect(reported[0]).toContain('toast.ts');
	});

	test("a build accepts an app module's CSS Module when a declaration reaches the module", async () => {
		const entrypoint = writeAppToast();
		attributeComponentIdentity(
			"import { toast } from './toast.ts';\nimport { eco } from '@ecopages/core';\nexport default eco.page({ render: () => toast });",
			path.join(workDir, 'page.ts'),
			{ integration: 'lit', projectRoot: workDir, stylesheets: scopingKinds },
		);

		assertBuildSucceeded(await buildAppToast(entrypoint), 'Build failed');
	});

	test('a build accepts a CSS Module that a script binds when a declaration imports the same stylesheet', async () => {
		writeFixture('card.module.css', '.card { color: red; }\n');
		const entrypoint = writeFixture(
			'card.script.ts',
			"import styles from './card.module.css';\nexport const card = styles.card;\n",
		);
		attributeComponentIdentity(
			"import styles from './card.module.css';\nimport { eco } from '@ecopages/core';\nexport default eco.page({ render: () => styles.card });",
			path.join(workDir, 'page.ts'),
			{ integration: 'lit', projectRoot: workDir, stylesheets: scopingKinds },
		);

		assertBuildSucceeded(await buildAppToast(entrypoint), 'Build failed');
	});

	test("a server build gives a package's side-effect stylesheet import an empty module when a Page gets it", async () => {
		const entrypoint = writeCssWidgetPackage();

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			root: workDir,
			writeToDisk: false,
			deliveredStylesheets: [path.join(workDir, 'node_modules/css-widget/style.css')],
		});

		assertBuildSucceeded(result, 'Build failed');
		expect(result.outputs[0]!.content).toContain('widget');
		expect(result.outputs[0]!.content).not.toContain('css-widget-marker');
	});

	test('a build compiles a declared stylesheet extension and parses an undeclared one as JavaScript', async () => {
		writeFixture('card.scss', '.card { color: red; }');
		const entrypoint = writeFixture('scss-entry.ts', "import styles from './card.scss';\nexport default styles;\n");
		const build = (extensions: readonly string[]) =>
			new RolldownBuildAdapter().build({
				environment: 'server' as const,
				entrypoints: [entrypoint],
				outdir: path.join(workDir, 'dist'),
				target: 'node',
				format: 'esm',
				root: workDir,
				writeToDisk: false,
				stylesheets: { extensions, compileModule: async () => ({ code: 'export default "compiled scss";' }) },
			});

		const compiled = await build(['.css', '.scss']);
		assertBuildSucceeded(compiled, 'Build failed');
		expect(compiled.outputs[0]!.content).toContain('compiled scss');

		assertBuildFailed(await build(['.css']));
	});

	test('externalPackages points undeclared core-owned runtime packages at paths relative to the output', async () => {
		const entrypoint = writeFixture('entry.ts', "import { parseSync } from 'oxc-parser';\nexport { parseSync };\n");
		const adapter = new RolldownBuildAdapter();
		const outdir = path.join(workDir, 'dist');
		const localRequire = createRequire(import.meta.url);

		const result = await adapter.build({
			environment: 'server' as const,
			entrypoints: [entrypoint],
			outdir,
			target: 'es2022',
			format: 'esm',
			externalPackages: true,
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		assert.ok(result.outputs.length > 0, 'at least one output file');
		const firstOutput = result.outputs[0]!;
		const code = readFileSync(firstOutput.path, 'utf-8');
		expect(code).not.toMatch(/from ['"]oxc-parser['"]/);
		expect(code).not.toContain('file:');
		expect(code).toContain(`from "${relativeImportPath(firstOutput.path, localRequire.resolve('oxc-parser'))}"`);
	});

	test('externalPackages leaves an installed file a module names by its path to the runtime, as its package does', async () => {
		mkdirSync(path.join(workDir, 'node_modules/kit'), { recursive: true });
		writeFixture('node_modules/kit/package.json', '{ "name": "kit", "version": "1.0.0", "type": "module" }');
		writeFixture('node_modules/kit/card.js', "export { store } from './store.js';\n");
		const store = writeFixture('node_modules/kit/store.js', 'export const store = {};\n');
		const local = writeFixture('local.ts', 'export const local = 1;\n');
		const entrypoint = writeFixture(
			'entry.ts',
			`export { store } from ${JSON.stringify(store)};\nexport { local } from ${JSON.stringify(local)};\nexport { store as again } from './node_modules/kit/card.js?variant';\n`,
		);

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			externalPackages: true,
			root: workDir,
			plugins: [
				{
					name: 'variants',
					setup(build) {
						build.onResolve({ filter: /\?variant$/ }, ({ path: specifier, importer }) => ({
							path: path.resolve(path.dirname(importer!), specifier),
						}));
						build.onLoad({ filter: /\?variant$/ }, ({ path: id }) => ({
							contents: readFileSync(id.replace('?variant', ''), 'utf-8'),
							loader: 'js',
						}));
					},
				},
			],
		});

		assertBuildSucceeded(result, 'Build failed');
		const code = readFileSync(result.outputs[0]!.path, 'utf-8');
		const imported = [...code.matchAll(/from ?"([^"]+)"/g)].map(([, specifier]) => specifier);
		expect(new Set(imported)).toEqual(new Set(['../node_modules/kit/store.js']));
		expect(code).toContain('local = 1');
	});

	describe('externalPackages and a package only a build can load', () => {
		const writeKit = (files: Record<string, string>, manifest: Record<string, unknown> = {}) => {
			for (const [name, source] of Object.entries(files)) {
				mkdirSync(path.dirname(path.join(workDir, 'node_modules/kit', name)), { recursive: true });
				writeFixture(`node_modules/kit/${name}`, source);
			}
			writeFixture(
				'node_modules/kit/package.json',
				JSON.stringify({ name: 'kit', type: 'module', main: 'index.js', ...manifest }),
			);
		};
		const buildKit = async (source: string, stylesheetExtension = '.css') => {
			const entrypoint = writeFixture('entry.ts', source);
			const result = await new RolldownBuildAdapter().build({
				environment: 'server' as const,
				entrypoints: [entrypoint],
				outdir: path.join(workDir, 'dist'),
				target: 'node',
				format: 'esm',
				externalPackages: true,
				root: workDir,
				deliveredStylesheets: [path.join(workDir, `node_modules/kit/panel${stylesheetExtension}`)],
				stylesheets: {
					extensions: ['.css', stylesheetExtension],
					compileModule: async () => ({ code: 'export default "";' }),
				},
				assets: { extensions: ['.svg'], loads: () => true, load: async () => 'icon' },
			});
			assertBuildSucceeded(result, 'Build failed');
			const code = readFileSync(result.outputs[0]!.path, 'utf-8');
			return {
				code,
				imported: new Set([...code.matchAll(/from ?"([^"]+)"/g)].map(([, specifier]) => specifier)),
				run: () => import(path.toFileUrl(result.outputs[0]!.path).href) as Promise<Record<string, unknown>>,
			};
		};

		test.each([
			['declares', { dependencies: { kit: '1.0.0' } }],
			['does not declare', {}],
		])('bundles the modules that reach a stylesheet and no other, when the app %s it', async (_case, manifest) => {
			writeAppPackageJson(manifest);
			writeKit({
				'index.js': "export * from './panel.js';\nexport { store } from './store.js';\n",
				'panel.js': "import './panel.css';\nimport { store } from './store.js';\nexport const panel = store;\n",
				'panel.css': '.panel { color: red; }\n',
				'store.js': 'export const store = { made: "by the runtime" };\n',
			});

			const built = await buildKit("export { panel, store } from 'kit';\n");

			expect(built.imported).toEqual(new Set(['../node_modules/kit/store.js']));
			expect(built.code).not.toContain('by the runtime');
			const { panel, store } = await built.run();
			expect(panel).toBe(store);
		});

		test('loads one copy of a module that a bundled JSX file and a bundled script import', async () => {
			writeAppPackageJson();
			writeKit(
				{
					'index.jsx': "export { store } from './store.js';\nexport { panel } from './panel.js';\n",
					'panel.js':
						"import './panel.css';\nimport { store } from './store.js';\nexport const panel = store;\n",
					'panel.css': '',
					'store.js': 'export const store = {};\n',
				},
				{ main: 'index.jsx' },
			);

			const { panel, store } = await (await buildKit("export { panel, store } from 'kit';\n")).run();

			expect(panel).toBe(store);
		});

		test.each([
			[
				'a path without its extension',
				"export { word } from './words';\n",
				{ 'words.js': "export const word = 'ok';\n" },
			],
			['a folder', "export { word } from './words';\n", { 'words/index.js': "export const word = 'ok';\n" }],
			['a JSX file', "export { word } from './words.jsx';\n", { 'words.jsx': "export const word = 'ok';\n" }],
			[
				'JSON without an attribute',
				"import data from './data.json';\nexport const word = data.word;\n",
				{ 'data.json': '{ "word": "ok" }' },
			],
			['an asset', "import './icon.svg';\nexport const word = 'ok';\n", { 'icon.svg': '<svg/>' }],
			[
				'a stylesheet of a Processor',
				"import './panel.scss';\nexport const word = 'ok';\n",
				{ 'panel.scss': '' },
			],
		])('bundles a module that imports %s', async (_case, helper, files) => {
			writeAppPackageJson({ dependencies: { kit: '1.0.0' } });
			writeKit({ 'index.js': "export * from './helper.js';\n", 'helper.js': helper, ...files });

			const built = await buildKit("export { word } from 'kit';\n", '.scss');

			expect(built.imported).not.toContain('../node_modules/kit/helper.js');
			expect((await built.run()).word).toBe('ok');
		});

		test('bundles a module that names a file of another package without its extension', async () => {
			writeAppPackageJson({ dependencies: { kit: '1.0.0' } });
			writeKit({
				'index.js': "export { word } from 'dep/words';\n",
				'node_modules/dep/package.json': '{ "name": "dep", "version": "1.0.0", "type": "module" }',
				'node_modules/dep/words.js': "export const word = 'ok';\n",
			});

			const built = await buildKit("export { word } from 'kit';\n");

			expect((await built.run()).word).toBe('ok');
		});

		test('keeps a package installed whatever a published Ecopages package it imports holds', async () => {
			writeAppPackageJson({ dependencies: { kit: '1.0.0' } });
			writeKit({
				'index.js': "export { word } from '@ecopages/styled';\n",
				'node_modules/@ecopages/styled/package.json':
					'{ "name": "@ecopages/styled", "type": "module", "main": "index.js" }',
				'node_modules/@ecopages/styled/index.js': "export { word } from './words.ts';\n",
				'node_modules/@ecopages/styled/words.ts': "export const word = 'ok';\n",
			});

			const built = await buildKit("export { word } from 'kit';\n");

			expect(built.imported).toEqual(new Set(['kit']));
		});

		test('gives a bundled module the version of a dependency its own package installs', async () => {
			writeAppPackageJson({ dependencies: { kit: '1.0.0', dep: '1.0.0' } });
			writeKit({
				'index.js': "import './panel.css';\nexport { version } from 'dep';\n",
				'panel.css': '',
				'node_modules/dep/package.json':
					'{ "name": "dep", "version": "2.0.0", "type": "module", "main": "index.js" }',
				'node_modules/dep/index.js': 'export const version = 2;\n',
			});
			mkdirSync(path.join(workDir, 'node_modules/dep'), { recursive: true });
			writeFixture(
				'node_modules/dep/package.json',
				'{ "name": "dep", "version": "1.0.0", "type": "module", "main": "index.js" }',
			);
			writeFixture('node_modules/dep/index.js', 'export const version = 1;\n');

			const built = await buildKit("export { version } from 'kit';\nexport { version as own } from 'dep';\n");

			expect(await built.run()).toMatchObject({ version: 2, own: 1 });
		});

		test.each([
			['its own version of a dependency', 'dependencies', '2.0.0', 2],
			["the app's copy of the same version of a dependency", 'dependencies', '1.0.0', 1],
			["the app's instance of a peer", 'peerDependencies', '2.0.0', 1],
			["the app's instance of a package it only develops with", 'devDependencies', '2.0.0', 1],
		])('gives a linked package %s', async (_case, field, installed, expected) => {
			writeAppPackageJson({ dependencies: { '@acme/ui': '*', dep: '1.0.0' } });
			const writePackage = (dir: string, manifest: Record<string, unknown>, source: string) => {
				mkdirSync(path.join(workDir, dir), { recursive: true });
				writeFixture(
					`${dir}/package.json`,
					JSON.stringify({ type: 'module', version: '1.0.0', main: 'index.js', ...manifest }),
				);
				writeFixture(`${dir}/index.js`, source);
			};
			writePackage('node_modules/dep', { name: 'dep' }, 'export const version = 1;\n');
			writePackage(
				'packages/ui',
				{ name: '@acme/ui', [field]: { dep: installed } },
				"export { version } from 'dep';\n",
			);
			writePackage(
				'packages/ui/node_modules/dep',
				{ name: 'dep', version: installed },
				'export const version = 2;\n',
			);
			mkdirSync(path.join(workDir, 'node_modules/@acme'), { recursive: true });
			symlinkSync(path.join(workDir, 'packages/ui'), path.join(workDir, 'node_modules/@acme/ui'), 'junction');

			const built = await buildKit(
				"export { version } from '@acme/ui';\nexport { version as own } from 'dep';\n",
			);

			expect(await built.run()).toMatchObject({ version: expected, own: 1 });
		});
	});

	test('externalPackages resolves undeclared core-owned packages with ESM conditions', async () => {
		const entrypoint = writeFixture(
			'entry.ts',
			"import { SchemaError } from '@standard-schema/utils';\nexport { SchemaError };\n",
		);

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			externalPackages: true,
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		const code = readFileSync(result.outputs[0]!.path, 'utf-8');
		expect(code).toMatch(/from "\.\.?\/[^"]*@standard-schema\/utils\/dist\/index\.js"/);
		expect(code).not.toContain('index.cjs');
	});

	test('externalPackages keeps an app-declared core dependency a bare import', async () => {
		writeAppPackageJson({ dependencies: { 'oxc-parser': '*' } });
		const entrypoint = writeFixture('entry.ts', "import { parseSync } from 'oxc-parser';\nexport { parseSync };\n");

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			externalPackages: true,
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		expect(readFileSync(result.outputs[0]!.path, 'utf-8')).toMatch(/from ['"]oxc-parser['"]/);
	});

	async function buildWithCoreImports(imports: string[], options: Partial<BuildOptions> = {}) {
		const entrypoint = writeFixture(
			'entry.ts',
			imports.map((specifier, index) => `export * as dep${index} from '${specifier}';`).join('\n'),
		);
		return await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			externalPackages: true,
			root: workDir,
			...options,
		});
	}

	test('a server entry build reports packages outside the app root in one line', async () => {
		const warn = vi.spyOn(appLogger, 'warn').mockReturnValue(appLogger);
		const entrypoint = writeFixture(
			'entry.ts',
			"import { parseSync } from 'oxc-parser';\nimport { Logger } from '@ecopages/logger';\nexport const lazy = () => import('oxc-parser');\nexport { parseSync, Logger };\n",
		);

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			externalPackages: true,
			reportPackagesOutsideRoot: reportToLogger,
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		expect(warn).toHaveBeenCalledTimes(1);
		const message = String(warn.mock.calls[0]?.[0]);
		expect(message).toContain(
			'dist/entry.mjs imports 2 packages from outside the app folder (@ecopages/logger, oxc-parser)',
		);
		expect(message).toContain('docs/reference/deployment');
	});

	test('a server entry build names one outside package in the singular', async () => {
		const warn = vi.spyOn(appLogger, 'warn').mockReturnValue(appLogger);

		const result = await buildWithCoreImports(['oxc-parser'], { reportPackagesOutsideRoot: reportToLogger });

		assertBuildSucceeded(result, 'Build failed');
		expect(String(warn.mock.calls[0]?.[0])).toContain('imports 1 package from outside the app folder (oxc-parser)');
	});

	test('a server entry build names the first five outside packages and counts the rest', async () => {
		const warn = vi.spyOn(appLogger, 'warn').mockReturnValue(appLogger);

		const result = await buildWithCoreImports(
			[
				'@clack/prompts',
				'@ecopages/logger',
				'@standard-schema/utils',
				'magic-string',
				'oxc-parser',
				'oxc-resolver',
			],
			{ reportPackagesOutsideRoot: reportToLogger },
		);

		assertBuildSucceeded(result, 'Build failed');
		expect(String(warn.mock.calls[0]?.[0])).toContain(
			'6 packages from outside the app folder (@clack/prompts, @ecopages/logger, @standard-schema/utils, magic-string, oxc-parser and 1 more)',
		);
	});

	test('each server output reports its own complete list, named by the directory it runs from', async () => {
		const warn = vi.spyOn(appLogger, 'warn').mockReturnValue(appLogger);
		const staged = { outdir: path.join(workDir, 'staging'), runtimeOutdir: path.join(workDir, 'dist/server') };

		await buildWithCoreImports(['oxc-parser'], {
			...staged,
			naming: 'worker.mjs',
			reportPackagesOutsideRoot: reportToLogger,
		});
		await buildWithCoreImports(['@ecopages/logger', 'oxc-parser'], {
			...staged,
			naming: 'app.bundle.mjs',
			reportPackagesOutsideRoot: reportToLogger,
		});

		expect(warn.mock.calls.map((call) => String(call[0]).split(';')[0])).toEqual([
			'dist/server/worker.mjs imports 1 package from outside the app folder (oxc-parser)',
			'dist/server/app.bundle.mjs imports 2 packages from outside the app folder (@ecopages/logger, oxc-parser)',
		]);
	});

	test('a server build with several entries reports the whole graph in one line', async () => {
		const warn = vi.spyOn(appLogger, 'warn').mockReturnValue(appLogger);
		const first = writeFixture('first.ts', "export * as parser from 'oxc-parser';\n");
		const second = writeFixture('second.ts', "export * as logger from '@ecopages/logger';\n");

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: [first, second],
			outdir: path.join(workDir, 'dist/server'),
			target: 'node',
			format: 'esm',
			externalPackages: true,
			reportPackagesOutsideRoot: reportToLogger,
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		expect(warn.mock.calls.map((call) => String(call[0]).split(';')[0])).toEqual([
			'The server graph in dist/server/ imports 2 packages from outside the app folder (@ecopages/logger, oxc-parser)',
		]);
	});

	test('a production module build does not report packages outside the app root', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const warn = vi.spyOn(appLogger, 'warn').mockReturnValue(appLogger);

		const result = await buildWithCoreImports(['oxc-parser']);

		assertBuildSucceeded(result, 'Build failed');
		expect(warn).not.toHaveBeenCalled();
	});

	test('externalPackages rejects a nested chunk that imports a core-owned package path', async () => {
		const entrypoint = writeFixture('entry.ts', "import { parseSync } from 'oxc-parser';\nexport { parseSync };\n");

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: { 'nested/entry': entrypoint },
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			externalPackages: true,
			root: workDir,
		});

		assertBuildFailed(result);
		expect(result.logs.map((log) => log.message).join('\n')).toContain('nested/entry');
	});

	test('externalPackages does not externalize plugin-owned virtual modules', async () => {
		const entrypoint = writeFixture(
			'virtual-entry.ts',
			"import { image } from 'app:images';\nexport const src = image.src;\n",
		);
		const adapter = new RolldownBuildAdapter();
		const outdir = path.join(workDir, 'dist');

		const result = await adapter.build({
			environment: 'server' as const,
			entrypoints: [entrypoint],
			outdir,
			target: 'es2022',
			format: 'esm',
			externalPackages: true,
			root: workDir,
			plugins: [
				{
					name: 'virtual-images',
					setup(build) {
						build.module('app:images', () => ({
							contents: `export const image = ${JSON.stringify({ src: '/images/example.png' })};`,
							loader: 'js',
						}));
					},
				},
			],
		});

		assertBuildSucceeded(result, 'Build failed');
		assert.ok(result.outputs.length > 0, 'at least one output file');
		const firstOutput = result.outputs[0]!;
		const code = readFileSync(firstOutput.path, 'utf-8');
		expect(code).not.toMatch(/from ['"]app:images['"]/);
		expect(code).toContain('/images/example.png');
	});

	test('inlines OXC runtime helper imports', async () => {
		const entrypoint = writeFixture(
			'oxc-runtime-entry.ts',
			"import decorate from '@oxc-project/runtime/helpers/decorate';\nexport { decorate };\n",
		);
		const adapter = new RolldownBuildAdapter();
		const outdir = path.join(workDir, 'dist');

		const result = await adapter.build({
			environment: 'server' as const,
			entrypoints: [entrypoint],
			outdir,
			target: 'es2022',
			format: 'esm',
			externalPackages: true,
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		assert.ok(result.outputs.length > 0, 'at least one output file');
		const firstOutput = result.outputs[0]!;
		const code = readFileSync(firstOutput.path, 'utf-8');
		expect(code).toContain('decorate');
		expect(code).not.toMatch(/@oxc-project\/runtime\/helpers\/decorate/);
		expect(code).not.toContain('file:');
	});

	test('does not rewrite hashed browser outputs after the bundler writes them', async () => {
		const runtimePlugin: EcoBuildPlugin = {
			name: 'external-react-url',
			setup(build) {
				build.onResolve({ filter: /^react$/ }, () => ({ path: '/assets/vendors/react.js', external: true }));
			},
		};
		const entrypoint = writeFixture('entry.ts', "import React from 'react';\nexport { React };\n");
		const adapter = new RolldownBuildAdapter();
		const outdir = path.join(workDir, 'dist');
		const result = await adapter.build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir,
			target: 'browser',
			format: 'esm',
			naming: '[name]-[hash].[ext]',
			root: workDir,
			plugins: [runtimePlugin],
		});

		assertBuildSucceeded(result, 'Build failed');
		const hashedOutputs = result.outputs.filter((output) =>
			/-[A-Za-z0-9_-]+\.js$/u.test(path.basename(output.path)),
		);
		expect(hashedOutputs.length).toBeGreaterThan(0);
		expect(hashedOutputs.every((output) => output.contentHashed)).toBe(true);
		const hashedCode = readFileSync(hashedOutputs[0]!.path, 'utf-8');
		expect(hashedCode).toMatch(/from ['"]\/assets\/vendors\/react\.js['"]/);
	});

	test('lists the entries whose module is CommonJS', async () => {
		const commonJsEntry = writeFixture('cjs-entry.cjs', 'module.exports = { answer: 42 };\n');
		const esmEntry = writeFixture('esm-entry.ts', 'export const answer = 42;\n');
		const result = await new RolldownBuildAdapter().build({
			environment: 'browser',
			entrypoints: [commonJsEntry, esmEntry],
			outdir: path.join(workDir, 'formats'),
			target: 'browser',
			format: 'esm',
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		expect(result.dependencyGraph.commonJsEntrypoints).toEqual([path.fromNative(realpathSync(commonJsEntry))]);
	});

	test.each([
		{ naming: '[name].js', hashed: false },
		{ naming: '[name]-[hash].js', hashed: true },
	])('marks the source map of an entry named $naming as hashed only with its chunk', async ({ naming, hashed }) => {
		const entrypoint = writeFixture('mapped-entry.ts', "export const value = 'mapped';\n");
		const adapter = new RolldownBuildAdapter();
		const result = await adapter.build({
			environment: 'browser',
			entrypoints: [entrypoint],
			outdir: path.join(workDir, `mapped-${hashed}`),
			naming,
			sourcemap: 'external',
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		const chunk = result.outputs.find((output) => output.path.endsWith('.js'));
		const map = result.outputs.find((output) => output.path.endsWith('.js.map'));
		assert.ok(chunk && map);
		expect(chunk.contentHashed).toBe(hashed);
		expect(map.contentHashed).toBe(hashed);
	});

	test('returns generated browser output in memory without writing it to disk', async () => {
		const entrypoint = writeFixture('memory-entry.ts', "export const value = 'memory';\n");
		const adapter = new RolldownBuildAdapter();
		const outdir = path.join(workDir, 'memory-output');
		const result = await adapter.build({
			environment: 'browser',
			entrypoints: [entrypoint],
			outdir,
			naming: '[name].js',
			root: workDir,
			writeToDisk: false,
		});

		assertBuildSucceeded(result, 'Build failed');
		const output = result.outputs[0];
		assert.ok(output);
		expect(output.content).toContain('memory');
		expect(output.contentHashed).toBe(false);
		expect(existsSync(output.path)).toBe(false);
	});

	test('preserves the .js extension when a naming template is supplied', async () => {
		const entrypoint = writeFixture('base-layout.script.ts', "export const tag = 'layout';\n");
		const adapter = new RolldownBuildAdapter();
		const outdir = path.join(workDir, 'dist');

		const result = await adapter.build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir,
			target: 'browser',
			format: 'esm',
			naming: '[name]-[hash].[ext]',
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		assert.ok(result.outputs.length > 0, 'at least one output file');
		const firstOutput = result.outputs[0]!;
		assert.ok(
			firstOutput.path.endsWith('.js'),
			`naming-template output has .js extension, got: ${firstOutput.path}`,
		);
		assert.ok(
			firstOutput.path.includes('base-layout.script-'),
			`naming-template output keeps base-layout.script- prefix, got: ${firstOutput.path}`,
		);
	});

	test('preserves a literal naming value without double extension', async () => {
		const entrypoint = writeFixture('vendor.js', "export const tag = 'vendor';\n");
		const adapter = new RolldownBuildAdapter();
		const outdir = path.join(workDir, 'dist');

		const result = await adapter.build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir,
			target: 'browser',
			format: 'esm',
			naming: 'vendor.js',
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		assert.ok(result.outputs.length > 0, 'at least one output file');
		const firstOutput = result.outputs[0]!;
		assert.ok(
			firstOutput.path.endsWith('vendor.js') && !firstOutput.path.endsWith('vendor.js.js'),
			`literal naming keeps single .js extension, got: ${firstOutput.path}`,
		);
	});

	test('splitting: false inlines dynamic imports for single-entrypoint browser builds', async () => {
		writeFixture('lazy-dep.ts', "export const value = 'lazy-value';\n");
		const entrypoint = writeFixture(
			'entry.ts',
			"export async function load() {\n  const mod = await import('./lazy-dep.ts');\n  return mod.value;\n}\n",
		);
		const adapter = new RolldownBuildAdapter();
		const outdir = path.join(workDir, 'dist');

		const result = await adapter.build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir,
			target: 'browser',
			format: 'esm',
			root: workDir,
			splitting: false,
		});

		assertBuildSucceeded(result, 'Build failed');
		const entryOutputPath =
			result.entryOutputs?.[path.resolve(entrypoint)] ??
			result.outputs.find((output) => output.path.endsWith('entry.js'))?.path ??
			result.outputs[0]!.path;
		const code = readFileSync(entryOutputPath, 'utf-8');
		expect(code).toContain('lazy-value');
		expect(code).not.toMatch(/import\(['"]\.\/lazy-dep/);
	});

	test('records the plugin that declared each virtual module the build holds', async () => {
		const entry = writeFixture('entry.ts', "import { size } from 'app:images';\nexport const read = () => size;\n");
		const images: EcoBuildPlugin = {
			name: 'app-images',
			setup(build) {
				build.module('app:images', () => ({ contents: 'export const size = 1;', loader: 'ts' }));
				build.module('app:unused', () => ({ contents: 'export {};', loader: 'ts' }));
			},
		};

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: [entry],
			root: workDir,
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			plugins: [images],
		});

		assertBuildSucceeded(result, 'Build failed');
		expect(result.dependencyGraph.pluginModules).toEqual({ '\0app:images': 'app-images' });
	});

	test('records the plugin that resolved each module the build holds, an external one too', async () => {
		const generated = path.fromNative(
			realpathSync(writeFixture('posts.generated.ts', 'export const posts = 1;\n')),
		);
		const compiled = path.join(path.dirname(generated), 'posts-1.mjs');
		const entry = writeFixture(
			'entry.ts',
			"import { posts } from 'app:posts';\nimport { server } from 'app:posts/server';\nimport './plain.ts';\nexport const read = () => [posts, server];\n",
		);
		writeFixture('plain.ts', 'export {};\n');
		const content: EcoBuildPlugin = {
			name: 'app-content',
			setup(build) {
				build.onResolve({ filter: /^app:posts$/ }, () => ({ path: generated }));
				build.onResolve({ filter: /^app:posts\/server$/ }, () => ({ path: compiled, external: true }));
				build.onResolve({ filter: /^app:unused$/ }, () => ({ path: generated }));
			},
		};

		const result = await new RolldownBuildAdapter().build({
			environment: 'server' as const,
			entrypoints: [entry],
			root: workDir,
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			plugins: [content],
		});

		assertBuildSucceeded(result, 'Build failed');
		expect(result.dependencyGraph.pluginModules).toEqual({ [generated]: 'app-content', [compiled]: 'app-content' });
	});

	test('retains inlined and unused imports in the source dependency closure', async () => {
		const dependency = writeFixture('constant.js', "export const value = 'inlined';\n");
		const unused = writeFixture('unused.js', "export const unused = 'unused';\n");
		const entry = writeFixture(
			'entry.js',
			"import { value } from './constant.js';\nimport { unused } from './unused.js';\nexport const read = () => value;\n",
		);
		const result = await new RolldownBuildAdapter().build({
			environment: 'browser' as const,
			entrypoints: [entry],
			root: workDir,
			outdir: path.join(workDir, 'dist'),
			target: 'browser',
			format: 'esm',
		});
		assertBuildSucceeded(result, 'Build failed');
		expect(result.dependencyGraph?.entrypoints[path.fromNative(realpathSync(entry))]).toEqual(
			expect.arrayContaining([path.fromNative(realpathSync(dependency)), path.fromNative(realpathSync(unused))]),
		);
	});

	test('populates dependency graph from the source module graph', async () => {
		writeFixture('helper.ts', "export function helper(): string { return 'h'; }\n");
		const entrypoint = writeFixture(
			'index.ts',
			"import { helper } from './helper.ts';\nexport const greet = helper();\n",
		);
		const adapter = new RolldownBuildAdapter();
		const outdir = path.join(workDir, 'dist');

		const result = await adapter.build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir,
			target: 'browser',
			format: 'esm',
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		assert.ok(result.dependencyGraph, 'dependency graph present');
		const entrypoints = result.dependencyGraph?.entrypoints ?? {};
		const entryKeys = Object.keys(entrypoints);
		assert.ok(entryKeys.length > 0, 'at least one entrypoint in graph');
		const modulesForEntry = entrypoints[entryKeys[0]!] ?? [];
		assert.ok(
			modulesForEntry.some((modulePath) => modulePath.endsWith('helper.ts')),
			'graph includes the imported helper module',
		);
	});

	test('dependency graph includes modules split into shared and dynamic chunks', async () => {
		writeFixture('shared.ts', 'export const layout = (body: string): string => `<main>${body}</main>`;\n');
		writeFixture('lazy-dep.ts', "export const lazyValue = 'lazy';\n");
		writeFixture('lazy.ts', "import { lazyValue } from './lazy-dep.ts';\nexport const lazy = lazyValue;\n");
		const first = writeFixture(
			'first.ts',
			"import { layout } from './shared.ts';\nexport const render = () => layout('first');\nexport const load = () => import('./lazy.ts');\n",
		);
		const second = writeFixture(
			'second.ts',
			"import { layout } from './shared.ts';\nimport { lazyValue } from './lazy-dep.ts';\nexport const render = () => layout(lazyValue);\n",
		);
		const adapter = new RolldownBuildAdapter();

		const result = await adapter.build({
			environment: 'server' as const,
			entrypoints: [first, second],
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			splitting: true,
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		const modulesOf = (entry: string) =>
			(result.dependencyGraph?.entrypoints[path.fromNative(realpathSync(entry))] ?? []).map((modulePath) =>
				path.basename(modulePath),
			);
		expect(modulesOf(first)).toEqual(expect.arrayContaining(['first.ts', 'shared.ts', 'lazy.ts', 'lazy-dep.ts']));
		expect(modulesOf(second)).toEqual(expect.arrayContaining(['second.ts', 'shared.ts']));
		expect(modulesOf(second)).not.toContain('lazy.ts');
	});

	test('dependency graph walks chunks that import each other', async () => {
		const first = writeFixture(
			'first.ts',
			"export const name = 'first';\nexport const load = () => import('./second.ts');\n",
		);
		const second = writeFixture(
			'second.ts',
			"import { name } from './first.ts';\nexport const label = `${name}-second`;\n",
		);
		const adapter = new RolldownBuildAdapter();

		const result = await adapter.build({
			environment: 'server' as const,
			entrypoints: [first, second],
			outdir: path.join(workDir, 'dist'),
			target: 'node',
			format: 'esm',
			splitting: true,
			root: workDir,
		});

		assertBuildSucceeded(result, 'Build failed');
		for (const entry of [first, second]) {
			const modules = (result.dependencyGraph?.entrypoints[path.fromNative(realpathSync(entry))] ?? []).map(
				(modulePath) => path.basename(modulePath),
			);
			expect(modules).toEqual(expect.arrayContaining(['first.ts', 'second.ts']));
		}
	});

	test('rejects with normalized logs on entrypoint that does not exist', async () => {
		const adapter = new RolldownBuildAdapter();
		const outdir = path.join(workDir, 'dist');

		const result = await adapter.build({
			environment: 'browser' as const,
			entrypoints: [path.join(workDir, 'does-not-exist.ts')],
			outdir,
			target: 'browser',
			format: 'esm',
			root: workDir,
		});

		assertBuildFailed(result);
		assert.ok(result.logs.length > 0, 'has at least one log entry');
	});

	test('keeps the code, file and location of a syntax error', async () => {
		const entrypoint = path.fromNative(realpathSync(writeFixture('broken.ts', 'export const value = ;\n')));
		const adapter = new RolldownBuildAdapter();

		const result = await adapter.build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'browser',
			format: 'esm',
			root: workDir,
		});

		assertBuildFailed(result);
		expect(result.logs).toHaveLength(1);
		expect(result.logs[0]).toMatchObject({
			code: 'PARSE_ERROR',
			id: entrypoint,
			loc: { file: entrypoint, line: 1 },
		});
		expect(result.logs[0]!.message).not.toContain('\u001b[');
	});

	test('attributes an error thrown by a bridged plugin to that plugin, with its file, frame and stack', async () => {
		const entrypoint = writeFixture('index.ts', "import './styles.eco';\n");
		const stylesheet = path.fromNative(realpathSync(writeFixture('styles.eco', 'body {}\n')));
		const adapter = new RolldownBuildAdapter();

		const result = await adapter.build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'browser',
			format: 'esm',
			root: workDir,
			plugins: [
				{ name: 'first-loader', setup: () => undefined },
				{
					name: 'eco-loader',
					setup(build) {
						build.onLoad({ filter: /\.eco$/ }, () => {
							throw Object.assign(new Error('loader boom'), {
								loc: { file: stylesheet, line: 1, column: 0 },
								frame: '1: body {}',
							});
						});
					},
				},
			],
		});

		assertBuildFailed(result);
		expect(result.logs).toHaveLength(1);
		expect(result.logs[0]).toMatchObject({
			code: 'PLUGIN_ERROR',
			plugin: 'eco-loader',
			hook: 'load',
			id: stylesheet,
			loc: { file: stylesheet, line: 1, column: 0 },
			frame: '1: body {}',
			message: 'loader boom',
		});
		expect(result.logs[0]!.stack).toContain('loader boom');
	});

	test('attributes an error thrown by a plugin transform to that plugin and file', async () => {
		const entrypoint = path.fromNative(realpathSync(writeFixture('index.ts', 'export const answer = 42;\n')));
		const adapter = new RolldownBuildAdapter();

		const result = await adapter.build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'browser',
			format: 'esm',
			root: workDir,
			plugins: [
				{
					name: 'eco-transform',
					setup(build) {
						build.transform({ filter: /index\.ts$/ }, () => {
							throw new Error('transform boom');
						});
					},
				},
			],
		});

		assertBuildFailed(result);
		expect(result.logs[0]).toMatchObject({ plugin: 'eco-transform', id: entrypoint, message: 'transform boom' });
	});

	test('attributes an error thrown by a bridged plugin setup to that plugin', async () => {
		const entrypoint = writeFixture('index.ts', 'export const answer = 42;\n');
		const adapter = new RolldownBuildAdapter();

		const result = await adapter.build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'browser',
			format: 'esm',
			root: workDir,
			plugins: [
				{
					name: 'broken-setup',
					setup() {
						throw new Error('setup boom');
					},
				},
			],
		});

		assertBuildFailed(result);
		expect(result.logs[0]).toMatchObject({ plugin: 'broken-setup', message: 'setup boom' });
	});

	test('captures build warnings on the result', async () => {
		const entrypoint = path.fromNative(
			realpathSync(writeFixture('index.ts', 'eval("1");\nexport const answer = 42;\n')),
		);
		const adapter = new RolldownBuildAdapter();
		const printWarning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

		try {
			const result = await adapter.build({
				environment: 'browser' as const,
				entrypoints: [entrypoint],
				outdir: path.join(workDir, 'dist'),
				target: 'browser',
				format: 'esm',
				root: workDir,
			});

			assertBuildSucceeded(result, 'Build failed');
			expect(result.warnings).toEqual([expect.objectContaining({ code: 'EVAL', id: entrypoint })]);
			expect(printWarning).toHaveBeenCalledWith(expect.stringContaining('eval'));
		} finally {
			printWarning.mockRestore();
		}
	});

	test('attributes the same thrown error to each file it fails, without changing it', async () => {
		const entrypoint = writeFixture('index.ts', "import './a.eco';\nimport './b.eco';\n");
		const files = ['a.eco', 'b.eco'].map((name) => path.fromNative(realpathSync(writeFixture(name, 'body {}\n'))));
		const shared = new Error('shared boom');
		const adapter = new RolldownBuildAdapter();

		const result = await adapter.build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'browser',
			format: 'esm',
			root: workDir,
			plugins: [
				{
					name: 'shared-loader',
					setup(build) {
						build.onLoad({ filter: /\.eco$/ }, () => {
							throw shared;
						});
					},
				},
			],
		});

		assertBuildFailed(result);
		expect(result.logs.map((log) => log.id).sort()).toEqual(files);
		expect(result.logs.every((log) => log.plugin === 'shared-loader')).toBe(true);
		expect(Object.keys(shared)).toEqual([]);
	});

	test('attributes a frozen thrown error to its plugin', async () => {
		const entrypoint = writeFixture('index.ts', "import './styles.eco';\n");
		const stylesheet = path.fromNative(realpathSync(writeFixture('styles.eco', 'body {}\n')));
		const adapter = new RolldownBuildAdapter();

		const result = await adapter.build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'browser',
			format: 'esm',
			root: workDir,
			plugins: [
				{
					name: 'frozen-loader',
					setup(build) {
						build.onLoad({ filter: /\.eco$/ }, () => {
							throw Object.freeze(new Error('frozen boom'));
						});
					},
				},
			],
		});

		assertBuildFailed(result);
		expect(result.logs).toEqual([
			expect.objectContaining({ plugin: 'frozen-loader', id: stylesheet, message: 'frozen boom' }),
		]);
	});

	test('reports an AggregateError thrown by a plugin setup as one log for that plugin', async () => {
		const entrypoint = writeFixture('index.ts', 'export const answer = 42;\n');
		const adapter = new RolldownBuildAdapter();

		const result = await adapter.build({
			environment: 'browser' as const,
			entrypoints: [entrypoint],
			outdir: path.join(workDir, 'dist'),
			target: 'browser',
			format: 'esm',
			root: workDir,
			plugins: [
				{
					name: 'aggregate-setup',
					setup() {
						throw new AggregateError([new Error('first'), new Error('second')], 'setup failed twice');
					},
				},
			],
		});

		assertBuildFailed(result);
		expect(result.logs).toEqual([
			expect.objectContaining({ plugin: 'aggregate-setup', message: 'setup failed twice' }),
		]);
	});

	test('attributes errors from onResolve and module() callbacks', async () => {
		const entrypoint = path.fromNative(
			realpathSync(writeFixture('index.ts', "import 'virtual:broken';\nimport 'resolve:broken';\n")),
		);
		const adapter = new RolldownBuildAdapter();
		const build = (plugins: EcoBuildPlugin[]) =>
			adapter.build({
				environment: 'browser' as const,
				entrypoints: [entrypoint],
				outdir: path.join(workDir, 'dist'),
				target: 'browser',
				format: 'esm',
				root: workDir,
				plugins,
			});

		const resolveResult = await build([
			{
				name: 'virtual-provider',
				setup: (builder) => builder.module('virtual:broken', () => ({ contents: '' })),
			},
			{
				name: 'broken-resolver',
				setup(builder) {
					builder.onResolve({ filter: /^resolve:/ }, () => {
						throw new Error('resolve boom');
					});
				},
			},
		]);
		assertBuildFailed(resolveResult);
		expect(resolveResult.logs).toEqual([
			expect.objectContaining({ plugin: 'broken-resolver', id: entrypoint, message: 'resolve boom' }),
		]);

		const moduleResult = await build([
			{
				name: 'broken-virtual',
				setup(builder) {
					builder.module('virtual:broken', () => {
						throw new Error('module boom');
					});
					builder.onResolve({ filter: /^resolve:/ }, () => ({ path: 'resolve:ok', external: true }));
				},
			},
		]);
		assertBuildFailed(moduleResult);
		expect(moduleResult.logs).toEqual([
			expect.objectContaining({ plugin: 'broken-virtual', id: 'virtual:broken', message: 'module boom' }),
		]);
	});

	test.each([
		{ mode: 'none', emitsMap: false, linksMap: false },
		{ mode: 'inline', emitsMap: false, linksMap: true },
		{ mode: 'external', emitsMap: true, linksMap: false },
		{ mode: 'linked', emitsMap: true, linksMap: true },
		{ mode: 'hidden', emitsMap: true, linksMap: false },
	] as const)('maps a transformed source correctly for the "$mode" option', async ({ mode, emitsMap, linksMap }) => {
		const entrypoint = writeFixture('page.ts', 'export const value = 1;\n');
		const adapter = new RolldownBuildAdapter();
		const outdir = path.join(workDir, 'dist');
		const result = await adapter.build({
			environment: 'server' as const,
			entrypoints: [entrypoint],
			outdir,
			target: 'es2022',
			format: 'esm',
			root: workDir,
			sourcemap: mode,
			plugins: [
				{
					name: 'insert-line',
					setup(build) {
						build.transform({ filter: /page\.ts$/ }, (code, id) => ({
							code: `void 0;\n${code}`,
							map: {
								version: 3,
								file: 'page.ts',
								sources: [id],
								sourcesContent: [code],
								names: [],
								mappings: ';AAAA',
							},
						}));
					},
				},
			],
		});

		assertBuildSucceeded(result, 'Build failed');
		const outputPath = result.outputs.find((output) => /\.(?:mjs|js)$/u.test(output.path))?.path;
		assert.ok(outputPath, 'expected a JavaScript output');
		const outputCode = readFileSync(outputPath, 'utf-8');
		assert.equal(outputCode.includes('sourceMappingURL='), linksMap);
		if (mode === 'inline') assert.match(outputCode, /sourceMappingURL=data:application\/json/);

		const mapPath = result.outputs.find((output) => output.path.endsWith('.map'))?.path;
		assert.equal(Boolean(mapPath), emitsMap);
		if (mapPath) {
			const map = JSON.parse(readFileSync(mapPath, 'utf-8')) as { sources: string[]; mappings: string };
			assert.ok(
				map.sources.some((source) => source.includes('page.ts')),
				`expected original page.ts in map sources, got: ${map.sources.join(', ')}`,
			);
			assert.notEqual(map.mappings, '');
		}
	});

	test('resolve delegates to node module resolution from the supplied root', () => {
		const adapter = new RolldownBuildAdapter();
		const resolved = adapter.resolve('node:path', workDir);
		assert.ok(resolved.includes('path'), `expected resolved path to include "path", got: ${resolved}`);
	});

	test('buildOrThrow surfaces a thrown error before being caught by build()', async () => {
		const adapter = new RolldownBuildAdapter();
		const outdir = path.join(workDir, 'dist');

		const buildSpy = vi.spyOn(adapter, 'buildOrThrow');
		buildSpy.mockRejectedValueOnce(new Error('forced failure'));

		const result = await adapter.build({
			environment: 'browser' as const,
			entrypoints: [],
			outdir,
			target: 'browser',
			format: 'esm',
			root: workDir,
		});

		assertBuildFailed(result);
		assertBuildFailed(result);
		expect(result.logs).toEqual([expect.objectContaining({ message: 'forced failure' })]);
		buildSpy.mockRestore();
	});
});
