import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { path } from '@ecopages/file-system/path';
import { tmpdir } from 'node:os';
import { describe, expect, it, vi } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import type {
	EcoBuildOnLoadArgs,
	EcoBuildOnLoadResult,
	EcoBuildOnResolveArgs,
	EcoBuildOnResolveResult,
	EcoBuildPlugin,
	EcoBuildPluginBuilder,
} from '@ecopages/core/integration/build';
import { createClientGraphBoundaryPlugin } from './boundary-plugin.ts';
import { RolldownBuildAdapter } from '../../../../core/src/build/rolldown/rolldown-build-adapter.ts';
import { getBuildEntryOutput } from '../../../../core/src/build/build-graph.ts';
import { assertBuildSucceeded } from '../../../../core/src/build/build-log.ts';
import { DevModuleAccess } from '../../../../core/src/dev/transform-server/dev-module-access.ts';
import type { ClientGraphBoundaryEntry, ReplaceBrowserModule } from './boundary-plugin.ts';

const keyed = (filepath: string): ClientGraphBoundaryEntry => ({ sourceKey: filepath, filepath });

type OnLoadRegistration = {
	options: { filter: RegExp; exclude?: RegExp };
	callback: (
		args: EcoBuildOnLoadArgs,
	) => EcoBuildOnLoadResult | undefined | Promise<EcoBuildOnLoadResult | undefined>;
};

function createPluginTestHarness(
	pluginOptions?: Parameters<typeof createClientGraphBoundaryPlugin>[0],
	entrypoints?: Readonly<Record<string, string>>,
	watched: string[] = [],
) {
	const onLoadRegistrations: OnLoadRegistration[] = [];
	const builder: EcoBuildPluginBuilder = {
		...(entrypoints ? { entrypoints } : {}),
		onResolve: (_options, _callback: (args: EcoBuildOnResolveArgs) => EcoBuildOnResolveResult | undefined) => {},
		onLoad: (options, callback) => {
			onLoadRegistrations.push({ options, callback });
		},
		module: (_specifier, _callback) => {},
		transform: () => {},
		onEnd: () => {},
		addWatchFile: (file) => void watched.push(file),
		resolve: async () => undefined,
	};

	const plugin = createClientGraphBoundaryPlugin(pluginOptions);
	plugin.setup(builder);

	const sourceLoader = onLoadRegistrations.find(({ options }) => options.filter.test('component.tsx'));
	if (!sourceLoader) {
		throw new Error('Source loader was not registered by client graph boundary plugin');
	}

	return {
		async transformFile(filePath: string): Promise<string | undefined> {
			const result = await sourceLoader.callback({ path: filePath });
			if (!result || typeof result.contents !== 'string') {
				return undefined;
			}
			return result.contents;
		},
	};
}

async function withTempDir(run: (tempDir: string) => Promise<void>): Promise<void> {
	const tempDir = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-client-graph-'))));
	try {
		await run(tempDir);
	} finally {
		rmSync(tempDir, { recursive: true, force: true });
	}
}

