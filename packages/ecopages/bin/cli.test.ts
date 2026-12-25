import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runCli } from './cli.js';
import * as giget from 'giget';
import * as fs from 'node:fs';
import os from 'node:os';
import * as launchPlan from './launch-plan.js';
import * as childProcess from 'node:child_process';
import { path } from '@ecopages/file-system/path';
import * as prompts from '@clack/prompts';
import {
	ECOPAGES_DEV_RESTART_EXIT_CODE,
	ECOPAGES_DEV_RESTART_REASON_ENV,
	ENTRY_COMMAND_FLAGS,
	resolveDevelopmentRecoveryWatch,
} from '@ecopages/core/cli';
import { fileSystem, type WatchOptions } from '@ecopages/file-system';
import { PassThrough } from 'node:stream';
import { serveDevStartError } from './dev-start-error-server.js';

const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
const cliVersionTag = `v${pkg.version}`;

vi.mock('giget', () => ({
	downloadTemplate: vi.fn(),
}));

vi.mock('@clack/prompts', () => ({
	log: { step: vi.fn() },
	isCancel: vi.fn(() => false),
	cancel: vi.fn(),
	text: vi.fn(),
	select: vi.fn(),
	confirm: vi.fn(),
}));

vi.mock('@ecopages/file-system', async (importOriginal) => {
	const { NodeFileSystem } = await importOriginal<typeof import('@ecopages/file-system')>();
	const fileSystem = new NodeFileSystem();
	return {
		fileSystem: Object.assign(fileSystem, { watch: vi.fn(), exists: vi.fn(fileSystem.exists.bind(fileSystem)) }),
	};
});

vi.mock('@ecopages/core/cli', async (importOriginal) => ({
	...(await importOriginal<typeof import('@ecopages/core/cli')>()),
	resolveDevelopmentRecoveryWatch: vi.fn(),
}));

vi.mock('./launch-plan.js', async (importOriginal) => ({
	isPreviewServeOnly: (await importOriginal<typeof import('./launch-plan.js')>()).isPreviewServeOnly,
	createLaunchPlan: vi.fn(),
	createServerGraphLaunchPlan: vi.fn(),
	resolveEcoConfigFilePath: vi.fn(() => undefined),
}));

vi.mock('node:child_process', async () => {
	const { PassThrough } = await import('node:stream');
	return { spawn: vi.fn(() => ({ on: vi.fn(), stderr: new PassThrough() })) };
});

vi.mock('./dev-start-error-server.js', () => ({
	serveDevStartError: vi.fn(async () => ({ origin: 'http://127.0.0.1:4100', close: vi.fn(async () => {}) })),
}));

const { loggedErrors } = vi.hoisted(() => ({ loggedErrors: [] as unknown[] }));

vi.mock('@ecopages/logger', () => ({
	Logger: class {
		info = vi.fn();
		warn = vi.fn();
		error = vi.fn((message: unknown) => loggedErrors.push(message));
		debug = vi.fn();
	},
}));

/** Matches the folder `init` downloads the project `name` into: a temporary folder beside the target. */
const stagedAs = (name: string) =>
	expect.stringMatching(new RegExp(`^${RegExp.escape(path.cwd())}/\\.${name}-[^/]{6}/${name}$`));

