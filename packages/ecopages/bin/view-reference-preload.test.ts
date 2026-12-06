import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it } from 'vitest';
import { createLaunchPlan } from './launch-plan.js';

const tsxLoader = import.meta.resolve('tsx/esm');
const viewReferencePreload = import.meta.resolve('./view-reference-preload.js');
const viewReferencePreloadPath = path.fromFileUrl(viewReferencePreload);

/** The source of a defined Integration, `name`, that owns `extension` and renders nothing. */
function integrationSource(name: string, extension: string): string {
	return [
		`defineIntegration({ module: 'test:${name}', createServeIntegration: () => defineServeIntegration({`,
		`name: '${name}', extensions: ['${extension}'], renderer: () => ({}),`,
		'acceptsParams: true, bundlesPageDependencies: false, integrationDependencies: [] }) })',
	].join(' ');
}

/** An app config whose one Integration, `name`, owns `extension`. */
function appConfigSource(name: string, extension: string): string {
	return [
		"import { defineServeIntegration } from '@ecopages/core/integration';",
		"import { defineIntegration } from '@ecopages/core/integration/build';",
		`const owner = ${integrationSource(name, extension)};`,
		'export default { integrations: [owner()] };',
	].join('\n');
}

/** An app folder with `@ecopages/core` linked and `files` written, relative to it. */
function writeLinkedApp(prefix: string, files: Record<string, string>): string {
	const rootDir = path.fromNative(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix))));
	const repoRoot = path.fromFileUrl(new URL('../../..', import.meta.url));
	fs.mkdirSync(path.join(rootDir, 'node_modules/@ecopages'), { recursive: true });
	fs.symlinkSync(path.join(repoRoot, 'packages/core'), path.join(rootDir, 'node_modules/@ecopages/core'), 'dir');
	for (const [relativePath, source] of Object.entries(files)) {
		fs.mkdirSync(path.dirname(path.join(rootDir, relativePath)), { recursive: true });
		fs.writeFileSync(path.join(rootDir, relativePath), source, 'utf8');
	}
	return rootDir;
}

/**
 * Launches `entry.ts` of `rootDir` as `ecopages preview` launches it on Bun, with `flags` after `bun run`, and answers
 * its output once a line holds `expected`, or once it exits or `timeoutMs` passes.
 *
 * @remarks
 * The launch may keep running, under `--watch` for one, so it runs in a process group of its own, which is ended once
 * the answer is known, and the answer waits for it to exit. A signal to a group does not exist on Windows, where
 * `taskkill /T` ends the tree instead.
 */
async function launchOnBun(
	rootDir: string,
	options: { flags?: string[]; env?: Record<string, string>; expected: string; timeoutMs: number },
): Promise<string> {
	const previousCwd = path.cwd();
	process.chdir(rootDir);
	let plan: Awaited<ReturnType<typeof createLaunchPlan>>;
	try {
		plan = await createLaunchPlan([], { runtime: 'bun' }, 'entry.ts', 'preview');
	} finally {
		process.chdir(previousCwd);
	}
	const [run, ...rest] = plan.commandArgs;
	const child = spawn(plan.command, [run!, ...(options.flags ?? []), ...rest], {
		cwd: rootDir,
		env: { ...plan.env, ...options.env },
		detached: true,
	});
	let output = '';
	try {
		return await new Promise<string>((resolve) => {
			const timer = setTimeout(() => resolve(`${output}\n[timed out]`), options.timeoutMs);
			const read = (chunk: Buffer) => {
				output += chunk.toString();
				if (output.includes(options.expected)) {
					clearTimeout(timer);
					resolve(output);
				}
			};
			child.stdout.on('data', read);
			child.stderr.on('data', read);
			child.on('exit', () => {
				clearTimeout(timer);
				resolve(output);
			});
		});
	} finally {
		if (child.exitCode === null && child.signalCode === null && child.pid !== undefined) {
			const exited = once(child, 'exit');
			if (process.platform === 'win32') {
				spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
			} else {
				try {
					process.kill(-child.pid, 'SIGKILL');
				} catch {
					/* the group already ended */
				}
			}
			await exited;
		}
	}
}