describe('createClientGraphBoundaryPlugin', () => {
	it.each(['.env', 'settings.json'])(
		'fails a build whose browser module reads %s, which can hold secrets',
		async (name) => {
			await withTempDir(async (tempDir) => {
				mkdirSync(path.join(tempDir, 'src'), { recursive: true });
				writeFileSync(path.join(tempDir, 'production.json'), '{"token":"SECRET"}', 'utf-8');
				symlinkSync('production.json', path.join(tempDir, '.env'));
				symlinkSync('.env', path.join(tempDir, 'settings.json'));
				const component = path.join(tempDir, 'src/secret.tsx');
				writeFileSync(
					component,
					[
						"import fs from 'node:fs';",
						"import path from 'node:path';",
						`export const secret = fs.readFileSync(path.resolve('${name}'), 'utf8');`,
					].join('\n'),
					'utf-8',
				);
				const harness = createPluginTestHarness({ projectRoot: tempDir, absWorkingDir: tempDir });

				await expect(harness.transformFile(component)).rejects.toThrow(
					`  src/secret.tsx reads ${name === '.env' ? '.env' : `${name}, which leads to .env`}\n`,
				);
			});
		},
	);

	it('keeps a read of .env that only props make out of the browser module of a build', async () => {
		await withTempDir(async (tempDir) => {
			mkdirSync(path.join(tempDir, 'src'), { recursive: true });
			writeFileSync(path.join(tempDir, '.env'), 'TOKEN=SECRET\n', 'utf-8');
			const page = path.join(tempDir, 'src/page.tsx');
			writeFileSync(
				page,
				[
					"import fs from 'node:fs';",
					"import path from 'node:path';",
					'export default eco.page({',
					"\tprops: async () => ({ size: fs.readFileSync(path.resolve('.env'), 'utf8').length }),",
					"\trender: () => 'kept',",
					'});',
				].join('\n'),
				'utf-8',
			);

			const output = await createPluginTestHarness({
				projectRoot: tempDir,
				absWorkingDir: tempDir,
			}).transformFile(page);

			expect(output).toContain('kept');
			expect(output).not.toContain('SECRET');
		});
	});

	it('fails a dev compile that inlines a file the dev server may not read, without opening it', async () => {
		await withTempDir(async (tempDir) => {
			writeFileSync(path.join(tempDir, '.env'), 'SECRET=1\n', 'utf-8');
			mkdirSync(path.join(tempDir, 'src'), { recursive: true });
			const component = path.join(tempDir, 'src/secret.tsx');
			writeFileSync(
				component,
				[
					"import fs from 'node:fs';",
					"import path from 'node:path';",
					"export const secret = fs.readFileSync(path.resolve('.env'), 'utf8');",
				].join('\n'),
				'utf-8',
			);
			const opened: string[] = [];
			for (const method of ['hash', 'readFileSync', 'readFile', 'readFileAsBuffer'] as const) {
				const original = fileSystem[method].bind(fileSystem) as (file: string) => unknown;
				vi.spyOn(fileSystem, method).mockImplementation(((file: string) => {
					if (file.endsWith('/.env')) opened.push(file);
					return original(file);
				}) as never);
			}
			const access = new DevModuleAccess({ srcDir: path.join(tempDir, 'src'), workspaceRoot: tempDir });
			const harness = createPluginTestHarness({ projectRoot: tempDir, absWorkingDir: tempDir, access });

			try {
				await expect(harness.transformFile(component)).rejects.toThrow('  src/secret.tsx reads .env\n');
				expect(opened).toEqual([]);
			} finally {
				vi.restoreAllMocks();
			}
		});
	});

	it('compiles in dev a hydrated Page whose server-only props read a file outside srcDir, and drops the read', async () => {
		await withTempDir(async (tempDir) => {
			const appDir = path.join(tempDir, 'app');
			writeFileSync(path.join(tempDir, 'data.json'), '{"secret":"outside"}', 'utf-8');
			mkdirSync(path.join(appDir, 'src/pages'), { recursive: true });
			const page = path.join(appDir, 'src/pages/index.tsx');
			writeFileSync(
				page,
				[
					"import fs from 'node:fs';",
					"import path from 'node:path';",
					'export const banner = "kept";',
					'export default eco.page({',
					"\tprops: async () => JSON.parse(fs.readFileSync(path.resolve('../data.json'), 'utf8')),",
					'\trender: () => banner,',
					'});',
				].join('\n'),
				'utf-8',
			);
			const access = new DevModuleAccess({ srcDir: path.join(appDir, 'src'), workspaceRoot: appDir });
			const harness = createPluginTestHarness({ projectRoot: appDir, absWorkingDir: appDir, access });

			const output = await harness.transformFile(page);

			expect(output).toContain('render: () => banner');
			expect(output).not.toContain('props');
			expect(output).not.toContain('outside');
		});
	});

	it('inlines in dev a file the dev server may read, where the browser module keeps the call', async () => {
		await withTempDir(async (tempDir) => {
			mkdirSync(path.join(tempDir, 'src'), { recursive: true });
			writeFileSync(path.join(tempDir, 'src/greeting.txt'), 'hello', 'utf-8');
			const component = path.join(tempDir, 'src/greeting.tsx');
			writeFileSync(
				component,
				"export const greeting = fs.readFileSync(path.resolve('src/greeting.txt'), 'utf8');",
				'utf-8',
			);
			const access = new DevModuleAccess({ srcDir: path.join(tempDir, 'src'), workspaceRoot: tempDir });
			const harness = createPluginTestHarness({ projectRoot: tempDir, absWorkingDir: tempDir, access });

			expect(await harness.transformFile(component)).toContain('export const greeting = "hello";');
		});
	});

	it('keeps the standalone boundary for builds with an entrypoint map', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-client-graph-')));
		const entrypoint = path.join(tempDir, 'entry.tsx');
		writeFileSync(entrypoint, "import fs from 'node:fs';\nexport default () => 'ok';", 'utf-8');

		try {
			const harness = createPluginTestHarness(undefined, { entry: entrypoint });
			const transformed = await harness.transformFile(entrypoint);

			expect(transformed).toBeDefined();
			expect(transformed).not.toContain("import fs from 'node:fs';");
		} finally {
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it('treats unprefixed Node built-ins like node: imports', async () => {
		await withTempDir(async (tempDir) => {
			const outputs: string[] = [];
			for (const specifier of ['node:fs', 'fs']) {
				const entrypoint = path.join(tempDir, `entry-${outputs.length}.tsx`);
				writeFileSync(
					entrypoint,
					`import { readFile } from '${specifier}';\nexport default () => 'ok';`,
					'utf-8',
				);
				const harness = createPluginTestHarness(undefined, { entry: entrypoint });
				const transformed = (await harness.transformFile(entrypoint)) as string;
				expect(transformed).not.toMatch(/from ['"](node:)?fs/);
				outputs.push(transformed);
			}
			expect(outputs[1]).toBe(outputs[0]);
		});
	});

	it('removes a bare side-effect import of an unprefixed built-in', async () => {
		await withTempDir(async (tempDir) => {
			const entrypoint = path.join(tempDir, 'entry.tsx');
			writeFileSync(entrypoint, "import 'fs';\nexport default () => 'ok';", 'utf-8');
			const harness = createPluginTestHarness(undefined, { entry: entrypoint });
			expect(await harness.transformFile(entrypoint)).not.toContain("'fs'");
		});
	});

	it('keeps a package named like a built-in subpath', async () => {
		await withTempDir(async (tempDir) => {
			const entrypoint = path.join(tempDir, 'entry.tsx');
			writeFileSync(
				entrypoint,
				"import { join } from 'path-browserify';\nexport default () => join('a', 'b');",
				'utf-8',
			);
			const harness = createPluginTestHarness(undefined, { entry: entrypoint });
			const transformed = await harness.transformFile(entrypoint);
			expect(transformed ?? 'path-browserify').toContain('path-browserify');
		});
	});

	it('preserves side-effect imports in helpers shared with non-React entries', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-client-graph-')));
		const htmlEntrypoint = path.join(tempDir, 'html-entry.ts');
		const reactEntrypoint = path.join(tempDir, 'react-entry.tsx');
		const sharedHelper = path.join(tempDir, 'helper.ts');
		const registration = path.join(tempDir, 'register.ts');
		writeFileSync(htmlEntrypoint, "import { register } from './helper.ts';\nregister();", 'utf-8');
		writeFileSync(reactEntrypoint, "import { register } from './helper.ts';\nexport default register;", 'utf-8');
		writeFileSync(sharedHelper, "import './register.ts';\nexport function register() {}", 'utf-8');
		writeFileSync(registration, 'globalThis.registered = true;', 'utf-8');

		try {
			const harness = createPluginTestHarness(
				{
					absWorkingDir: tempDir,
					projectRoot: tempDir,
					entrypoint: keyed(reactEntrypoint),
					groupedEntrypoints: [reactEntrypoint].map(keyed),
				},
				{ html: htmlEntrypoint, react: reactEntrypoint },
			);
			const transformed = await harness.transformFile(sharedHelper);

			expect(transformed).toBeUndefined();
		} finally {
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	/**
	 * @remarks
	 * The boundary keeps `import './theme.css'`; core's stylesheet module plugin owns its removal
	 * (see `rolldown-build-adapter.test.ts`).
	 */
	it.each([
		['layouts', 'docs.script.ts'],
		['components', 'docs.script.ts'],
	])('keeps bare side-effect imports in a script under %s', async (folder, name) => {
		await withTempDir(async (tempDir) => {
			const reactEntrypoint = path.join(tempDir, 'entry.tsx');
			const dir = path.join(tempDir, 'src', folder);
			mkdirSync(dir, { recursive: true });
			const script = path.join(dir, name);
			writeFileSync(reactEntrypoint, 'export default () => null;', 'utf-8');
			writeFileSync(
				script,
				"import 'some-element-package/sidebar';\nimport './theme.css';\nimport './secret.server.ts';\nexport const ready = true;",
				'utf-8',
			);

			const harness = createPluginTestHarness(
				{ absWorkingDir: tempDir, projectRoot: tempDir, entrypoint: keyed(reactEntrypoint) },
				{ react: reactEntrypoint },
			);
			const transformed = (await harness.transformFile(script)) ?? readFileSync(script, 'utf-8');

			expect(transformed).toContain("import 'some-element-package/sidebar'");
			expect(transformed).toContain('./theme.css');
			expect(transformed).not.toContain('secret.server');
		});
	});

	it('keeps bare side-effect imports in a page module and strips its server parts', async () => {
		await withTempDir(async (tempDir) => {
			const dir = path.join(tempDir, 'src', 'pages');
			mkdirSync(dir, { recursive: true });
			const page = path.join(dir, 'index.tsx');
			writeFileSync(
				page,
				[
					"import 'some-element-package/sidebar';",
					"import './secret.server.ts';",
					'const eco = { page: (options) => options };',
					'export default eco.page({',
					"\tmetadata: () => ({ title: 'x' }),",
					'\tprops: async () => ({}),',
					'\trender: () => null,',
					'});',
				].join('\n'),
				'utf-8',
			);

			const harness = createPluginTestHarness(
				{ absWorkingDir: tempDir, projectRoot: tempDir, entrypoint: keyed(page) },
				{ react: page },
			);
			const transformed = (await harness.transformFile(page)) ?? readFileSync(page, 'utf-8');

			expect(transformed).toContain("import 'some-element-package/sidebar'");
			expect(transformed).not.toContain('secret.server');
			expect(transformed).not.toContain('async () => ({})');
			expect(transformed).not.toContain('metadata');
		});
	});

	it('keeps bare side-effect imports in an entry module', async () => {
		await withTempDir(async (tempDir) => {
			const dir = path.join(tempDir, 'src', 'layouts');
			mkdirSync(dir, { recursive: true });
			const entry = path.join(dir, 'docs-layout.script.ts');
			writeFileSync(entry, "import 'some-element-package/sidebar';\nexport const ready = true;", 'utf-8');

			const harness = createPluginTestHarness(
				{ absWorkingDir: tempDir, projectRoot: tempDir, entrypoint: keyed(entry) },
				{ script: entry },
			);
			const transformed = (await harness.transformFile(entry)) ?? readFileSync(entry, 'utf-8');

			expect(transformed).toContain("import 'some-element-package/sidebar'");
		});
	});

	it('shares reachability rules across grouped entry boundary plugins', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-client-graph-')));
		const islandA = path.join(tempDir, 'island-a.tsx');
		const islandB = path.join(tempDir, 'island-b.tsx');
		const sharedHelper = path.join(tempDir, 'shared-helper.ts');
		writeFileSync(islandA, 'export default 1;\n', 'utf-8');
		writeFileSync(
			islandB,
			[
				"import { read } from './shared-helper';",
				'export default eco.page({',
				'\trender: () => read()',
				'});',
			].join('\n'),
			'utf-8',
		);
		writeFileSync(
			sharedHelper,
			[
				"import { readFileSync } from 'node:fs';",
				'export function read() {',
				"\treturn readFileSync('/secret', 'utf8');",
				'}',
			].join('\n'),
			'utf-8',
		);

		const registrations: OnLoadRegistration[] = [];
		const groupedEntrypointFiles = [islandA, islandB];
		const builder: EcoBuildPluginBuilder = {
			onResolve: () => {},
			onLoad: (options, callback) => registrations.push({ options, callback }),
			module: () => {},
			transform: () => {},
			onEnd: () => {},
			addWatchFile: () => {},
			resolve: async () => undefined,
		};

		try {
			for (const plugin of [
				createClientGraphBoundaryPlugin({
					absWorkingDir: tempDir,
					entrypoint: keyed(islandA),
					groupedEntrypoints: groupedEntrypointFiles.map(keyed),
				}),
				createClientGraphBoundaryPlugin({
					absWorkingDir: tempDir,
					entrypoint: keyed(islandB),
					groupedEntrypoints: groupedEntrypointFiles.map(keyed),
				}),
			]) {
				await plugin.setup(builder);
			}

			const transformEntry = async (filePath: string): Promise<string | undefined> => {
				for (const registration of registrations) {
					if (!registration.options.filter.test(filePath)) continue;
					const result = await registration.callback({ path: filePath });
					if (typeof result?.contents === 'string') return result.contents;
				}
				return undefined;
			};

			await transformEntry(islandB);
			await expect(transformEntry(sharedHelper)).rejects.toThrow("Forbidden client import 'node:fs'");
		} finally {
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it('evaluates a shared island module once across app-wide hydration entries', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-client-graph-')));
		const store = path.join(tempDir, 'cart-store.js');
		const hydrationA = path.join(tempDir, 'hydration-a.js');
		const hydrationB = path.join(tempDir, 'hydration-b.js');
		writeFileSync(path.join(tempDir, 'package.json'), '{"type":"module"}');
		writeFileSync(store, 'export const cart = {};');
		writeFileSync(hydrationA, "import { cart } from './cart-store.js'; export { cart };");
		writeFileSync(hydrationB, "import { cart } from './cart-store.js'; export { cart };");

		try {
			const result = await new RolldownBuildAdapter().build({
				environment: 'browser',
				entrypoints: { hydrationA, hydrationB },
				outdir: path.join(tempDir, 'dist'),
				root: tempDir,
				target: 'browser',
				format: 'esm',
				splitting: true,
			});
			assertBuildSucceeded(result, 'Build failed');
			const hydrationAOutput = getBuildEntryOutput(result, 'hydrationA', tempDir);
			const hydrationBOutput = getBuildEntryOutput(result, 'hydrationB', tempDir);
			expect(hydrationAOutput).toBeDefined();
			expect(hydrationBOutput).toBeDefined();

			const a = (await import(path.toFileUrl(hydrationAOutput!).href)) as { cart: object };
			const b = (await import(path.toFileUrl(hydrationBOutput!).href)) as { cart: object };

			expect(a.cart).toBe(b.cart);
		} finally {
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it('compiles a module that a React island and another Integration share the same way in either entry order', async () => {
		const tempDir = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-client-graph-'))));
		const island = path.join(tempDir, 'island.tsx');
		const litEntry = path.join(tempDir, 'lit-entry.ts');
		writeFileSync(path.join(tempDir, 'secret.server.ts'), 'export const secret = "server-secret";');
		writeFileSync(
			path.join(tempDir, 'format.ts'),
			[
				"import { secret } from './secret.server.ts';",
				'export const loadSecret = () => secret;',
				'export const format = (value) => `formatted-${value}`;',
			].join('\n'),
		);
		writeFileSync(island, "import { format } from './format.ts';\nexport default () => format('island');");
		writeFileSync(litEntry, "import { format } from './format.ts';\nconsole.log(format('lit'));");

		const buildInOrder = async (entrypoints: Record<string, string>) => {
			const result = await new RolldownBuildAdapter().build({
				environment: 'browser',
				entrypoints,
				outdir: path.join(tempDir, 'dist'),
				root: tempDir,
				target: 'browser',
				format: 'esm',
				splitting: true,
				plugins: [
					createClientGraphBoundaryPlugin({
						absWorkingDir: tempDir,
						projectRoot: tempDir,
						entrypoint: keyed(island),
						groupedEntrypoints: [island].map(keyed),
					}),
				],
			});
			assertBuildSucceeded(result, 'Build failed');
			return result.outputs
				.filter((output) => output.path.endsWith('.js'))
				.map((output) => readFileSync(output.path, 'utf8'))
				.join('\n');
		};

		try {
			for (const output of [
				await buildInOrder({ island, lit: litEntry }),
				await buildInOrder({ lit: litEntry, island }),
			]) {
				expect(output.match(/formatted-/g)).toHaveLength(1);
				expect(output).not.toContain('server-secret');
			}
		} finally {
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	describe('a module another plugin replaces', () => {
		const STUB = [
			"import { parse } from './format.ts';",
			"export { trim } from './format.ts';",
			"import './setup.ts';",
			"export const save = () => parse('stub');",
		].join('\n');
		const replacing: ReplaceBrowserModule = async (_build, file) => (file.endsWith('/save.ts') ? STUB : undefined);
		async function buildIsland(replaceModule?: ReplaceBrowserModule, more = '') {
			const tempDir = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-client-graph-'))));
			const write = (name: string, lines: string[]) => {
				writeFileSync(path.join(tempDir, name), lines.join('\n'));
				return path.join(tempDir, name);
			};
			write('format.ts', [
				'export const format = (value) => `formatted-${value}`;',
				'export const parse = (value) => `parsed-${value}`;',
				'export const trim = (value) => `trimmed-${value}`;',
				'export const unnamed = (value) => `unnamed-${value}`;',
			]);
			write('setup.ts', ["globalThis.ready = 'set-up';"]);
			write('save.ts', [
				"import { randomUUID } from 'node:crypto';",
				"import { insert } from './db.server.ts';",
				"const KEY = 'server-secret';",
				'export const save = () => insert(KEY, randomUUID());',
			]);
			const island = write('island.tsx', [
				"import { format } from './format.ts';",
				"import { save, trim } from './save.ts';",
				'export default () => format(trim(save()));',
				more,
			]);
			try {
				const result = await new RolldownBuildAdapter().build({
					environment: 'browser',
					entrypoints: { island },
					outdir: path.join(tempDir, 'dist'),
					root: tempDir,
					target: 'browser',
					format: 'esm',
					splitting: true,
					plugins: [
						createClientGraphBoundaryPlugin({
							absWorkingDir: tempDir,
							projectRoot: tempDir,
							entrypoint: keyed(island),
							groupedEntrypoints: [island].map(keyed),
							replaceModule,
						}),
					],
				});
				assertBuildSucceeded(result, 'Build failed');
				return result.outputs
					.filter((output) => output.path.endsWith('.js'))
					.map((output) => readFileSync(output.path, 'utf8'))
					.join('\n');
			} finally {
				rmSync(tempDir, { recursive: true, force: true });
			}
		}

		it('is loaded in place of the source with the server code, and keeps the exports it imports', async () => {
			const output = await buildIsland(replacing);

			for (const kept of ['formatted-', 'parsed-', 'trimmed-', 'set-up']) expect(output).toContain(kept);
			expect(output).not.toContain('unnamed-');
			expect(output).not.toMatch(/server-secret|node:crypto/);
		});

		it.each([
			['export *', "export * from './format.ts';"],
			['a dynamic import', "export const later = () => import('./format.ts');"],
		])('keeps every export of a module it also takes with %s', async (_name, statement) => {
			const taking: ReplaceBrowserModule = async (...module) =>
				(await replacing(...module)) && `${STUB}\n${statement}`;

			expect(await buildIsland(taking, "export * from './save.ts';")).toContain('unnamed-');
		});

		it('fails the build with the error of its replacement, and names the file', async () => {
			const failing: ReplaceBrowserModule = async (...module) => {
				if (await replacing(...module)) throw new Error('refused');
				return undefined;
			};

			await expect(buildIsland(failing)).rejects.toThrow(/save\.ts[^]*refused|refused[^]*save\.ts/);
		});

		it.each(['', '?eco-variant=react-boundary'])(
			'is loaded for the id with "%s", with its files to watch',
			async (variant) => {
				await withTempDir(async (tempDir) => {
					const file = path.join(tempDir, 'save.ts');
					writeFileSync(file, "import 'node:crypto'; export const save = 'server-secret';", 'utf-8');
					const watched: string[] = [];
					const harness = createPluginTestHarness(
						{
							projectRoot: tempDir,
							absWorkingDir: tempDir,
							replaceModule: async (build, target) => {
								build.addWatchFile(`${target}.read`);
								return STUB;
							},
						},
						undefined,
						watched,
					);

					expect(await harness.transformFile(`${file}${variant}`)).toBe(STUB);
					expect(watched).toEqual([`${file}.read`]);
				});
			},
		);

		it('is refused for its server code when nobody says it is replaced', async () => {
			await expect(buildIsland()).rejects.toThrow(/Forbidden client import/);
		});
	});

	it('builds a browser Page after pruning server-only middleware before resolution', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-client-graph-')));
		const pagesDir = path.join(tempDir, 'pages');
		mkdirSync(pagesDir);
		const entrypoint = path.join(pagesDir, 'entry.ts');
		writeFileSync(path.join(pagesDir, 'auth.server.ts'), 'export const authMiddleware = "server-secret";');
		writeFileSync(path.join(pagesDir, 'eco.ts'), 'export const eco = { page: (options) => options };');
		writeFileSync(
			entrypoint,
			[
				"import { eco } from './eco';",
				"import { authMiddleware } from './auth.server.ts';",
				'export default eco.page({',
				'middleware: [authMiddleware],',
				"cache: 'dynamic',",
				'render: () => "Dashboard",',
				'});',
			].join('\n'),
		);

		try {
			const result = await new RolldownBuildAdapter().build({
				environment: 'browser' as const,
				entrypoints: [entrypoint],
				outdir: path.join(tempDir, 'dist'),
				root: tempDir,
				target: 'browser',
				format: 'esm',
				plugins: [createClientGraphBoundaryPlugin()],
			});
			assertBuildSucceeded(result, 'Build failed');
			const output = readFileSync(result.outputs[0]!.path, 'utf8');
			expect(output).toContain('Dashboard');
			expect(output).not.toContain('server-secret');
			expect(output).not.toContain('authMiddleware');
			expect(output).not.toContain('middleware');
		} finally {
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it('strips node imports and keeps the named imports of ordinary packages', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-client-graph-')));
		const filePath = path.join(tempDir, 'component.tsx');
		writeFileSync(
			filePath,
			[
				"import fs from 'node:fs';",
				"import { createColumnHelper } from '@tanstack/react-table';",
				"import leftPad from 'left-pad';",
				"const dynamicUndeclared = import('left-pad');",
				"const dynamicDeclared = import('@tanstack/react-table');",
				"const requiredUndeclared = require('left-pad');",
				"const dynamicFs = import('node:fs');",
				'export default createColumnHelper;',
			].join('\n'),
			'utf-8',
		);

		try {
			const harness = createPluginTestHarness();
			const transformed = await harness.transformFile(filePath);

			expect(transformed).toBeDefined();
			/** Forbidden dependencies correctly removed */
			expect(transformed).not.toContain("import fs from 'node:fs'");

			/** Safe UI imports are kept for ESBuild to natively treeshake */
			expect(transformed).toContain("import { createColumnHelper } from '@tanstack/react-table';");
			expect(transformed).toContain("import leftPad from 'left-pad';");

			/** dynamic loads */
			expect(transformed).toContain("const dynamicUndeclared = import('left-pad');");
			expect(transformed).toContain("const dynamicDeclared = import('@tanstack/react-table');");

			/**
			 * True forbidden dependencies (like `node:fs`) dynamically imported are stubbed
			 * to prevent hydration crashes if they are unreachable.
			 */
			expect(transformed).toContain('const dynamicFs = Promise.resolve({});');

			/**
			 * require is strictly matched out if it's node.
			 * The plugin strips requires only if they are forbidden.
			 * `leftPad` is allowed, so it is just left alone!
			 */
			expect(transformed).toContain("const requiredUndeclared = require('left-pad');");
		} finally {
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it('keeps relative imports untouched', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-client-graph-')));
		const pagesDir = path.join(tempDir, 'pages');
		mkdirSync(pagesDir);
		const filePath = path.join(pagesDir, 'entry.tsx');
		writeFileSync(filePath, "import { helper } from './helper';\nexport default helper;\n", 'utf-8');

		try {
			const harness = createPluginTestHarness();
			const transformed = await harness.transformFile(filePath);

			expect(transformed).toBeUndefined();
		} finally {
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it('keeps project alias imports untouched', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-client-graph-')));
		const pagesDir = path.join(tempDir, 'pages');
		mkdirSync(pagesDir);
		const filePath = path.join(pagesDir, 'entry.tsx');
		writeFileSync(
			path.join(tempDir, 'tsconfig.json'),
			JSON.stringify({ compilerOptions: { paths: { '@/*': ['./*'] } } }),
		);
		writeFileSync(filePath, "import { Counter } from '@/components/counter';\nexport default Counter;\n", 'utf-8');

		try {
			const harness = createPluginTestHarness({ projectRoot: tempDir });
			const transformed = await harness.transformFile(filePath);

			expect(transformed).toBeUndefined();
		} finally {
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it('fails when a named barrel re-export makes a server module client-reachable', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-client-graph-')));
		const entryPath = path.join(tempDir, 'entry.tsx');
		const barrelPath = path.join(tempDir, 'barrel.ts');

		writeFileSync(
			entryPath,
			["import { db } from './barrel';", 'export default eco.page({', '\trender: () => String(db)', '});'].join(
				'\n',
			),
			'utf-8',
		);
		writeFileSync(
			barrelPath,
			["export { db } from './db.server';", "export { Button } from './button';"].join('\n'),
			'utf-8',
		);

		try {
			const harness = createPluginTestHarness(
				{ absWorkingDir: tempDir, projectRoot: tempDir },
				{ entry: entryPath },
			);
			await harness.transformFile(entryPath);

			await expect(harness.transformFile(barrelPath)).rejects.toThrow(
				"Forbidden client export from './db.server'",
			);
		} finally {
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it('prunes unreachable server-only named re-exports from shared barrels', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-client-graph-')));
		const entryPath = path.join(tempDir, 'entry.tsx');
		const barrelPath = path.join(tempDir, 'barrel.ts');

		writeFileSync(
			entryPath,
			[
				"import { Button } from './barrel';",
				'export default eco.page({',
				'\trender: () => <Button />',
				'});',
			].join('\n'),
			'utf-8',
		);
		writeFileSync(
			barrelPath,
			["export { Button } from './button';", "export { db } from './db.server';"].join('\n'),
			'utf-8',
		);

		try {
			const harness = createPluginTestHarness(
				{ absWorkingDir: tempDir, projectRoot: tempDir },
				{ entry: entryPath },
			);
			await harness.transformFile(entryPath);
			const transformed = await harness.transformFile(barrelPath);

			expect(transformed).toBeDefined();
			expect(transformed).toContain("export { Button } from './button';");
			expect(transformed).not.toContain("export { db } from './db.server';");
		} finally {
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it('strips server-only eco.page options so unreachable middleware imports do not leak into the browser bundle', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-client-graph-')));
		const pagesDir = path.join(tempDir, 'pages');
		mkdirSync(pagesDir);
		const filePath = path.join(pagesDir, 'entry.tsx');
		writeFileSync(
			filePath,
			[
				"import { authMiddleware } from './auth.server';",
				'export default eco.page({',
				"\tcache: 'dynamic',",
				'\tmiddleware: [authMiddleware],',
				"\tmetadata: () => ({ title: 'Dashboard' }),",
				'\trender: () => <div>Dashboard</div>,',
				'});',
			].join('\n'),
			'utf-8',
		);

		try {
			const harness = createPluginTestHarness();
			const transformed = await harness.transformFile(filePath);

			expect(transformed).toBeDefined();
			expect(transformed).not.toContain("import { authMiddleware } from './auth.server';");
			expect(transformed).not.toContain('authMiddleware');
			expect(transformed).not.toContain('cache:');
			expect(transformed).not.toContain('middleware:');
			expect(transformed).not.toContain('metadata:');
			expect(transformed).toContain('render: () => <div>Dashboard</div>');
		} finally {
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it('strips props imports from .server helpers before shipping a page entry to the browser', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-client-graph-')));
		const pagesDir = path.join(tempDir, 'pages');
		mkdirSync(pagesDir);
		const filePath = path.join(pagesDir, 'entry.tsx');

		writeFileSync(
			filePath,
			[
				"import { buildPagesTreeSnapshot } from './tree.server';",
				'export default eco.page({',
				'\tprops: async () => await buildPagesTreeSnapshot(),',
				'\trender: ({ tree }) => <pre>{tree}</pre>,',
				'});',
			].join('\n'),
			'utf-8',
		);

		try {
			const harness = createPluginTestHarness();
			const transformed = await harness.transformFile(filePath);

			expect(transformed).toBeDefined();
			expect(transformed).not.toContain("import { buildPagesTreeSnapshot } from './tree.server';");
			expect(transformed).not.toContain('buildPagesTreeSnapshot');
			expect(transformed).not.toContain('props:');
			expect(transformed).toContain('render: ({ tree }) => <pre>{tree}</pre>');
		} finally {
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it('keeps the browser collection loader while stripping server-only Page options', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-client-graph-')));
		const pagesDir = path.join(tempDir, 'pages');
		mkdirSync(pagesDir);
		const filePath = path.join(pagesDir, 'entry.tsx');

		writeFileSync(
			filePath,
			[
				"import { createLazyCollectionComponents } from '@ecopages/react/lazy-collection-components';",
				"import { loadComponent } from 'ecopages:content/posts/component';",
				"import { getEntryDependencies } from 'ecopages:content/posts/server';",
				'const posts = createLazyCollectionComponents(loadComponent);',
				'export default eco.page({',
				'\tdependencies: async ({ props }) => await getEntryDependencies(props.entry.slug),',
				'\trender: ({ entry }) => { const Content = posts.get(entry.slug); return <Content />; },',
				'});',
			].join('\n'),
			'utf-8',
		);

		try {
			const harness = createPluginTestHarness();
			const transformed = await harness.transformFile(filePath);

			expect(transformed).toContain("import { loadComponent } from 'ecopages:content/posts/component';");
			expect(transformed).not.toContain('ecopages:content/posts/server');
			expect(transformed).not.toContain('dependencies:');
		} finally {
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it('rejects a collection server import reachable from render', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-client-graph-')));
		const pagesDir = path.join(tempDir, 'pages');
		mkdirSync(pagesDir);
		const filePath = path.join(pagesDir, 'entry.tsx');

		writeFileSync(
			filePath,
			[
				"import { getComponent } from 'ecopages:content/posts/server';",
				'export default eco.page({ render: () => getComponent("hello") });',
			].join('\n'),
			'utf-8',
		);

		try {
			const harness = createPluginTestHarness();
			await expect(harness.transformFile(filePath)).rejects.toThrow('Forbidden client import');
		} finally {
			rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it('removes an import only server-only metadata used', async () => {
		const tempDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-client-graph-')));
		const pagesDir = path.join(tempDir, 'pages');
		mkdirSync(pagesDir);
		const filePath = path.join(pagesDir, 'entry.tsx');

		writeFileSync(
			filePath,
			[
				"import { fileSystem } from '@ecopages/file-system';",
				'export default eco.page({',
				"\tmetadata: async () => ({ title: String((await fileSystem.glob(['**/*.tsx'])).length) }),",
				'\trender: () => <div>Metadata only</div>,',
				'});',
			].join('\n'),
			'utf-8',
		);

		try {
			const harness = createPluginTestHarness();
			const transformed = await harness.transformFile(filePath);

			expect(transformed).toBeDefined();
			expect(transformed).not.toContain('@ecopages/file-system');
			expect(transformed).not.toContain('metadata:');
			expect(transformed).toContain('render: () => <div>Metadata only</div>');
		} finally {
			rmSync(tempDir, { recursive: true, force: true });
		}
	});
});

describe('client graph boundary: stripped imports', () => {
	const ECO_STUB = 'export const eco = { page: (options) => options };';

	/**
	 * Builds `entry.tsx` from the given files with the boundary plugin and returns the emitted module path.
	 */
	async function buildBrowserModule(tempDir: string, files: Record<string, string>): Promise<string> {
		writeFileSync(path.join(tempDir, 'eco.ts'), ECO_STUB);
		for (const [name, contents] of Object.entries(files)) writeFileSync(path.join(tempDir, name), contents);
		const result = await new RolldownBuildAdapter().build({
			environment: 'browser',
			entrypoints: [path.join(tempDir, 'entry.tsx')],
			outdir: path.join(tempDir, 'dist'),
			root: tempDir,
			target: 'browser',
			format: 'esm',
			plugins: [createClientGraphBoundaryPlugin()],
		});
		assertBuildSucceeded(result, 'Build failed');
		return result.outputs[0]!.path;
	}

	async function evaluate(outputPath: string): Promise<Record<string, unknown>> {
		return (await import(path.toFileUrl(outputPath).href)) as Record<string, unknown>;
	}

	it('removes a hoisted props helper that uses a server import', () =>
		withTempDir(async (tempDir) => {
			const outputPath = await buildBrowserModule(tempDir, {
				'posts.server.ts': 'export const getPost = async () => "server-secret";',
				'entry.tsx': [
					"import { eco } from './eco';",
					"import { getPost } from './posts.server';",
					'const getProps = async () => ({ post: await getPost() });',
					'export default eco.page({ props: getProps, render: () => "Post" });',
				].join('\n'),
			});
			const output = readFileSync(outputPath, 'utf8');
			expect(output).not.toContain('getPost');
			expect(output).not.toContain('server-secret');
			const page = (await evaluate(outputPath)).default as { render: () => string; props?: unknown };
			expect(page.render()).toBe('Post');
			expect(page.props).toBeUndefined();
		}));

	it('drops a helper export that needs a node built-in when the Page renders another export', () =>
		withTempDir(async (tempDir) => {
			const outputPath = await buildBrowserModule(tempDir, {
				'mixed-utils.ts': [
					"import { readFileSync } from 'node:fs';",
					'export function formatDate(date: Date) { return date.toISOString().slice(0, 4); }',
					"export function dbSecretQuery() { return readFileSync('/etc/passwd', 'utf8'); }",
				].join('\n'),
				'entry.tsx': [
					"import { eco } from './eco';",
					"import { formatDate, dbSecretQuery } from './mixed-utils';",
					'export default eco.page({ render: () => formatDate(new Date(Date.UTC(2026, 0, 1))) });',
				].join('\n'),
			});
			const output = readFileSync(outputPath, 'utf8');
			expect(output).not.toContain('readFileSync');
			expect(output).not.toContain('/etc/passwd');
			expect(((await evaluate(outputPath)).default as { render: () => string }).render()).toBe('2026');
		}));

	it('treats destructured bindings and class member names as local', () =>
		withTempDir(async (tempDir) => {
			const outputPath = await buildBrowserModule(tempDir, {
				'db.server.ts': 'export const db = "server-secret";',
				'entry.tsx': [
					"import { eco } from './eco';",
					"import { db } from './db.server';",
					'export const read = ({ db }: { db: string }) => db;',
					'export const pick = (source: { db: string }) => { const { db } = source; return db; };',
					'export const first = ([db]: string[]) => db;',
					'export class Repo { db() { return "method"; } static db = "field"; }',
					'export const shape = { db: 1 }.db;',
					'export default eco.page({ middleware: [db], render: () => "Page" });',
				].join('\n'),
			});
			const module = await evaluate(outputPath);
			expect((module.read as (value: { db: string }) => string)({ db: 'a' })).toBe('a');
			expect((module.pick as (value: { db: string }) => string)({ db: 'b' })).toBe('b');
			expect((module.first as (value: string[]) => string)(['c'])).toBe('c');
			expect(new (module.Repo as new () => { db: () => string })().db()).toBe('method');
			expect(module.shape).toBe(1);
		}));

	it.each([
		['an as expression', 'export const guard = authMiddleware as unknown;', 2, 22],
		['a satisfies expression', 'export const guard = [authMiddleware] satisfies unknown[];', 2, 23],
		['a JSX element name', 'export const guard = () => <authMiddleware.Provider />;', 2, 29],
		[
			'a name shadowed elsewhere in the module',
			'export const guard = authMiddleware;\nconst wrap = (authMiddleware: unknown) => authMiddleware;',
			2,
			22,
		],
	])('fails the build when a stripped import is used in %s', (_case, usage, line, column) =>
		withTempDir(async (tempDir) => {
			await expect(
				buildBrowserModule(tempDir, {
					'auth.server.ts': 'export const authMiddleware = "server-secret";',
					'entry.tsx': [
						"import { authMiddleware } from './auth.server';",
						usage,
						'export default { render: () => "Page", guard };',
					].join('\n'),
				}),
			).rejects.toThrow(
				`'authMiddleware' (imported from './auth.server') is used at ${path.join(tempDir, 'entry.tsx')}:${line}:${column}`,
			);
		}),
	);

	it('fails the build when a JSX component imported from a server module is rendered outside render', () =>
		withTempDir(async (tempDir) => {
			await expect(
				buildBrowserModule(tempDir, {
					'secret.server.tsx': 'export const Secret = () => "server-secret";',
					'entry.tsx': [
						"import { Secret } from './secret.server';",
						'export const Widget = () => <Secret />;',
						'export default { render: () => "Page", Widget };',
					].join('\n'),
				}),
			).rejects.toThrow(
				`'Secret' (imported from './secret.server') is used at ${path.join(tempDir, 'entry.tsx')}:2:30`,
			);
		}));

	it('removes a node built-in used only by a server-only Page option', () =>
		withTempDir(async (tempDir) => {
			const outputPath = await buildBrowserModule(tempDir, {
				'entry.tsx': [
					"import { eco } from './eco';",
					"import fs from 'node:fs';",
					'const title = fs.existsSync("title.txt") ? "file" : "default";',
					'export default eco.page({ metadata: () => ({ title }), render: () => "Page" });',
				].join('\n'),
			});
			expect(readFileSync(outputPath, 'utf8')).not.toContain('existsSync');
			expect(((await evaluate(outputPath)).default as { render: () => string }).render()).toBe('Page');
		}));

	it('fails the build when a stripped node built-in is still used', () =>
		withTempDir(async (tempDir) => {
			await expect(
				buildBrowserModule(tempDir, {
					'entry.tsx': ["import fs from 'node:fs';", 'export default String(!!fs);'].join('\n'),
				}),
			).rejects.toThrow(`'fs' (imported from 'node:fs') is used at ${path.join(tempDir, 'entry.tsx')}:2:25`);
		}));

	it('removes a content collection server import used only by paths', () =>
		withTempDir(async (tempDir) => {
			const outputPath = await buildBrowserModule(tempDir, {
				'entry.tsx': [
					"import { eco } from './eco';",
					"import { entries } from 'ecopages:content/posts/server';",
					'const slugs = entries.map((entry) => ({ params: { slug: entry.slug } }));',
					'export default eco.page({ paths: async () => slugs, render: () => "Post" });',
				].join('\n'),
			});
			expect(((await evaluate(outputPath)).default as { render: () => string }).render()).toBe('Post');
		}));

	it('fails the build when a content collection server import is still used', () =>
		withTempDir(async (tempDir) => {
			await expect(
				buildBrowserModule(tempDir, {
					'entry.tsx': [
						"import { entries } from 'ecopages:content/posts/server';",
						'export const count = entries.length;',
						'export default { render: () => "Post", count };',
					].join('\n'),
				}),
			).rejects.toThrow(
				`'entries' (imported from 'ecopages:content/posts/server') is used at ${path.join(tempDir, 'entry.tsx')}:2:22`,
			);
		}));
});

describe('client graph boundary: one plan per build', () => {
	/**
	 * Builds two React islands that share `shared.ts`, holding back the load of `delayed` until `shared.ts`
	 * starts loading, so the other island's requests reach `shared.ts` first.
	 */
	async function buildWithLoadOrder(tempDir: string, delayed: 'island-a' | 'island-b') {
		const islandA = path.join(tempDir, 'island-a.tsx');
		const islandB = path.join(tempDir, 'island-b.tsx');
		const sharedLoading = Promise.withResolvers<void>();
		const loadOrder: EcoBuildPlugin = {
			name: 'load-order',
			setup(build) {
				build.onLoad({ filter: /shared\.ts$/ }, () => {
					sharedLoading.resolve();
					return undefined;
				});
				build.onLoad({ filter: new RegExp(`${delayed}\\.tsx$`) }, async () => {
					await sharedLoading.promise;
					return undefined;
				});
			},
		};
		const groupedEntrypointFiles = [islandA, islandB];
		const result = await new RolldownBuildAdapter().build({
			environment: 'browser',
			entrypoints: { islandA, islandB },
			outdir: path.join(tempDir, 'dist'),
			root: tempDir,
			target: 'browser',
			format: 'esm',
			splitting: true,
			writeToDisk: false,
			plugins: [
				loadOrder,
				...groupedEntrypointFiles.map((entrypointFile) =>
					createClientGraphBoundaryPlugin({
						absWorkingDir: tempDir,
						projectRoot: tempDir,
						entrypoint: keyed(entrypointFile),
						groupedEntrypoints: groupedEntrypointFiles.map(keyed),
					}),
				),
			],
		});
		if (!result.success) return { error: result.logs.map((log) => log.message).join('\n') };
		return {
			outputs: result.outputs
				.map((output) => [output.path, String(output.content)])
				.sort(([left], [right]) => left!.localeCompare(right!)),
		};
	}

	function writeIslands(tempDir: string, shared: string[]) {
		writeFileSync(path.join(tempDir, 'secret.server.ts'), 'export const secret = "server-secret";');
		writeFileSync(path.join(tempDir, 'shared.ts'), shared.join('\n'));
		writeFileSync(path.join(tempDir, 'island-a.tsx'), "import { a } from './shared';\nexport default () => a();");
		writeFileSync(path.join(tempDir, 'island-b.tsx'), "import { b } from './shared';\nexport default () => b();");
	}

	it('emits the same bytes in either load order when the build succeeds', () =>
		withTempDir(async (tempDir) => {
			writeIslands(tempDir, [
				"import { secret } from './secret.server';",
				"export const a = () => 'from-a';",
				"export const b = () => 'from-b';",
				'export const leak = () => secret;',
			]);

			const first = await buildWithLoadOrder(tempDir, 'island-b');
			const second = await buildWithLoadOrder(tempDir, 'island-a');

			expect(first.error).toBeUndefined();
			expect(second).toEqual(first);
			const code = first.outputs!.map(([, content]) => content).join('\n');
			expect(code).toContain('from-a');
			expect(code).toContain('from-b');
			expect(code).not.toContain('server-secret');
		}));

	it('rejects an export another island needs from a server module in either load order', () =>
		withTempDir(async (tempDir) => {
			writeIslands(tempDir, [
				"import { secret } from './secret.server';",
				"export const a = () => 'from-a';",
				'export const b = () => secret;',
			]);

			const first = await buildWithLoadOrder(tempDir, 'island-b');
			const second = await buildWithLoadOrder(tempDir, 'island-a');

			expect(first.error).toContain("Forbidden client import './secret.server'");
			expect(second).toEqual(first);
		}));

	it('requests nothing from a module that only a stripped server-only Page option imports', () =>
		withTempDir(async (tempDir) => {
			mkdirSync(path.join(tempDir, 'pages'));
			const entry = path.join(tempDir, 'pages', 'entry.tsx');
			writeFileSync(
				entry,
				[
					"import { load } from './loader';",
					"import { x } from './helper';",
					'export default eco.page({',
					'\tprops: async () => ({ value: await load() }),',
					'\trender: () => x(),',
					'});',
				].join('\n'),
			);
			writeFileSync(
				path.join(tempDir, 'pages', 'loader.ts'),
				"import { serverFn } from './helper';\nexport const load = () => serverFn();",
			);
			writeFileSync(
				path.join(tempDir, 'pages', 'helper.ts'),
				"import { secret } from './secret.server';\nexport const x = () => 'from-x';\nexport const serverFn = () => secret;",
			);
			writeFileSync(path.join(tempDir, 'pages', 'secret.server.ts'), "export const secret = 'server-secret';");

			const result = await new RolldownBuildAdapter().build({
				environment: 'browser',
				entrypoints: [entry],
				outdir: path.join(tempDir, 'dist'),
				root: tempDir,
				target: 'browser',
				format: 'esm',
				writeToDisk: false,
				plugins: [
					createClientGraphBoundaryPlugin({
						absWorkingDir: tempDir,
						projectRoot: tempDir,
						entrypoint: keyed(entry),
						groupedEntrypoints: [entry].map(keyed),
					}),
				],
			});

			assertBuildSucceeded(result, 'Build failed');
			const code = result.outputs.map((output) => String(output.content)).join('\n');
			expect(code).toContain('from-x');
			expect(code).not.toContain('server-secret');
		}));

	it('passes requests on from a workspace package imported by name to an app module it shares', () =>
		withTempDir(async (tempDir) => {
			const app = path.join(tempDir, 'app');
			const kit = path.join(tempDir, 'packages', 'kit');
			mkdirSync(path.join(app, 'src'), { recursive: true });
			mkdirSync(path.join(app, 'node_modules', '@ws'), { recursive: true });
			mkdirSync(kit, { recursive: true });
			symlinkSync(kit, path.join(app, 'node_modules', '@ws', 'kit'), 'dir');
			writeFileSync(path.join(kit, 'package.json'), JSON.stringify({ name: '@ws/kit', main: 'index.ts' }));
			writeFileSync(
				path.join(kit, 'index.ts'),
				"import { y } from '../../app/src/shared';\nexport const useKit = () => y();",
			);
			writeFileSync(path.join(app, 'src', 'secret.server.ts'), "export const secret = 'server-secret';");
			writeFileSync(
				path.join(app, 'src', 'shared.ts'),
				[
					"import { secret } from './secret.server';",
					"export const x = () => 'from-x';",
					'export const y = () => secret;',
				].join('\n'),
			);
			const island = path.join(app, 'src', 'island.tsx');
			writeFileSync(
				island,
				[
					"import { x } from './shared';",
					"import { useKit } from '@ws/kit';",
					'export default () => x() + useKit();',
				].join('\n'),
			);

			const result = await new RolldownBuildAdapter()
				.build({
					environment: 'browser',
					entrypoints: { island },
					outdir: path.join(app, 'dist'),
					root: app,
					target: 'browser',
					format: 'esm',
					writeToDisk: false,
					plugins: [
						createClientGraphBoundaryPlugin({
							absWorkingDir: app,
							projectRoot: app,
							entrypoint: keyed(island),
							groupedEntrypoints: [island].map(keyed),
						}),
					],
				})
				.catch((error: unknown) => ({ success: false as const, logs: [{ message: String(error) }] }));

			expect(result.success).toBe(false);
			expect(result.success ? '' : result.logs.map((log) => log.message).join('\n')).toContain(
				"Forbidden client import './secret.server'",
			);
		}));

	it('registers one handler for every boundary instance of a build', async () => {
		const registrations: OnLoadRegistration[] = [];
		const builder: EcoBuildPluginBuilder = {
			entrypoints: { a: '/app/a.tsx', b: '/app/b.tsx' },
			onResolve: () => {},
			onLoad: (options, callback) => registrations.push({ options, callback }),
			module: () => {},
			transform: () => {},
			onEnd: () => {},
			addWatchFile: () => {},
			resolve: async () => undefined,
		};
		for (const entrypointFile of ['/app/a.tsx', '/app/b.tsx']) {
			await createClientGraphBoundaryPlugin({
				absWorkingDir: '/app',
				entrypoint: keyed(entrypointFile),
				groupedEntrypoints: ['/app/a.tsx', '/app/b.tsx'].map(keyed),
			}).setup(builder);
		}

		expect(registrations).toHaveLength(1);
		expect(registrations[0]!.options.exclude?.test('/app/node_modules/react/index.js')).toBe(true);
	});

	it('declares a file it inlines as a dependency of the entries that hold the module', () =>
		withTempDir(async (tempDir) => {
			const entrypoint = path.join(tempDir, 'entry.tsx');
			const greeting = path.join(tempDir, 'greeting.txt');
			writeFileSync(greeting, 'hello');
			writeFileSync(
				path.join(tempDir, 'copy.ts'),
				"export const copy = fs.readFileSync(path.resolve('greeting.txt'), 'utf8');",
			);
			writeFileSync(entrypoint, "import { copy } from './copy';\nexport default () => copy;");

			const result = await new RolldownBuildAdapter().build({
				environment: 'browser',
				entrypoints: [entrypoint],
				outdir: path.join(tempDir, 'dist'),
				root: tempDir,
				target: 'browser',
				format: 'esm',
				writeToDisk: false,
				plugins: [createClientGraphBoundaryPlugin({ absWorkingDir: tempDir, projectRoot: tempDir })],
			});

			assertBuildSucceeded(result, 'Build failed');
			expect(String(result.outputs[0]!.content)).toContain('hello');
			expect(result.dependencyGraph.entrypoints[entrypoint]).toContain(greeting);
		}));

	it('names its entries in its cache key by source key, so a start that cannot locate an entry has the build key', () => {
		const sourceKey = 'package:@acme/ui@1.0.0/src/shell.tsx';
		const built = createClientGraphBoundaryPlugin({
			projectRoot: '/workspace/apps/site',
			absWorkingDir: '/workspace/apps/site',
			entrypoint: { sourceKey, filepath: '/workspace/packages/ui/src/shell.tsx' },
			groupedEntrypoints: [{ sourceKey, filepath: '/workspace/packages/ui/src/shell.tsx' }],
		});
		const started = createClientGraphBoundaryPlugin({
			projectRoot: '/deploy/a/b/site',
			absWorkingDir: '/deploy/a/b/site',
			entrypoint: { sourceKey },
			groupedEntrypoints: [{ sourceKey }],
		});

		expect(built.cacheKey).toContain(sourceKey);
		expect(started.cacheKey).toBe(built.cacheKey);
	});
});