describe('CLI Commands', () => {
	function mockProcessExit() {
		return vi.spyOn(process, 'exit').mockImplementation(((code?: string | number | null) => {
			throw new Error(`process.exit:${code ?? ''}`);
		}) as never);
	}

	const originalCwd = path.cwd();
	const forwardedSignals = ['SIGTERM', 'SIGINT'] as const;
	let signalListenersBefore: Map<string, Set<unknown>>;
	let tempCwd: string;

	beforeEach(() => {
		vi.clearAllMocks();
		loggedErrors.length = 0;
		tempCwd = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-cli-test-')));
		process.chdir(tempCwd);
		signalListenersBefore = new Map(forwardedSignals.map((signal) => [signal, new Set(process.listeners(signal))]));

		vi.mocked(fileSystem.exists).mockImplementation(
			(filePath) => filePath === 'app.ts' || filePath === 'server.ts' || fs.existsSync(filePath),
		);
		vi.mocked(giget.downloadTemplate).mockImplementation(async (_source, options) => {
			const targetDir = String(options?.dir);
			fs.mkdirSync(targetDir, { recursive: true });
			fs.writeFileSync(
				path.join(targetDir, 'package.json'),
				'{"name":"template","dependencies":{"runtime":"workspace:*"},"devDependencies":{"ecopages":"workspace:*"},"peerDependencies":{"peer":"workspace:*"},"optionalDependencies":{"optional":"workspace:*"}}\n',
			);
			return { dir: targetDir, source: String(_source) } as never;
		});
		vi.mocked(launchPlan.createLaunchPlan).mockResolvedValue({
			runtime: 'node',
			command: 'node',
			commandArgs: [],
			envOverrides: {},
			env: {},
		} as never);
		vi.mocked(launchPlan.createServerGraphLaunchPlan).mockReturnValue({
			runtime: 'node',
			command: 'node',
			commandArgs: [],
			envOverrides: {},
			env: {},
		} as never);
		mockProjectWatches();
	});

	afterEach(() => {
		vi.mocked(childProcess.spawn).mockReset();
		vi.mocked(fileSystem.watch).mockReset();
		for (const signal of forwardedSignals) {
			for (const listener of process.listeners(signal)) {
				if (!signalListenersBefore.get(signal)?.has(listener)) process.off(signal, listener);
			}
		}
		process.chdir(originalCwd);
		fs.rmSync(tempCwd, { recursive: true, force: true });
	});

	it('runs init command with default template and repo', async () => {
		await runCli(['init', 'my-new-project']);
		expect(giget.downloadTemplate).toHaveBeenCalledWith(`github:ecopages/ecopages/templates/jsx#${cliVersionTag}`, {
			dir: stagedAs('my-new-project'),
			force: true,
		});
		const generatedManifest = JSON.parse(fs.readFileSync('my-new-project/package.json', 'utf8')) as Record<
			string,
			unknown
		>;
		expect(generatedManifest.name).toBe('my-new-project');
		for (const blockName of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
			expect(Object.values((generatedManifest[blockName] ?? {}) as Record<string, string>)).toEqual([
				pkg.version,
			]);
		}
	});

	it('runs init command with an official template', async () => {
		await runCli(['init', 'my-dir', '--template', 'lit-jsx']);
		expect(giget.downloadTemplate).toHaveBeenCalledWith(
			`github:ecopages/ecopages/templates/lit-jsx#${cliVersionTag}`,
			{
				dir: stagedAs('my-dir'),
				force: true,
			},
		);
	});

	it('runs the interactive init flow when no directory is provided', async () => {
		const originalTtyDescriptor = Object.getOwnPropertyDescriptor(process.stdin, 'isTTY');
		Object.defineProperty(process.stdin, 'isTTY', { configurable: true, value: true });
		vi.mocked(prompts.text)
			.mockResolvedValueOnce('interactive-app' as never)
			.mockResolvedValueOnce('github:custom/template#v1.0.0' as never);
		vi.mocked(prompts.select).mockResolvedValueOnce('react' as never);
		vi.mocked(prompts.confirm).mockResolvedValueOnce(false as never);

		try {
			await runCli(['init']);

			expect(giget.downloadTemplate).toHaveBeenCalledWith(
				`github:ecopages/ecopages/templates/react#${cliVersionTag}`,
				{
					dir: stagedAs('interactive-app'),
					force: true,
				},
			);
		} finally {
			if (originalTtyDescriptor) Object.defineProperty(process.stdin, 'isTTY', originalTtyDescriptor);
			else Reflect.deleteProperty(process.stdin, 'isTTY');
		}
	});

	it('normalizes a GitHub community source without rewriting its dependencies', async () => {
		await runCli(['init', 'remote-app', '--from', 'https://github.com/custom/template/tree/main/site']);

		expect(giget.downloadTemplate).toHaveBeenCalledWith('github:custom/template/site#main', {
			dir: stagedAs('remote-app'),
			force: true,
		});
	});

	it('rejects conflicting template sources and the removed repo option', async () => {
		const exitSpy = mockProcessExit();

		await expect(
			runCli(['init', 'conflict-app', '--template', 'react', '--from', 'github:owner/repo']),
		).rejects.toThrow('process.exit:1');
		await expect(runCli(['init', 'legacy-app', '--repo', 'owner/repo'])).rejects.toThrow('process.exit:1');

		exitSpy.mockRestore();
	});

	it('requires a directory for non-interactive init', async () => {
		const exitSpy = mockProcessExit();

		await expect(runCli(['init', '--no-interactive'])).rejects.toThrow('process.exit:1');

		exitSpy.mockRestore();
	});

	it.each([['failed-app'], ['new-group/failed-app']])(
		'leaves nothing behind when the download into %s fails',
		async (dir) => {
			const exitSpy = mockProcessExit();
			vi.mocked(giget.downloadTemplate).mockImplementationOnce(async (_source, options) => {
				fs.mkdirSync(String(options?.dir), { recursive: true });
				fs.writeFileSync(path.join(String(options?.dir), 'partial.txt'), '');
				throw new Error('download failed');
			});

			await expect(runCli(['init', dir, '--from', 'github:owner/repo'])).rejects.toThrow('process.exit:1');
			expect(fs.readdirSync('.')).toEqual([]);

			exitSpy.mockRestore();
		},
	);

	it('creates the missing folders above the target, and leaves no other', async () => {
		await runCli(['init', 'new-group/my-app']);

		expect(fs.existsSync('new-group/my-app/package.json')).toBe(true);
		expect(fs.readdirSync('.')).toEqual(['new-group']);
		expect(fs.readdirSync('new-group')).toEqual(['my-app']);
	});

	it('refuses a target that is a link to nothing, and keeps the link', async () => {
		const exitSpy = mockProcessExit();
		fs.symlinkSync(path.join(tempCwd, 'nowhere'), 'linked-app', 'junction');

		await expect(runCli(['init', 'linked-app'])).rejects.toThrow('process.exit:1');

		expect(String(loggedErrors.at(-1))).toContain('Target directory already exists: linked-app');
		expect(giget.downloadTemplate).not.toHaveBeenCalled();
		expect(fs.readdirSync('.')).toEqual(['linked-app']);
		expect(fs.lstatSync('linked-app').isSymbolicLink()).toBe(true);

		exitSpy.mockRestore();
	});

	it.each([
		['a folder', () => fs.mkdirSync('late-app')],
		['a link to nothing', () => fs.symlinkSync(path.join(tempCwd, 'nowhere'), 'late-app', 'junction')],
	])('refuses %s that appears at the target during the download, and keeps it', async (_name, appear) => {
		const exitSpy = mockProcessExit();
		const download = vi.mocked(giget.downloadTemplate).getMockImplementation()!;
		vi.mocked(giget.downloadTemplate).mockImplementationOnce(async (source, options) => {
			const result = await download(source, options);
			appear();
			return result;
		});

		await expect(runCli(['init', 'late-app'])).rejects.toThrow('process.exit:1');

		expect(String(loggedErrors.at(-1))).toContain('Target directory already exists: late-app');
		expect(fs.readdirSync('.')).toEqual(['late-app']);
		expect(fs.existsSync('late-app/package.json')).toBe(false);

		exitSpy.mockRestore();
	});

	describe('a step that fails after the project is written', () => {
		/** Ends each command init runs with the next of these exit codes. */
		function exitCommandsWith(...codes: number[]) {
			for (const code of codes) {
				vi.mocked(childProcess.spawn).mockImplementationOnce(
					() =>
						({
							on: (event: string, listener: (code: number, signal: null) => void) => {
								if (event === 'exit') queueMicrotask(() => listener(code, null));
							},
						}) as never,
				);
			}
		}

		beforeEach(() => {
			vi.stubEnv('npm_config_user_agent', 'pnpm/11.25.0 npm/? node/v24.22.0');
		});

		it('approves the install scripts before it installs', async () => {
			let approvedAtInstall = false;
			vi.mocked(childProcess.spawn).mockImplementationOnce(() => {
				approvedAtInstall = fs.existsSync('my-app/pnpm-workspace.yaml');
				return {
					on: (event: string, listener: (code: number, signal: null) => void) => {
						if (event === 'exit') queueMicrotask(() => listener(0, null));
					},
				} as never;
			});

			await runCli(['init', 'my-app', '--install']);

			expect(childProcess.spawn).toHaveBeenCalledOnce();
			expect(approvedAtInstall).toBe(true);
		});

		it('keeps the project when the install fails, and says how to continue', async () => {
			const exitSpy = mockProcessExit();
			exitCommandsWith(1);

			await expect(runCli(['init', 'my-app', '--install'])).rejects.toThrow('process.exit:1');

			expect(fs.existsSync('my-app/package.json')).toBe(true);
			const message = String(loggedErrors.at(-1));
			expect(message).toContain('pnpm install exited with code 1');
			expect(message).toContain('cd "my-app" && pnpm install && pnpm run dev');

			exitSpy.mockRestore();
		});

		it('keeps the project when the dev server fails, and does not ask for a second install', async () => {
			const exitSpy = mockProcessExit();
			exitCommandsWith(0, 1);

			await expect(runCli(['init', 'my-app', '--start'])).rejects.toThrow('process.exit:1');

			expect(fs.existsSync('my-app/package.json')).toBe(true);
			const message = String(loggedErrors.at(-1));
			expect(message).toContain('pnpm run dev exited with code 1');
			expect(message).toContain('cd "my-app" && pnpm run dev');
			expect(message).not.toContain('pnpm install');

			exitSpy.mockRestore();
		});

		it('names the package folder of a template that keeps its package in one', async () => {
			const exitSpy = mockProcessExit();
			vi.mocked(giget.downloadTemplate).mockImplementationOnce(async (_source, options) => {
				const packageDir = path.join(String(options?.dir), 'app');
				fs.mkdirSync(packageDir, { recursive: true });
				fs.writeFileSync(path.join(packageDir, 'package.json'), '{"name":"template"}\n');
				return {} as never;
			});
			exitCommandsWith(1);

			await expect(runCli(['init', 'wiki', '--template', 'llm-wiki', '--install'])).rejects.toThrow(
				'process.exit:1',
			);

			expect(String(loggedErrors.at(-1))).toContain('cd "wiki/app" && pnpm install');

			exitSpy.mockRestore();
		});
	});

	it('leaves nothing behind when the template has no manifest to prepare', async () => {
		const exitSpy = mockProcessExit();
		vi.mocked(giget.downloadTemplate).mockImplementationOnce(async (_source, options) => {
			fs.mkdirSync(String(options?.dir), { recursive: true });
			return {} as never;
		});

		await expect(runCli(['init', 'empty-app', '--from', 'github:owner/repo'])).rejects.toThrow('process.exit:1');
		expect(fs.readdirSync('.')).toEqual([]);

		exitSpy.mockRestore();
	});

	it.each([
		{
			name: 'dev defaults',
			argv: ['dev'],
			args: [],
			options: { nodeEnv: 'development', mode: 'dev' },
			entry: 'app.ts',
		},
		{
			name: 'dev:watch',
			argv: ['dev:watch'],
			args: [],
			options: { watch: true, nodeEnv: 'development', mode: 'dev' },
			entry: 'app.ts',
		},
		{
			name: 'the runtime flag',
			argv: ['dev', '--runtime', 'bun'],
			args: [],
			options: { nodeEnv: 'development', mode: 'dev', runtime: 'bun' },
			entry: 'app.ts',
		},
	])('launches dev from the server graph, as build does, with $name', async ({ argv, args, options, entry }) => {
		await runCli(argv);

		expect(launchPlan.createServerGraphLaunchPlan).toHaveBeenCalledWith(
			args,
			expect.objectContaining(options),
			entry,
		);
		expect(launchPlan.createLaunchPlan).not.toHaveBeenCalled();
	});

	it.each([
		{
			name: 'shared server options',
			argv: ['start', '-p', '4000', '--hostname', '0.0.0.0'],
			args: [],
			options: { nodeEnv: 'production', mode: 'start', port: '4000', hostname: '0.0.0.0' },
			entry: 'app.ts',
			mode: 'start',
		},
		{
			name: 'the production output directory, without forwarding it to the app',
			argv: ['start', '--dist-dir', 'build'],
			args: [],
			options: { nodeEnv: 'production', mode: 'start', distDir: 'build' },
			entry: 'app.ts',
			mode: 'start',
		},
	])('passes $name to the launch plan', async ({ argv, args, options, entry, mode }) => {
		await runCli(argv);
		expect(launchPlan.createLaunchPlan).toHaveBeenCalledWith(args, expect.objectContaining(options), entry, mode);
	});

	function mockServerGraphChild(exit: { code: number | null; signal: NodeJS.Signals | null }) {
		const plan = { runtime: 'node', command: 'node', commandArgs: [], envOverrides: {}, env: {} };
		vi.mocked(launchPlan.createServerGraphLaunchPlan).mockReturnValue(plan as never);
		vi.mocked(childProcess.spawn).mockReturnValueOnce({
			on: vi.fn((event: string, handler: (code: number | null, signal: NodeJS.Signals | null) => void) => {
				if (event === 'exit') queueMicrotask(() => handler(exit.code, exit.signal));
			}),
		} as never);
	}

	it.each([
		{
			name: 'a custom build entry file',
			argv: ['build', '--entry-file', 'server.ts'],
			args: [],
			options: { nodeEnv: 'production', mode: 'build', entryFile: 'server.ts' },
			entry: 'server.ts',
		},
		{
			name: 'shared build options',
			argv: ['build', '--base-url', 'https://example.com', '--hostname', '127.0.0.1'],
			args: [],
			options: { nodeEnv: 'production', mode: 'build', baseUrl: 'https://example.com', hostname: '127.0.0.1' },
			entry: 'app.ts',
		},
		{
			name: 'keep going after page render failures',
			argv: ['build', '--keep-going'],
			args: ['--keep-going'],
			options: { nodeEnv: 'production', mode: 'build' },
			entry: 'app.ts',
		},
		{
			name: 'base url and debug overrides',
			argv: ['build', '--base-url', 'https://my-app.example', '-d'],
			args: [],
			options: { nodeEnv: 'production', mode: 'build', baseUrl: 'https://my-app.example', debug: true },
			entry: 'app.ts',
		},
	])(
		'builds the server graph and runs the build from it in one process, for $name',
		async ({ argv, args, options, entry }) => {
			const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
			mockServerGraphChild({ code: 0, signal: null });

			await runCli(argv);
			await new Promise((resolve) => setImmediate(resolve));

			expect(launchPlan.createServerGraphLaunchPlan).toHaveBeenCalledWith(
				args,
				expect.objectContaining(options),
				entry,
			);
			expect(childProcess.spawn).toHaveBeenCalledTimes(1);
			expect(exitSpy).toHaveBeenCalledWith(0);
			exitSpy.mockRestore();
		},
	);

	it('exits like a signal-killed build, so a killed build does not pass', async () => {
		const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
		mockServerGraphChild({ code: null, signal: 'SIGKILL' });

		await runCli(['build']);
		await new Promise((resolve) => setImmediate(resolve));

		expect(exitSpy).toHaveBeenCalledWith(137);
		exitSpy.mockRestore();
	});

	describe('preview', () => {
		it('builds and serves in one process, from the graph it built', async () => {
			const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
			mockServerGraphChild({ code: 0, signal: null });

			await runCli(['preview', '--port', '4417']);
			await new Promise((resolve) => setImmediate(resolve));
			exitSpy.mockRestore();

			expect(launchPlan.createServerGraphLaunchPlan).toHaveBeenCalledWith(
				[],
				expect.objectContaining({ nodeEnv: 'production', mode: 'preview', port: '4417' }),
				'app.ts',
			);
			expect(launchPlan.createLaunchPlan).not.toHaveBeenCalled();
			expect(childProcess.spawn).toHaveBeenCalledTimes(1);
		});

		it('serves an existing build with --serve-only without building a graph', async () => {
			await runCli(['preview', '--serve-only', '--port', '4417']);

			expect(launchPlan.createServerGraphLaunchPlan).not.toHaveBeenCalled();
			expect(launchPlan.createLaunchPlan).toHaveBeenCalledWith(
				['--serve-only'],
				expect.objectContaining({ nodeEnv: 'production', mode: 'preview', port: '4417' }),
				'app.ts',
				'preview',
			);
		});

		it('serves an existing build without building a graph when ECOPAGES_PREVIEW_SERVE_ONLY is set', async () => {
			vi.stubEnv('ECOPAGES_PREVIEW_SERVE_ONLY', 'true');
			try {
				await runCli(['preview']);

				expect(launchPlan.createServerGraphLaunchPlan).not.toHaveBeenCalled();
				expect(launchPlan.createLaunchPlan).toHaveBeenCalledWith(
					['--serve-only'],
					expect.objectContaining({ nodeEnv: 'production', mode: 'preview' }),
					'app.ts',
					'preview',
				);
			} finally {
				vi.unstubAllEnvs();
			}
		});
	});

	it('respawns supervised dev children after a restart request', async () => {
		const childHandlers = new Map<string, (...args: unknown[]) => void>();
		vi.mocked(childProcess.spawn).mockReturnValueOnce({
			on: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
				childHandlers.set(event, handler);
			}),
			stderr: new PassThrough(),
		} as never);
		vi.mocked(launchPlan.createServerGraphLaunchPlan)
			.mockReturnValueOnce({
				runtime: 'node',
				command: 'node',
				commandArgs: [],
				envOverrides: {},
				env: {},
			} as never)
			.mockReturnValueOnce({
				runtime: 'node',
				command: 'node',
				commandArgs: [],
				envOverrides: {},
				env: {},
			} as never);

		await runCli(['dev']);
		childHandlers.get('exit')?.(ECOPAGES_DEV_RESTART_EXIT_CODE);

		await vi.waitFor(() => expect(launchPlan.createServerGraphLaunchPlan).toHaveBeenCalledTimes(2), {
			interval: 1,
		});
		const restartedPlan = await vi.mocked(launchPlan.createServerGraphLaunchPlan).mock.results[1]?.value;
		expect(restartedPlan.env[ECOPAGES_DEV_RESTART_REASON_ENV]).toBe('a change the running server cannot apply');
	});

	const childStderrs: PassThrough[] = [];

	function mockSpawnedChildren() {
		const closeHandlers: Array<(code: number | null) => void> = [];
		childStderrs.length = 0;
		vi.mocked(childProcess.spawn).mockImplementation(() => {
			const stderr = new PassThrough();
			childStderrs.push(stderr);
			const childHandlers = new Map<string, (code: number | null) => void>();
			closeHandlers.push((code) => {
				childHandlers.get('exit')?.(code);
				childHandlers.get('close')?.(code);
			});
			return {
				kill: vi.fn(),
				on: vi.fn((event: string, handler: (code: number | null) => void) => {
					childHandlers.set(event, handler);
				}),
				stderr,
			} as never;
		});
		return closeHandlers;
	}

	function devPlan(env: Record<string, string> = {}) {
		return { runtime: 'node', command: 'node', commandArgs: [], envOverrides: {}, env } as never;
	}

	function mockErrorPages() {
		const pages: Array<{ close: ReturnType<typeof vi.fn> }> = [];
		vi.mocked(serveDevStartError).mockImplementation(async () => {
			const page = { origin: 'http://127.0.0.1:4100', close: vi.fn(async () => {}) };
			pages.push(page);
			return page;
		});
		return pages;
	}

	const recoveryWatch = { paths: ['/project', '/workspace/linked-ui'], ignored: () => false };

	function mockProjectWatches() {
		const watches: Array<{ paths: readonly string[]; options: WatchOptions; close: ReturnType<typeof vi.fn> }> = [];
		vi.mocked(resolveDevelopmentRecoveryWatch).mockReturnValue(recoveryWatch);
		vi.mocked(fileSystem.watch).mockImplementation((paths, options) => {
			const close = vi.fn(async () => {});
			watches.push({ paths, options, close });
			return { ready: Promise.resolve(), add: vi.fn(), close };
		});
		return watches;
	}

	function changeProjectFile(watch: { options: WatchOptions } | undefined) {
		watch?.options.onChange({ type: 'change', path: '/project/src/lib/options.ts' });
	}

	it('keeps a dev session alive when a restarted child fails, and relaunches on the next project change', async () => {
		const exitSpy = mockProcessExit();
		const closeHandlers = mockSpawnedChildren();
		const watches = mockProjectWatches();

		await runCli(['dev']);
		closeHandlers[0]?.(ECOPAGES_DEV_RESTART_EXIT_CODE);
		await vi.waitFor(() => expect(closeHandlers).toHaveLength(2), { interval: 1 });
		expect(watches).toHaveLength(1);
		expect(watches[0]?.paths).toEqual(recoveryWatch.paths);
		expect(watches[0]?.options.ignored).toBe(recoveryWatch.ignored);

		closeHandlers[1]?.(1);
		expect(exitSpy).not.toHaveBeenCalled();
		expect(launchPlan.createServerGraphLaunchPlan).toHaveBeenCalledTimes(2);
		await vi.waitFor(() => expect(serveDevStartError).toHaveBeenCalledTimes(1), { interval: 1 });
		expect(watches).toHaveLength(1);

		changeProjectFile(watches[0]);
		expect(watches[0]?.close).toHaveBeenCalled();
		await vi.waitFor(() => expect(closeHandlers).toHaveLength(3), { interval: 1 });

		exitSpy.mockRestore();
	});

	it('waits for a project change when the launch plan fails during a restart', async () => {
		const exitSpy = mockProcessExit();
		const closeHandlers = mockSpawnedChildren();
		const watches = mockProjectWatches();
		vi.mocked(launchPlan.createServerGraphLaunchPlan)
			.mockReturnValueOnce({
				runtime: 'node',
				command: 'node',
				commandArgs: [],
				envOverrides: {},
				env: {},
			} as never)
			.mockImplementationOnce(() => {
				throw new Error('invalid config');
			});

		await runCli(['dev']);
		closeHandlers[0]?.(ECOPAGES_DEV_RESTART_EXIT_CODE);
		await vi.waitFor(() => expect(launchPlan.createServerGraphLaunchPlan).toHaveBeenCalledTimes(2), {
			interval: 1,
		});
		expect(exitSpy).not.toHaveBeenCalled();

		changeProjectFile(watches[0]);
		await vi.waitFor(() => expect(closeHandlers).toHaveLength(2), { interval: 1 });

		exitSpy.mockRestore();
	});

	it('relaunches once when one save is reported twice', async () => {
		const exitSpy = mockProcessExit();
		const closeHandlers = mockSpawnedChildren();
		const watches = mockProjectWatches();

		await runCli(['dev']);
		closeHandlers[0]?.(ECOPAGES_DEV_RESTART_EXIT_CODE);
		await vi.waitFor(() => expect(closeHandlers).toHaveLength(2), { interval: 1 });
		closeHandlers[1]?.(1);

		changeProjectFile(watches[0]);
		changeProjectFile(watches[0]);
		await vi.waitFor(() => expect(closeHandlers).toHaveLength(3), { interval: 1 });
		await new Promise((resolve) => setImmediate(resolve));
		expect(launchPlan.createServerGraphLaunchPlan).toHaveBeenCalledTimes(3);

		exitSpy.mockRestore();
	});

	it('relaunches at once when the project changed while the restarted child was loading', async () => {
		const exitSpy = mockProcessExit();
		const closeHandlers = mockSpawnedChildren();
		const watches = mockProjectWatches();

		await runCli(['dev']);
		closeHandlers[0]?.(ECOPAGES_DEV_RESTART_EXIT_CODE);
		await vi.waitFor(() => expect(closeHandlers).toHaveLength(2), { interval: 1 });

		changeProjectFile(watches[0]);
		expect(launchPlan.createServerGraphLaunchPlan).toHaveBeenCalledTimes(2);
		closeHandlers[1]?.(1);

		expect(watches[0]?.close).toHaveBeenCalled();
		await vi.waitFor(() => expect(closeHandlers).toHaveLength(3), { interval: 1 });

		exitSpy.mockRestore();
	});

	it('stops watching the project when a restarted child requests another restart', async () => {
		const exitSpy = mockProcessExit();
		const closeHandlers = mockSpawnedChildren();
		const watches = mockProjectWatches();

		await runCli(['dev']);
		closeHandlers[0]?.(ECOPAGES_DEV_RESTART_EXIT_CODE);
		await vi.waitFor(() => expect(closeHandlers).toHaveLength(2), { interval: 1 });
		closeHandlers[1]?.(ECOPAGES_DEV_RESTART_EXIT_CODE);

		await vi.waitFor(() => expect(closeHandlers).toHaveLength(3), { interval: 1 });
		expect(watches[0]?.close).toHaveBeenCalled();
		expect(watches).toHaveLength(2);

		exitSpy.mockRestore();
	});

	it('exits with a clear error when the project cannot be watched', async () => {
		const exitSpy = mockProcessExit();
		const closeHandlers = mockSpawnedChildren();
		const watches = mockProjectWatches();

		await runCli(['dev']);
		closeHandlers[0]?.(ECOPAGES_DEV_RESTART_EXIT_CODE);
		await vi.waitFor(() => expect(watches).toHaveLength(1), { interval: 1 });

		expect(() =>
			watches[0]?.options.onError(
				Object.assign(new Error('ENOSPC: System limit for number of file watchers reached'), {
					code: 'ENOSPC',
				}),
			),
		).toThrow('process.exit:1');

		exitSpy.mockRestore();
	});

	it.each([0, null])('exits when a restarted child exits with %s', async (code) => {
		const exitSpy = mockProcessExit();
		const closeHandlers = mockSpawnedChildren();
		mockProjectWatches();

		await runCli(['dev']);
		closeHandlers[0]?.(ECOPAGES_DEV_RESTART_EXIT_CODE);
		await vi.waitFor(() => expect(closeHandlers).toHaveLength(2), { interval: 1 });

		expect(() => closeHandlers[1]?.(code)).toThrow('process.exit:0');

		exitSpy.mockRestore();
	});

	it('keeps the session alive when the first dev child fails, serves its error on the dev port, and relaunches on the next project change', async () => {
		const exitSpy = mockProcessExit();
		const closeHandlers = mockSpawnedChildren();
		const watches = mockProjectWatches();
		const pages = mockErrorPages();
		vi.mocked(launchPlan.createServerGraphLaunchPlan).mockReturnValue(
			devPlan({
				ECOPAGES_PORT: '4100',
				ECOPAGES_HOSTNAME: '127.0.0.1',
				ECOPAGES_BASE_URL: 'http://app.test:4100',
			}),
		);
		const stderrWrite = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);

		await runCli(['dev']);
		expect(fileSystem.watch).not.toHaveBeenCalled();
		childStderrs[0]?.write('SyntaxError: Unexpected token in src/lib/state.server.ts\n');
		await new Promise((resolve) => setImmediate(resolve));
		expect(stderrWrite).toHaveBeenCalledWith('SyntaxError: Unexpected token in src/lib/state.server.ts\n');
		stderrWrite.mockRestore();
		const failedAt = Date.now();
		closeHandlers[0]?.(1);

		await vi.waitFor(() => expect(watches).toHaveLength(1), { interval: 1 });
		expect(watches[0]?.options.modifiedSince).toBeGreaterThanOrEqual(failedAt);
		await vi.waitFor(() => expect(serveDevStartError).toHaveBeenCalledTimes(1), { interval: 1 });
		expect(exitSpy).not.toHaveBeenCalled();
		expect(watches[0]?.paths).toEqual(recoveryWatch.paths);
		const [failure] = vi.mocked(serveDevStartError).mock.calls[0]!;
		expect(failure).toMatchObject({
			hostname: '127.0.0.1',
			port: 4100,
			baseUrl: 'http://app.test:4100',
			exitCode: 1,
		});
		expect(failure.readOutput()).toContain('SyntaxError: Unexpected token in src/lib/state.server.ts');

		changeProjectFile(watches[0]);
		await vi.waitFor(() => expect(closeHandlers).toHaveLength(2), { interval: 1 });
		expect(pages[0]?.close).toHaveBeenCalled();
		const relaunchedPlan = await vi.mocked(launchPlan.createServerGraphLaunchPlan).mock.results[1]?.value;
		expect(relaunchedPlan.env[ECOPAGES_DEV_RESTART_REASON_ENV]).toBe('a change after a failed start');

		exitSpy.mockRestore();
	});

	it('closes the error page, and waits for the close, before it spawns the next child', async () => {
		const exitSpy = mockProcessExit();
		const closeHandlers = mockSpawnedChildren();
		const watches = mockProjectWatches();
		let finishClose: () => void = () => {};
		const close = vi.fn(() => new Promise<void>((resolve) => (finishClose = resolve)));
		vi.mocked(serveDevStartError).mockResolvedValue({ origin: 'http://localhost:3000', close });

		await runCli(['dev']);
		closeHandlers[0]?.(1);
		await vi.waitFor(() => expect(serveDevStartError).toHaveBeenCalledTimes(1), { interval: 1 });

		changeProjectFile(watches[0]);
		await vi.waitFor(() => expect(close).toHaveBeenCalledTimes(1), { interval: 1 });
		await new Promise((resolve) => setImmediate(resolve));
		expect(childProcess.spawn).toHaveBeenCalledTimes(1);

		finishClose();
		await vi.waitFor(() => expect(closeHandlers).toHaveLength(2), { interval: 1 });

		exitSpy.mockRestore();
	});

	it('serves the error page on the default dev address when the environment names none', async () => {
		const exitSpy = mockProcessExit();
		const closeHandlers = mockSpawnedChildren();
		mockProjectWatches();
		mockErrorPages();

		await runCli(['dev']);
		closeHandlers[0]?.(1);

		await vi.waitFor(() => expect(serveDevStartError).toHaveBeenCalledTimes(1), { interval: 1 });
		expect(vi.mocked(serveDevStartError).mock.calls[0]?.[0]).toMatchObject({ hostname: 'localhost', port: 3000 });

		exitSpy.mockRestore();
	});

	it('serves the error page as soon as a dev child fails, while a process it started keeps its stderr open', async () => {
		const exitSpy = mockProcessExit();
		const handlers = new Map<string, (code: number | null) => void>();
		vi.mocked(childProcess.spawn).mockReturnValueOnce({
			kill: vi.fn(),
			on: vi.fn((event: string, handler: (code: number | null) => void) => {
				handlers.set(event, handler);
			}),
			stderr: new PassThrough(),
		} as never);
		mockProjectWatches();
		mockErrorPages();

		await runCli(['dev']);
		handlers.get('exit')?.(1);

		await vi.waitFor(() => expect(serveDevStartError).toHaveBeenCalledTimes(1), { interval: 1 });

		exitSpy.mockRestore();
	});

	it('keeps waiting for a fix when the error page cannot bind the dev port', async () => {
		const exitSpy = mockProcessExit();
		const closeHandlers = mockSpawnedChildren();
		const watches = mockProjectWatches();
		vi.mocked(serveDevStartError).mockRejectedValueOnce(
			Object.assign(new Error('listen EADDRINUSE'), { code: 'EADDRINUSE' }),
		);

		await runCli(['dev']);
		closeHandlers[0]?.(1);
		await vi.waitFor(() => expect(serveDevStartError).toHaveBeenCalledTimes(1), { interval: 1 });
		expect(exitSpy).not.toHaveBeenCalled();

		changeProjectFile(watches[0]);
		await vi.waitFor(() => expect(closeHandlers).toHaveLength(2), { interval: 1 });

		exitSpy.mockRestore();
	});

	it('waits for a project change when the first launch plan fails', async () => {
		const exitSpy = mockProcessExit();
		const closeHandlers = mockSpawnedChildren();
		const watches = mockProjectWatches();
		vi.mocked(launchPlan.createServerGraphLaunchPlan).mockImplementationOnce(() => {
			throw new Error('cannot read .env');
		});
		const startedAt = Date.now();

		await runCli(['dev']);
		await vi.waitFor(() => expect(watches).toHaveLength(1), { interval: 1 });
		expect(watches[0]?.options.modifiedSince).toBeGreaterThanOrEqual(startedAt);
		expect(exitSpy).not.toHaveBeenCalled();
		expect(closeHandlers).toHaveLength(0);

		changeProjectFile(watches[0]);
		await vi.waitFor(() => expect(closeHandlers).toHaveLength(1), { interval: 1 });

		exitSpy.mockRestore();
	});

	it('acts on a dev child only once its stderr has closed, so its last lines reach the terminal first', async () => {
		const exitSpy = mockProcessExit();
		const events: string[] = [];
		const stderr = new PassThrough();
		const handlers = new Map<string, (code: number | null, signal: NodeJS.Signals | null) => void>();
		vi.mocked(childProcess.spawn).mockReturnValueOnce({
			on: vi.fn((event: string, handler: (code: number | null, signal: NodeJS.Signals | null) => void) => {
				handlers.set(event, handler);
			}),
			stderr,
		} as never);
		const stderrWrite = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
			events.push(String(chunk));
			return true;
		});

		await runCli(['dev']);
		handlers.get('exit')?.(0, null);
		stderr.end('the last line\n');
		await new Promise((resolve) => setImmediate(resolve));
		expect(() => handlers.get('close')?.(0, null)).toThrow('process.exit:0');

		expect(events).toEqual(['the last line\n']);
		stderrWrite.mockRestore();
		exitSpy.mockRestore();
	});

	it('pauses a dev child stderr while the terminal is not taking more', async () => {
		mockSpawnedChildren();
		const stderrWrite = vi.spyOn(process.stderr, 'write').mockImplementation(() => false);

		await runCli(['dev']);
		childStderrs[0]?.write('a burst of errors\n');
		await new Promise((resolve) => setImmediate(resolve));
		expect(childStderrs[0]?.readableFlowing).toBe(false);

		stderrWrite.mockImplementation(() => true);
		process.stderr.emit('drain');
		expect(childStderrs[0]?.readableFlowing).toBe(true);
		stderrWrite.mockRestore();
	});

	describe('colors of a dev child', () => {
		const stderrIsTTY = Object.getOwnPropertyDescriptor(process.stderr, 'isTTY');
		const stderrColorDepth = Object.getOwnPropertyDescriptor(process.stderr, 'getColorDepth');

		function stderrTerminal(isTTY: boolean, colorDepth = 8) {
			Object.defineProperty(process.stderr, 'isTTY', { value: isTTY, configurable: true });
			Object.defineProperty(process.stderr, 'getColorDepth', { value: () => colorDepth, configurable: true });
		}

		afterEach(() => {
			if (stderrIsTTY) Object.defineProperty(process.stderr, 'isTTY', stderrIsTTY);
			else delete (process.stderr as { isTTY?: boolean }).isTTY;
			if (stderrColorDepth) Object.defineProperty(process.stderr, 'getColorDepth', stderrColorDepth);
			else delete (process.stderr as { getColorDepth?: unknown }).getColorDepth;
		});

		async function devChildEnv(command: string, env: Record<string, string> = {}) {
			mockSpawnedChildren();
			vi.mocked(launchPlan.createLaunchPlan).mockResolvedValue(devPlan(env));
			vi.mocked(launchPlan.createServerGraphLaunchPlan).mockReturnValue(devPlan(env));
			await runCli([command]);
			return vi.mocked(childProcess.spawn).mock.calls[0]?.[2]?.env;
		}

		it.each([
			[4, '1'],
			[8, '2'],
			[24, '3'],
		])('keeps the %i-bit colors of the terminal its piped stderr leaves', async (depth, level) => {
			stderrTerminal(true, depth);
			expect(await devChildEnv('dev')).toMatchObject({ FORCE_COLOR: level });
		});

		it('adds no colors when the supervisor stderr is not a terminal', async () => {
			stderrTerminal(false);
			expect(await devChildEnv('dev')).not.toHaveProperty('FORCE_COLOR');
		});

		it('adds no colors to a terminal without them', async () => {
			stderrTerminal(true, 1);
			expect(await devChildEnv('dev')).not.toHaveProperty('FORCE_COLOR');
		});

		it.each<Record<string, string>>([{ NO_COLOR: '1' }, { FORCE_COLOR: '0' }])(
			'keeps an explicit %o',
			async (env) => {
				stderrTerminal(true);
				expect(await devChildEnv('dev', env)).toEqual(env);
			},
		);

		it('leaves the environment of a command whose stderr stays on the terminal', async () => {
			stderrTerminal(true);
			expect(await devChildEnv('start')).toEqual({});
		});
	});

	it('leaves the stderr of a command other than dev attached to the terminal', async () => {
		vi.mocked(childProcess.spawn).mockReturnValueOnce({ on: vi.fn() } as never);

		await runCli(['start']);

		expect(vi.mocked(childProcess.spawn).mock.calls[0]?.[2]).toMatchObject({ stdio: 'inherit' });
	});

	it.each(['SIGTERM', 'SIGINT'] as const)(
		'forwards %s to the running child and stops forwarding once it exits',
		async (signal) => {
			const exitSpy = mockProcessExit();
			const kill = vi.fn();
			let onClose: ((code: number | null) => void) | undefined;
			let closeHandler: ((code: number | null) => void) | undefined;
			vi.mocked(childProcess.spawn).mockReturnValueOnce({
				kill,
				on: vi.fn((event: string, handler: (code: number | null) => void) => {
					if (event === 'exit')
						onClose = (code) => {
							handler(code);
							closeHandler?.(code);
						};
					if (event === 'close') closeHandler = handler;
				}),
				stderr: new PassThrough(),
			} as never);

			await runCli(['dev']);
			const [forward] = process
				.listeners(signal)
				.filter((listener) => !signalListenersBefore.get(signal)?.has(listener));
			expect(forward).toBeDefined();
			forward?.(signal);

			expect(kill).toHaveBeenCalledWith(signal);
			expect(exitSpy).not.toHaveBeenCalled();

			expect(() => onClose?.(null)).toThrow('process.exit:0');
			expect(
				process.listeners(signal).filter((listener) => !signalListenersBefore.get(signal)?.has(listener)),
			).toEqual([]);

			exitSpy.mockRestore();
		},
	);

	it.each([
		['SIGINT', 130],
		['SIGTERM', 143],
	] as const)(
		'ends the dev session with the child status when the child exits non-zero after a forwarded %s',
		async (signal, childCode) => {
			const exitSpy = mockProcessExit();
			const closeHandlers = mockSpawnedChildren();
			mockProjectWatches();

			await runCli(['dev']);
			const [forward] = process
				.listeners(signal)
				.filter((listener) => !signalListenersBefore.get(signal)?.has(listener));
			forward?.(signal);

			expect(() => closeHandlers[0]?.(childCode)).toThrow(`process.exit:${childCode}`);
			expect(fileSystem.watch).not.toHaveBeenCalled();
			expect(serveDevStartError).not.toHaveBeenCalled();

			exitSpy.mockRestore();
		},
	);

	it('ends the dev session when a Windows console Ctrl-C ends the child before the supervisor sees the signal', async () => {
		const exitSpy = mockProcessExit();
		const closeHandlers = mockSpawnedChildren();
		mockProjectWatches();
		const windowsCtrlCExitCode = 3_221_225_786;

		await runCli(['dev']);

		expect(() => closeHandlers[0]?.(windowsCtrlCExitCode)).toThrow(`process.exit:${windowsCtrlCExitCode}`);
		expect(fileSystem.watch).not.toHaveBeenCalled();
		expect(serveDevStartError).not.toHaveBeenCalled();

		exitSpy.mockRestore();
	});

	it.each([
		['SIGKILL', 137],
		['SIGTERM', 143],
	] as const)('exits non-zero when the child is terminated by %s', async (signal, expectedCode) => {
		const exitSpy = mockProcessExit();
		const closeHandlers: Array<(code: number | null, signal: NodeJS.Signals | null) => void> = [];
		vi.mocked(childProcess.spawn).mockReturnValueOnce({
			on: vi.fn((event: string, handler: (code: number | null, signal: NodeJS.Signals | null) => void) => {
				if (event === 'exit') closeHandlers.push(handler);
			}),
		} as never);

		await runCli(['start']);

		expect(() => closeHandlers[0]?.(null, signal)).toThrow(`process.exit:${expectedCode}`);

		exitSpy.mockRestore();
	});

	it('lists only the options the types command honours in its help', async () => {
		const log = vi.spyOn(console, 'log').mockImplementation(() => {});

		await runCli(['types', '--help']);

		const help = String(log.mock.calls.at(-1)?.[0]);
		for (const ignored of ['--port', '--hostname', '--base-url', '--entry-file']) {
			expect(help).not.toContain(ignored);
		}
		for (const honoured of ['--config', '--debug', '--runtime']) {
			expect(help).toContain(honoured);
		}
		log.mockRestore();
	});

	it('runs the types command on the core config entry, never the app entry', async () => {
		vi.mocked(fileSystem.exists).mockImplementation((filePath) => String(filePath).endsWith('write-types.ts'));
		await runCli(['types', '--config', 'eco.staging.ts']);
		const [args, options, entry, launchMode] = vi.mocked(launchPlan.createLaunchPlan).mock.calls.at(-1)!;

		expect(args).toEqual([]);
		expect(entry).toMatch(/core\/src\/config\/write-types\.ts$/);
		expect(options).toMatchObject({ nodeEnv: 'production', entryFile: entry, configFile: 'eco.staging.ts' });
		expect(launchMode).toBe('types');
	});

	it.each([
		['--config', 'site.config.ts'],
		['-c', 'site.config.ts'],
	])('refuses %s for start before launching, naming the config the build used', async (...flag) => {
		const exitSpy = mockProcessExit();
		const log = vi.spyOn(console, 'log').mockImplementation(() => {});
		loggedErrors.length = 0;

		await expect(runCli(['start', ...flag])).rejects.toThrow('process.exit:1');
		expect(launchPlan.createLaunchPlan).not.toHaveBeenCalled();
		expect(String(loggedErrors.at(-1))).toContain('dist/server/eco.serve.mjs');
		expect(String(loggedErrors.at(-1))).toContain('ecopages build');

		await runCli(['start', '--help']);
		expect(String(log.mock.calls.at(-1)?.[0])).not.toContain('--config');

		log.mockRestore();
		exitSpy.mockRestore();
	});

	it.each(['build', 'preview', 'start'])('rejects --force for %s as an unknown option', async (command) => {
		const exitSpy = mockProcessExit();

		await expect(runCli([command, '--force'])).rejects.toThrow('process.exit:1');
		expect(launchPlan.createLaunchPlan).not.toHaveBeenCalled();

		exitSpy.mockRestore();
	});

	it('lists every entry flag of a command in its help and accepts it', async () => {
		const log = vi.spyOn(console, 'log').mockImplementation(() => {});

		for (const [flag, definition] of Object.entries(ENTRY_COMMAND_FLAGS)) {
			for (const command of definition.commands) {
				await runCli([command, `--${flag}`, '--help']);
				expect(String(log.mock.calls.at(-1)?.[0])).toContain(`--${flag}`);
			}
		}

		log.mockRestore();
	});

	it.each([
		['serve-only', 'build'],
		['keep-going', 'preview'],
	])('rejects --%s for %s, which does not use it', async (flag, command) => {
		const exitSpy = mockProcessExit();

		await expect(runCli([command, `--${flag}`])).rejects.toThrow('process.exit:1');
		expect(launchPlan.createLaunchPlan).not.toHaveBeenCalled();

		exitSpy.mockRestore();
	});

	it('describes what the build does in the build help', async () => {
		const log = vi.spyOn(console, 'log').mockImplementation(() => {});

		await runCli(['build', '--help']);

		const help = String(log.mock.calls.at(-1)?.[0]);
		expect(help).toContain('pre-render the Pages in src/pages');
		expect(help).toContain('write the result to dist');
		expect(help).toContain('--keep-going');
		expect(help).not.toContain('--force');
		expect(launchPlan.createLaunchPlan).not.toHaveBeenCalled();
		log.mockRestore();
	});

	it.each([
		['the removed dev:hot command', ['dev:hot']],
		['the removed React fast refresh short flag', ['dev', '-r']],
		['the removed React fast refresh flag', ['dev', '--react-fast-refresh']],
		['a positional entry file', ['build', 'server.ts']],
	])('rejects %s', async (_name, argv) => {
		const exitSpy = mockProcessExit();

		await expect(runCli(argv)).rejects.toThrow('process.exit:1');
		expect(launchPlan.createLaunchPlan).not.toHaveBeenCalled();

		exitSpy.mockRestore();
	});
});