describe('view-reference preload', () => {
	const roots: string[] = [];

	afterEach(() => {
		for (const root of roots.splice(0)) {
			fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
		}
	});

	it.each(['node', 'bun'] as const)(
		'keeps the server entry, an eco.page default a module imports, as a real module when an Integration owns .ts (%s)',
		async (runtime) => {
			const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'imported-view-entry-preload-')));
			roots.push(rootDir);
			const repoRoot = path.fromFileUrl(new URL('../../..', import.meta.url));
			fs.mkdirSync(path.join(rootDir, 'node_modules/@ecopages'), { recursive: true });
			fs.symlinkSync(
				path.join(repoRoot, 'packages/core'),
				path.join(rootDir, 'node_modules/@ecopages/core'),
				'dir',
			);
			fs.writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ type: 'module' }));
			fs.writeFileSync(path.join(rootDir, 'eco.config.ts'), appConfigSource('string', '.ts'), 'utf8');
			fs.writeFileSync(
				path.join(rootDir, 'entry.ts'),
				[
					"import view from './view.ts';",
					"import './uses-entry.ts';",
					'const eco = { page: (options) => options };',
					'console.log("entry-ran");',
					"console.log(JSON.stringify({ isRef: view?.[Symbol.for('ecopages.view-reference')] === true }));",
					'export default eco.page({});',
				].join('\n'),
				'utf8',
			);
			fs.writeFileSync(
				path.join(rootDir, 'uses-entry.ts'),
				"import './entry.ts';\nexport const usesEntry = true;\n",
			);
			fs.writeFileSync(
				path.join(rootDir, 'view.ts'),
				'throw new Error("the view source must not run");\nexport default eco.page({});\n',
				'utf8',
			);

			const previousCwd = path.cwd();
			process.chdir(rootDir);
			try {
				const plan = await createLaunchPlan([], { runtime }, 'entry.ts', 'preview');
				const result = spawnSync(plan.command, plan.commandArgs, {
					cwd: rootDir,
					encoding: 'utf8',
					env: plan.env,
				});

				expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
				expect(result.stdout).toContain('entry-ran');
				expect(result.stdout).toContain('"isRef":true');
			} finally {
				process.chdir(previousCwd);
			}
		},
	);

	it.each(['node', 'bun'] as const)(
		'turns an Integration-owned import into a view reference without evaluating the file (%s)',
		async (runtime) => {
			const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'imported-view-preload-')));
			roots.push(rootDir);
			const repoRoot = path.fromFileUrl(new URL('../../..', import.meta.url));
			fs.mkdirSync(path.join(rootDir, 'node_modules/@ecopages'), { recursive: true });
			fs.symlinkSync(
				path.join(repoRoot, 'packages/core'),
				path.join(rootDir, 'node_modules/@ecopages/core'),
				'dir',
			);
			fs.writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ type: 'module' }));
			const viewPath = path.join(rootDir, 'view.kita.tsx');
			fs.writeFileSync(path.join(rootDir, 'eco.config.ts'), appConfigSource('kitajs', '.kita.tsx'), 'utf8');
			fs.writeFileSync(
				viewPath,
				'throw new Error("the view source must not run");\nexport default eco.page({});\n',
				'utf8',
			);
			fs.writeFileSync(
				path.join(rootDir, 'entry.ts'),
				[
					"import view from './view.kita.tsx';",
					"const isRef = view?.[Symbol.for('ecopages.view-reference')] === true;",
					'console.log(JSON.stringify({ isRef, filePath: view.filePath }));',
				].join('\n'),
				'utf8',
			);

			const previousCwd = path.cwd();
			process.chdir(rootDir);
			try {
				const plan = await createLaunchPlan([], { runtime }, 'entry.ts', 'preview');
				const result = spawnSync(plan.command, plan.commandArgs, {
					cwd: rootDir,
					encoding: 'utf8',
					env: plan.env,
				});

				expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
				const payload = JSON.parse(result.stdout.trim()) as { isRef: boolean; filePath: string };
				expect(payload.isRef).toBe(true);
				expect(payload.filePath).toBe(path.fromNative(fs.realpathSync(viewPath)));
				if (runtime === 'node') {
					expect(plan.commandArgs).toContain(viewReferencePreload);
					expect(plan.commandArgs).toContain(tsxLoader);
				} else {
					expect(plan.commandArgs).toEqual(['run', '--preload', viewReferencePreloadPath, 'entry.ts']);
				}
			} finally {
				process.chdir(previousCwd);
			}
		},
	);

	/** Runs `entry.ts` through the preload in an app whose one Integration owns `.tsx`, and returns its parsed output. */
	/**
	 * @param options.nodeImportsFirst - Files Node imports before the preloads, so the load hooks they register run
	 * after the preload's.
	 */
	async function runTsxEntry(
		runtime: 'node' | 'bun',
		files: Record<string, string>,
		options: { config?: string; nodeImportsFirst?: string[] } = {},
	): Promise<unknown> {
		const rootDir = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'imported-view-exports-preload-')));
		roots.push(rootDir);
		const repoRoot = path.fromFileUrl(new URL('../../..', import.meta.url));
		fs.mkdirSync(path.join(rootDir, 'node_modules/@ecopages'), { recursive: true });
		fs.symlinkSync(path.join(repoRoot, 'packages/core'), path.join(rootDir, 'node_modules/@ecopages/core'), 'dir');
		const appFiles: Record<string, string> = {
			'package.json': JSON.stringify({ type: 'module' }),
			'eco.config.ts': options.config ?? appConfigSource('jsx', '.tsx'),
			...files,
		};
		for (const [relativePath, source] of Object.entries(appFiles)) {
			fs.mkdirSync(path.dirname(path.join(rootDir, relativePath)), { recursive: true });
			fs.writeFileSync(path.join(rootDir, relativePath), source, 'utf8');
		}

		const previousCwd = path.cwd();
		process.chdir(rootDir);
		try {
			const plan = await createLaunchPlan([], { runtime }, 'entry.ts', 'preview');
			const firstImports = (options.nodeImportsFirst ?? []).flatMap((file) => [
				'--import',
				path.toFileUrl(path.join(rootDir, file)).href,
			]);
			const commandArgs = runtime === 'node' ? [...firstImports, ...plan.commandArgs] : plan.commandArgs;
			const result = spawnSync(plan.command, commandArgs, { cwd: rootDir, encoding: 'utf8', env: plan.env });
			expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
			return JSON.parse(result.stdout.trim());
		} finally {
			process.chdir(previousCwd);
		}
	}

	const SEARCH_ICON_SOURCE = [
		'export type SearchIconProps = { label: string };',
		'export function SearchIcon({ label }: SearchIconProps) {',
		'\treturn `icon:${label}`;',
		'}',
	].join('\n');

	describe.each(['./search-icon', './search-icon.tsx'])('a barrel that imports %s', (specifier) => {
		it.each(['node', 'bun'] as const)(
			'keeps the export of the plain .tsx component it re-exports (%s)',
			async (runtime) => {
				const output = await runTsxEntry(runtime, {
					'search/search-icon.tsx': SEARCH_ICON_SOURCE,
					'search/index.ts': `export { SearchIcon, type SearchIconProps } from '${specifier}';\n`,
					'entry.ts': [
						"import { SearchIcon } from './search/index.ts';",
						"console.log(JSON.stringify({ icon: SearchIcon({ label: 'find' }) }));",
					].join('\n'),
				});

				expect(output).toEqual({ icon: 'icon:find' });
			},
		);
	});

	it.each(['node', 'bun'] as const)(
		'loads a default-exported plain component as itself, by its file and through a barrel (%s)',
		async (runtime) => {
			const output = await runTsxEntry(runtime, {
				'ui/button.tsx':
					'export default function Button({ label }: { label: string }) { return `button:${label}`; }\n',
				'ui/index.ts': "export { default as Button } from './button.tsx';\n",
				'entry.ts': [
					"import ButtonFile from './ui/button.tsx';",
					"import { Button } from './ui/index.ts';",
					"console.log(JSON.stringify({ file: ButtonFile({ label: 'a' }), barrel: Button({ label: 'b' }) }));",
				].join('\n'),
			});

			expect(output).toEqual({ file: 'button:a', barrel: 'button:b' });
		},
	);

	it.each(['node', 'bun'] as const)('loads a CommonJS module of a view extension as itself (%s)', async (runtime) => {
		const output = await runTsxEntry(runtime, {
			'legacy/package.json': JSON.stringify({ type: 'commonjs' }),
			'legacy/label.tsx': "exports.label = 'legacy';\nmodule.exports.kind = typeof module;\n",
			'entry.ts': [
				"import legacy, { label } from './legacy/label.tsx';",
				'console.log(JSON.stringify({ label, kind: legacy.kind }));',
			].join('\n'),
		});

		expect(output).toEqual({ label: 'legacy', kind: 'object' });
	});

	it.each(['node', 'bun'] as const)(
		'leaves a plain module of a view extension to the loader the app registers after it (%s)',
		async (runtime) => {
			const appLoader = "export const origin = \\'app-loader\\';";
			const output = await runTsxEntry(
				runtime,
				{
					'app-loader.mjs': [
						"import { registerHooks } from 'node:module';",
						'registerHooks({',
						'\tload(url, context, nextLoad) {',
						"\t\tif (!url.endsWith('widget.tsx')) return nextLoad(url, context);",
						`\t\treturn { format: 'module', source: '${appLoader}', shortCircuit: true };`,
						'\t},',
						'});',
					].join('\n'),
					'ui/widget.tsx': "export const origin = 'source';\n",
					'entry.ts': [
						...(runtime === 'bun'
							? [
									'Bun.plugin({',
									"\tname: 'app-loader',",
									'\tsetup(builder) {',
									`\t\tbuilder.onLoad({ filter: /widget\\.tsx$/ }, () => ({ contents: '${appLoader}', loader: 'js' }));`,
									'\t},',
									'});',
								]
							: []),
						"const { origin } = await import('./ui/widget.tsx');",
						'console.log(JSON.stringify({ origin }));',
					].join('\n'),
				},
				{ nodeImportsFirst: ['app-loader.mjs'] },
			);

			expect(output).toEqual({ origin: 'app-loader' });
		},
	);

	it.each(['node', 'bun'] as const)(
		'scans a graph that imports a Processor module without writing to the app work folder (%s)',
		async (runtime) => {
			const config = [
				"import { defineServeIntegration } from '@ecopages/core/integration';",
				"import { defineIntegration } from '@ecopages/core/integration/build';",
				"import { Processor } from '@ecopages/core/processor';",
				"import fs from 'node:fs';",
				"import path from 'node:path';",
				'class DataProcessor extends Processor {',
				'\tasync setup() {}',
				'\tplugins() {',
				'\t\tconst processor = this;',
				'\t\treturn [{',
				"\t\t\tname: 'fixture-data',",
				'\t\t\tsetup(build) {',
				'\t\t\t\tbuild.onResolve({ filter: /^ecopages:fixture-data$/ }, () => {',
				"\t\t\t\t\tif (!processor.context) throw new Error('Fixture processor requires context to be set');",
				"\t\t\t\t\tconst file = path.join(processor.context.cache, 'data.ts');",
				'\t\t\t\t\tfs.mkdirSync(path.dirname(file), { recursive: true });',
				"\t\t\t\t\tfs.writeFileSync(file, 'export const data = 1;\\n');",
				'\t\t\t\t\treturn { path: file };',
				'\t\t\t\t});',
				'\t\t\t},',
				'\t\t}];',
				'\t}',
				'}',
				`const owner = ${integrationSource('jsx', '.tsx')};`,
				"export default { integrations: [owner()], processors: [new DataProcessor({ name: 'fixture-data' })] };",
			].join('\n');
			const output = (await runTsxEntry(
				runtime,
				{
					'views/post.tsx':
						'throw new Error("the view source must not run");\nexport default eco.page({});\n',
					'entry.ts': [
						"import fs from 'node:fs';",
						"import view from './views/post.tsx';",
						"export const loadData = () => import('ecopages:fixture-data');",
						"const isRef = view?.[Symbol.for('ecopages.view-reference')] === true;",
						"console.log(JSON.stringify({ isRef, workDirWritten: fs.existsSync('.eco') }));",
					].join('\n'),
				},
				{ config },
			)) as { isRef: boolean; workDirWritten: boolean };

			expect(output).toEqual({ isRef: true, workDirWritten: false });
		},
	);

	it('scans the entry graph of a Bun launch with its resolution flags, arguments, main module and Processor context', async () => {
		const rootDir = path.fromNative(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'entry-view-scan-'))));
		roots.push(rootDir);
		const repoRoot = path.fromFileUrl(new URL('../../..', import.meta.url));
		fs.mkdirSync(path.join(rootDir, 'node_modules/@ecopages'), { recursive: true });
		fs.symlinkSync(path.join(repoRoot, 'packages/core'), path.join(rootDir, 'node_modules/@ecopages/core'), 'dir');
		const files: Record<string, string> = {
			'package.json': JSON.stringify({ type: 'module', dependencies: { 'cond-views': '1.0.0' } }),
			'node_modules/cond-views/package.json': JSON.stringify({
				name: 'cond-views',
				version: '1.0.0',
				type: 'module',
				exports: { './card': { 'edge-light': './card.tsx', default: './card.js' } },
			}),
			'node_modules/cond-views/card.tsx':
				'throw new Error("the view source must not run");\nexport default eco.page({});\n',
			'node_modules/cond-views/card.js': 'export default {};\n',
			'eco.config.ts': [
				"import { defineServeIntegration } from '@ecopages/core/integration';",
				"import { defineIntegration } from '@ecopages/core/integration/build';",
				"import { Processor } from '@ecopages/core/processor';",
				"import fs from 'node:fs';",
				"import path from 'node:path';",
				'class DataProcessor extends Processor {',
				'\tasync setup() {}',
				'\tplugins() {',
				'\t\tconst processor = this;',
				"\t\treturn [{ name: 'fixture-data', setup(build) {",
				'\t\t\tbuild.onResolve({ filter: /^ecopages:fixture-data$/ }, () => {',
				"\t\t\t\tif (!processor.context) throw new Error('Fixture processor requires context to be set');",
				"\t\t\t\tconst file = path.join(processor.context.cache, 'data.ts');",
				'\t\t\t\tfs.mkdirSync(path.dirname(file), { recursive: true });',
				"\t\t\t\tfs.writeFileSync(file, 'export const data = 1;\\n');",
				'\t\t\t\treturn { path: file };',
				'\t\t\t});',
				'\t\t} }];',
				'\t}',
				'}',
				`const owner = ${integrationSource('jsx', '.tsx')};`,
				"const launched = process.argv.includes('--with-views') && Bun.main === path.resolve('entry.ts');",
				'const integrations = launched ? [owner()] : [];',
				"export default { integrations, processors: [new DataProcessor({ name: 'fixture-data' })] };",
			].join('\n'),
			'entry.ts': [
				"import card from 'cond-views/card';",
				"export const loadData = () => import('ecopages:fixture-data');",
				"console.log(JSON.stringify({ isRef: card?.[Symbol.for('ecopages.view-reference')] === true }));",
			].join('\n'),
		};
		for (const [relativePath, source] of Object.entries(files)) {
			fs.mkdirSync(path.dirname(path.join(rootDir, relativePath)), { recursive: true });
			fs.writeFileSync(path.join(rootDir, relativePath), source, 'utf8');
		}

		const previousCwd = path.cwd();
		process.chdir(rootDir);
		try {
			const plan = await createLaunchPlan(['--with-views'], { runtime: 'bun' }, 'entry.ts', 'preview');
			const [run, ...rest] = plan.commandArgs;
			const result = spawnSync(plan.command, [run!, '--conditions=edge-light', ...rest], {
				cwd: rootDir,
				encoding: 'utf8',
				env: plan.env,
			});

			expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
			expect(result.stdout).toContain('{"isRef":true}');
		} finally {
			process.chdir(previousCwd);
		}
	});

	it('scans the entry graph of a Bun launch with its --tsconfig-override, so the config loads through its aliases', async () => {
		const rootDir = writeLinkedApp('entry-view-scan-tsconfig-', {
			'package.json': JSON.stringify({ type: 'module' }),
			'tsconfig.app.json': JSON.stringify({
				compilerOptions: {
					allowImportingTsExtensions: true,
					baseUrl: '.',
					paths: { '@cfg/*': ['./config/*'] },
				},
			}),
			'config/owner.ts': [
				"import { defineServeIntegration } from '@ecopages/core/integration';",
				"import { defineIntegration } from '@ecopages/core/integration/build';",
				`export const owner = ${integrationSource('jsx', '.tsx')};`,
			].join('\n'),
			'eco.config.ts': "import { owner } from '@cfg/owner.ts';\nexport default { integrations: [owner()] };\n",
			'views/card.tsx': 'throw new Error("the view source must not run");\nexport default eco.page({});\n',
			'entry.ts': [
				"import card from './views/card.tsx';",
				"console.log(JSON.stringify({ isRef: card?.[Symbol.for('ecopages.view-reference')] === true }));",
			].join('\n'),
		});
		roots.push(rootDir);

		const output = await launchOnBun(rootDir, {
			flags: ['--tsconfig-override=tsconfig.app.json'],
			expected: '{"isRef":true}',
			timeoutMs: 60_000,
		});

		expect(output).toContain('{"isRef":true}');
	});

	it('finds a view the entry imports through an alias only its --tsconfig-override defines', async () => {
		const rootDir = writeLinkedApp('entry-view-scan-tsconfig-alias-', {
			'package.json': JSON.stringify({ type: 'module' }),
			'tsconfig.json': JSON.stringify({ compilerOptions: { allowImportingTsExtensions: true } }),
			'tsconfig.app.json': JSON.stringify({
				compilerOptions: { allowImportingTsExtensions: true, paths: { '@views/*': ['./views/*'] } },
			}),
			'eco.config.ts': appConfigSource('jsx', '.tsx'),
			'views/card.tsx': 'throw new Error("the view source must not run");\nexport default eco.page({});\n',
			'entry.ts': [
				"import card from '@views/card.tsx';",
				"console.log(JSON.stringify({ isRef: card?.[Symbol.for('ecopages.view-reference')] === true }));",
			].join('\n'),
		});
		roots.push(rootDir);

		const output = await launchOnBun(rootDir, {
			flags: ['--tsconfig-override=tsconfig.app.json'],
			expected: '{"isRef":true}',
			timeoutMs: 60_000,
		});

		expect(output).toContain('{"isRef":true}');
	});

	it('scans the entry graph of a Bun launch without the lifecycle flags BUN_OPTIONS gives', async () => {
		const rootDir = writeLinkedApp('entry-view-scan-bun-options-', {
			'package.json': JSON.stringify({ type: 'module' }),
			'eco.config.ts': [
				"import { defineServeIntegration } from '@ecopages/core/integration';",
				"import { defineIntegration } from '@ecopages/core/integration/build';",
				`const owner = ${integrationSource('jsx', '.tsx')};`,
				'export default { integrations: [owner()] };',
			].join('\n'),
			'card.tsx': 'throw new Error("the view source must not run");\nexport default eco.page({});\n',
			'entry.ts': [
				"import card from './card.tsx';",
				"console.log(JSON.stringify({ isRef: card?.[Symbol.for('ecopages.view-reference')] === true }));",
			].join('\n'),
		});
		roots.push(rootDir);

		const output = await launchOnBun(rootDir, {
			env: { BUN_OPTIONS: '--watch' },
			expected: '{"isRef":true}',
			timeoutMs: 30_000,
		});

		expect(output).toContain('{"isRef":true}');
	}, 60_000);

	it.each(['node', 'bun'] as const)(
		'turns a view a package exports without its extension into a reference to the file (%s)',
		async (runtime) => {
			const output = (await runTsxEntry(runtime, {
				'node_modules/acme-ui/package.json': JSON.stringify({
					name: 'acme-ui',
					version: '1.0.0',
					type: 'module',
					exports: { './post': './post.tsx' },
				}),
				'node_modules/acme-ui/post.tsx':
					'throw new Error("the view source must not run");\nexport default eco.page({});\n',
				'entry.ts': [
					"import view from 'acme-ui/post';",
					"const isRef = view?.[Symbol.for('ecopages.view-reference')] === true;",
					'console.log(JSON.stringify({ isRef, filePath: view.filePath }));',
				].join('\n'),
			})) as { isRef: boolean; filePath: string };

			expect(output.isRef).toBe(true);
			expect(path.basename(output.filePath)).toBe('post.tsx');
		},
	);

	it.each(['node', 'bun'] as const)(
		'turns a view imported through a tsconfig alias into a reference to the file (%s)',
		async (runtime) => {
			const output = (await runTsxEntry(runtime, {
				'tsconfig.json': JSON.stringify({
					compilerOptions: {
						allowImportingTsExtensions: true,
						baseUrl: '.',
						paths: { '@/*': ['./src/*'] },
					},
				}),
				'src/views/post.tsx':
					'throw new Error("the view source must not run");\nexport default eco.page({});\n',
				'entry.ts': [
					"import view from '@/views/post.tsx';",
					"const isRef = view?.[Symbol.for('ecopages.view-reference')] === true;",
					'console.log(JSON.stringify({ isRef, filePath: view.filePath }));',
				].join('\n'),
			})) as { isRef: boolean; filePath: string };

			expect(output.isRef).toBe(true);
			expect(path.basename(output.filePath)).toBe('post.tsx');
			expect(fs.existsSync(output.filePath)).toBe(true);
		},
	);
});
