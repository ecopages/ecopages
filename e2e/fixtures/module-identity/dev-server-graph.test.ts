import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createServer, type AddressInfo } from 'node:net';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { copyFixtureApp } from '../../../packages/core/__fixtures__/app/copy-fixture-app.ts';
import { removeAppDir, stopProcessTree } from '../../utils/process-tree.ts';

const cliPath = fileURLToPath(new URL('../../../packages/ecopages/bin/cli.js', import.meta.url));
const hasBun = spawnSync('bun', ['--version']).status === 0;
const runtimes = (hasBun ? ['node', 'bun'] : ['node']) as Array<'node' | 'bun'>;

type ProcessReport = { pid: number; argv1: string; execArgv: string[]; value?: string };

/**
 * Adds a route to the fixture's `app.ts` that reports the dev child: its process id, its main module and the
 * runtime's own arguments, and `process.env.DEV_VALUE`.
 */
function reportProcess(appDir: string): void {
	const entry = path.join(appDir, 'app.ts');
	writeFileSync(
		entry,
		readFileSync(entry, 'utf8').replace(
			'await app.start();',
			"app.get('/process', ({ response }) => response.json({ pid: process.pid, argv1: process.argv[1], execArgv: process.execArgv, value: process.env.DEV_VALUE }));\n\nawait app.start();",
		),
	);
}

function prependTo(file: string, code: string): void {
	writeFileSync(file, `${code}\n${readFileSync(file, 'utf8')}`);
}

async function reservePort(): Promise<number> {
	const server = createServer();
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address() as AddressInfo;
	await new Promise<void>((resolve) => server.close(() => resolve()));
	return port;
}

describe('ecopages dev runs the app from a server graph', () => {
	const appDirs: string[] = [];
	const servers: ChildProcess[] = [];

	afterEach(async () => {
		for (const server of servers.splice(0)) await stopProcessTree(server);
		for (const appDir of appDirs.splice(0)) removeAppDir(appDir);
	});

	function createApp(): string {
		const appDir = copyFixtureApp(import.meta.dirname);
		appDirs.push(appDir);
		reportProcess(appDir);
		return appDir;
	}

	/** Starts `ecopages dev` in `appDir` and waits until `/process` answers. */
	async function startDev(
		appDir: string,
		runtime: 'node' | 'bun',
		options: { args?: string[]; env?: Record<string, string>; command?: 'dev' | 'dev:watch' } = {},
	) {
		const port = await reservePort();
		const server = spawn(
			process.execPath,
			[cliPath, options.command ?? 'dev', '--runtime', runtime, '--port', String(port), ...(options.args ?? [])],
			{
				cwd: appDir,
				env: {
					...process.env,
					VITEST: '',
					NODE_ENV: 'development',
					ECOPAGES_CONFIG_FILE: '',
					ECOPAGES_HOSTNAME: '127.0.0.1',
					ECOPAGES_BASE_URL: `http://127.0.0.1:${port}`,
					...options.env,
				},
				stdio: ['ignore', 'pipe', 'pipe'],
			},
		);
		servers.push(server);
		let output = '';
		server.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()));
		server.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));
		const origin = `http://127.0.0.1:${port}`;
		const dev = {
			server,
			origin,
			output: () => output,
			get: (pathname: string) => fetch(`${origin}${pathname}`),
			/** The report of the dev child that answers now, once one does. */
			report: async (): Promise<ProcessReport> => {
				const deadline = Date.now() + 60_000;
				while (Date.now() < deadline) {
					if (server.exitCode !== null) throw new Error(`ecopages dev exited.\n${output}`);
					try {
						const response = await fetch(`${origin}/process`);
						if (response.status === 200) return (await response.json()) as ProcessReport;
					} catch {}
					await new Promise((resolve) => setTimeout(resolve, 200));
				}
				throw new Error(`ecopages dev did not answer /process.\n${output}`);
			},
			/** Waits for a dev child other than `pid` to answer, and returns its report. */
			restartedFrom: async (pid: number): Promise<ProcessReport> => {
				const deadline = Date.now() + 60_000;
				while (Date.now() < deadline) {
					const report = await dev.report();
					if (report.pid !== pid) return report;
					await new Promise((resolve) => setTimeout(resolve, 200));
				}
				throw new Error(`ecopages dev did not restart.\n${output}`);
			},
		};
		await dev.report();
		return dev;
	}

	it.each(runtimes)(
		'runs the graph app.mjs as the main module, with no loader, from a folder of its own, on %s',
		{ timeout: 90_000 },
		async (runtime) => {
			const appDir = createApp();
			mkdirSync(path.join(appDir, '.eco/server-graph/999999-stale'), { recursive: true });
			const dev = await startDev(appDir, runtime);

			const report = await dev.report();
			const graphFolders = readdirSync(path.join(appDir, '.eco/server-graph'));

			expect(report.argv1.replaceAll('\\', '/')).toMatch(
				new RegExp(`/\\.eco/server-graph/${report.pid}-[0-9a-f-]+/app\\.mjs$`, 'u'),
			);
			expect(report.execArgv.join(' ')).not.toMatch(/tsx|node-require-preload|view-reference-preload/u);
			expect(graphFolders).toEqual([expect.stringMatching(new RegExp(`^${report.pid}-`, 'u'))]);

			await stopProcessTree(dev.server);
			if (process.platform !== 'win32') expect(readdirSync(path.join(appDir, '.eco/server-graph'))).toEqual([]);
		},
	);

	it.each(runtimes)(
		'evaluates the config and app.ts and sets a Processor up once per start and once per restart, on %s',
		{ timeout: 120_000 },
		async (runtime) => {
			const appDir = createApp();
			const appLog = path.join(appDir, 'app.log');
			const configLog = path.join(appDir, 'config.log');
			const setupLog = path.join(appDir, 'setup.log');
			prependTo(
				path.join(appDir, 'app.ts'),
				`import { appendFileSync } from 'node:fs';\nappendFileSync(${JSON.stringify(appLog)}, 'x');`,
			);
			const configPath = path.join(appDir, 'eco.config.ts');
			writeFileSync(
				configPath,
				readFileSync(configPath, 'utf8')
					.replace(
						"import { kitajsPlugin } from '@ecopages/kitajs';",
						[
							"import { appendFileSync } from 'node:fs';",
							"import { kitajsPlugin } from '@ecopages/kitajs';",
							"import { Processor } from '@ecopages/core/processor';",
							`appendFileSync(${JSON.stringify(configLog)}, 'x');`,
							'class CountingProcessor extends Processor {',
							"\tconstructor() { super({ name: 'counting-processor' }); }",
							`\toverride async setup() { appendFileSync(${JSON.stringify(setupLog)}, 'x'); }`,
							'}',
						].join('\n'),
					)
					.replace(
						'integrations: [kitajsPlugin()],',
						'integrations: [kitajsPlugin()],\n\tprocessors: [new CountingProcessor()],',
					),
			);
			const dev = await startDev(appDir, runtime);
			const first = await dev.report();

			appendFileSync(configPath, '\n// restart\n');
			await dev.restartedFrom(first.pid);

			expect(readFileSync(appLog, 'utf8'), dev.output()).toBe('xx');
			expect(readFileSync(configLog, 'utf8'), dev.output()).toBe('xx');
			expect(readFileSync(setupLog, 'utf8'), dev.output()).toBe('xx');
		},
	);

	it.each(runtimes)(
		'gives the config its own copy of a module a Page and app.ts share, on %s',
		{ timeout: 90_000 },
		async (runtime) => {
			const appDir = createApp();
			const configInstance = path.join(appDir, 'config-instance.txt');
			writeFileSync(
				path.join(appDir, 'src/lib/site-origin.ts'),
				"export const instanceId = crypto.randomUUID();\nexport const SITE_ORIGIN = 'http://localhost:4623';\n",
			);
			prependTo(
				path.join(appDir, 'eco.config.ts'),
				`import { writeFileSync } from 'node:fs';\nimport { instanceId } from './src/lib/site-origin';\nwriteFileSync(${JSON.stringify(configInstance)}, instanceId);`,
			);
			writeFileSync(
				path.join(appDir, 'src/pages/origin.kita.tsx'),
				"import { eco } from '@ecopages/core';\nimport { instanceId } from '../lib/site-origin';\n\nexport default eco.page({ cache: 'dynamic', render: () => <pre id=\"origin\">{instanceId}</pre> });\n",
			);
			const entry = path.join(appDir, 'app.ts');
			prependTo(entry, "import { instanceId } from './src/lib/site-origin';");
			writeFileSync(
				entry,
				readFileSync(entry, 'utf8').replace(
					'await app.start();',
					"app.get('/origin-app', ({ response }) => response.json({ instanceId }));\n\nawait app.start();",
				),
			);
			const dev = await startDev(appDir, runtime);

			const page = await (await dev.get('/origin')).text();
			const fromApp = ((await (await dev.get('/origin-app')).json()) as { instanceId: string }).instanceId;
			const pageInstance = page.match(/<pre id="origin">([^<]+)<\/pre>/u)?.[1];

			expect(pageInstance, page).toBe(fromApp);
			expect(readFileSync(configInstance, 'utf8')).not.toBe(fromApp);
		},
	);

	it('writes no file under the dist folder', { timeout: 90_000 }, async () => {
		const appDir = createApp();
		const dev = await startDev(appDir, 'node');

		for (const pathname of ['/explicit', '/dynamic', '/other', '/shared', '/handler-view', '/api/a']) {
			expect((await dev.get(pathname)).status, pathname).toBe(200);
		}

		const distDir = path.join(appDir, 'dist');
		const files = existsSync(distDir)
			? readdirSync(distDir, { recursive: true, withFileTypes: true }).filter((entry) => !entry.isDirectory())
			: [];
		expect(files.map((entry) => path.join(entry.parentPath, entry.name))).toEqual([]);
	});

	it.each(runtimes)('runs a server module that calls require, on %s', { timeout: 90_000 }, async (runtime) => {
		const appDir = createApp();
		writeFileSync(
			path.join(appDir, 'src/lib/uses-require.server.ts'),
			"export function separator(): string {\n\treturn require('node:path').sep;\n}\n",
		);
		writeFileSync(
			path.join(appDir, 'src/pages/require.kita.tsx'),
			"import { eco } from '@ecopages/core';\nimport { separator } from '../lib/uses-require.server';\n\nexport default eco.page({ cache: 'dynamic', render: () => <pre id=\"sep\">{separator()}</pre> });\n",
		);
		const dev = await startDev(appDir, runtime);

		const response = await dev.get('/require');

		expect(response.status, dev.output()).toBe(200);
		expect(await response.text()).toContain('<pre id="sep">');
	});

	it('names the source file of a Page in a stack, on node', { timeout: 90_000 }, async () => {
		const appDir = createApp();
		writeFileSync(
			path.join(appDir, 'src/pages/stack.kita.tsx'),
			"import { eco } from '@ecopages/core';\n\nexport default eco.page({\n\tcache: 'dynamic',\n\trender: () => {\n\t\tconst stack = new Error('probe').stack ?? '';\n\t\treturn <pre id=\"stack\">{stack}</pre>;\n\t},\n});\n",
		);
		const dev = await startDev(appDir, 'node');

		const body = await (await dev.get('/stack')).text();

		expect(body.replaceAll('\\', '/')).toMatch(/src\/pages\/stack\.kita\.tsx:6/u);
	});

	it.each(runtimes)(
		'restarts when a file the config imports changes, and reads it next to its source, on %s',
		{ timeout: 120_000 },
		async (runtime) => {
			const appDir = createApp();
			writeFileSync(path.join(appDir, 'src/lib/origin.txt'), 'First title');
			writeFileSync(
				path.join(appDir, 'src/lib/site-origin.ts'),
				"import { readFileSync } from 'node:fs';\n\nexport const SITE_TITLE = readFileSync(new URL('./origin.txt', import.meta.url), 'utf8');\n",
			);
			const configPath = path.join(appDir, 'eco.config.ts');
			writeFileSync(
				configPath,
				readFileSync(configPath, 'utf8')
					.replace(
						"import { kitajsPlugin } from '@ecopages/kitajs';",
						"import { kitajsPlugin } from '@ecopages/kitajs';\nimport { SITE_TITLE } from './src/lib/site-origin';",
					)
					.replace(
						'integrations: [kitajsPlugin()],',
						'integrations: [kitajsPlugin()],\n\tdefaultMetadata: { title: SITE_TITLE },',
					),
			);
			const dev = await startDev(appDir, runtime);
			const first = await dev.report();
			expect(await (await dev.get('/dynamic')).text()).toContain('<title>First title</title>');

			writeFileSync(path.join(appDir, 'src/lib/origin.txt'), 'Second title');
			appendFileSync(path.join(appDir, 'src/lib/site-origin.ts'), '\n// changed\n');
			await dev.restartedFrom(first.pid);

			expect(await (await dev.get('/dynamic')).text()).toContain('<title>Second title</title>');
		},
	);

	it('restarts and reads the new value when .env.local changes', { timeout: 120_000 }, async () => {
		const appDir = createApp();
		writeFileSync(path.join(appDir, '.env.local'), 'DEV_VALUE=first\n');
		const dev = await startDev(appDir, 'node');
		const first = await dev.report();
		expect(first.value).toBe('first');

		writeFileSync(path.join(appDir, '.env.local'), 'DEV_VALUE=second\n');
		const restarted = await dev.restartedFrom(first.pid);

		expect(restarted.value).toBe('second');
	});

	type ConfigChoice = { runtime: 'node' | 'bun'; how: string; args: string[]; env: Record<string, string> };
	it.each<ConfigChoice>([
		{ runtime: 'node' as const, how: '--config', args: ['--config', 'site.config.ts'], env: {} },
		{
			runtime: 'node' as const,
			how: 'ECOPAGES_CONFIG_FILE',
			args: [],
			env: { ECOPAGES_CONFIG_FILE: 'site.config.ts' },
		},
		...(hasBun
			? [{ runtime: 'bun' as const, how: '--config', args: ['--config', 'site.config.ts'], env: {} }]
			: []),
	])('starts with the config chosen by $how, on $runtime', { timeout: 90_000 }, async ({ runtime, args, env }) => {
		const appDir = createApp();
		const configPath = path.join(appDir, 'eco.config.ts');
		writeFileSync(path.join(appDir, 'site.config.ts'), readFileSync(configPath, 'utf8'));
		rmSync(configPath);
		const dev = await startDev(appDir, runtime, { args, env });

		expect((await dev.get('/explicit')).status, dev.output()).toBe(200);
	});

	it.each(runtimes)(
		'restarts when a helper app.ts imports changes, and every consumer reports the new module once, on %s',
		{ timeout: 120_000 },
		async (runtime) => {
			const appDir = createApp();
			const dev = await startDev(appDir, runtime);
			const first = await dev.report();
			const statePath = path.join(appDir, 'src/lib/state.server.ts');

			writeFileSync(statePath, readFileSync(statePath, 'utf8').replace('counter = 0;', 'counter = 7;'));
			await dev.restartedFrom(first.pid);

			const explicit = (await (await dev.get('/explicit')).json()) as { counter: number; evaluations: number };
			const endpoint = (await (await dev.get('/api/a')).json()) as { counter: number; evaluations: number };
			expect([explicit.counter, endpoint.counter]).toEqual([7, 7]);
			expect([explicit.evaluations, endpoint.evaluations]).toEqual([1, 1]);
		},
	);

	/** Adds `src/lib/label.server.ts`, which only routes import, and a Page that shows it beside the shared state. */
	function addLabelPage(appDir: string): string {
		const labelPath = path.join(appDir, 'src/lib/label.server.ts');
		writeFileSync(labelPath, "export const label = 'first';\n");
		writeFileSync(
			path.join(appDir, 'src/pages/label.kita.tsx'),
			[
				"import { eco } from '@ecopages/core';",
				"import { HttpError } from '@ecopages/core/errors';",
				"import { label } from '../lib/label.server';",
				"import { describeState } from '../lib/state.server';",
				'',
				'export default eco.page({',
				"\tcache: 'dynamic',",
				'\trender: () => <pre id="label">{JSON.stringify({ label, ...describeState(\'label\', HttpError) })}</pre>,',
				'});',
				'',
			].join('\n'),
		);
		return labelPath;
	}

	type LabelState = { label: string; storeId: string; evaluations: number };

	async function readLabel(dev: { get: (pathname: string) => Promise<Response> }): Promise<LabelState> {
		const html = await (await dev.get('/label')).text();
		const match = html.match(/<pre id="label">([^<]*)<\/pre>/u);
		if (!match?.[1]) throw new Error(`/label did not render:\n${html.slice(0, 500)}`);
		return JSON.parse(match[1].replaceAll('&quot;', '"').replaceAll('&#34;', '"')) as LabelState;
	}

	it.each(runtimes)(
		'applies an edit to a helper only routes import without a restart, keeping the instances app.ts shares, on %s',
		{ timeout: 120_000 },
		async (runtime) => {
			const appDir = createApp();
			const labelPath = addLabelPage(appDir);
			const dev = await startDev(appDir, runtime);
			const { pid } = await dev.report();
			const before = await readLabel(dev);
			const explicit = (await (await dev.get('/explicit')).json()) as { storeId: string };

			writeFileSync(labelPath, "export const label = 'second';\n");
			await expect.poll(async () => (await readLabel(dev)).label, { timeout: 30_000 }).toBe('second');

			const after = await readLabel(dev);
			expect((await dev.report()).pid).toBe(pid);
			expect(after.storeId).toBe(before.storeId);
			expect(after.storeId).toBe(explicit.storeId);
			expect(after.evaluations).toBe(1);
		},
	);

	it.each(runtimes)(
		'keeps the instance of a module only an untouched route imports across an edit to another route, on %s',
		{ timeout: 120_000 },
		async (runtime) => {
			const appDir = createApp();
			const labelPath = addLabelPage(appDir);
			writeFileSync(
				path.join(appDir, 'src/lib/untouched.server.ts'),
				'export const instanceId = crypto.randomUUID();\n',
			);
			writeFileSync(
				path.join(appDir, 'src/pages/untouched.kita.tsx'),
				"import { eco } from '@ecopages/core';\nimport { instanceId } from '../lib/untouched.server';\n\nexport default eco.page({ cache: 'dynamic', render: () => <pre id=\"untouched\">{instanceId}</pre> });\n",
			);
			const readUntouched = async () =>
				(await (await dev.get('/untouched')).text()).match(/<pre id="untouched">([^<]+)<\/pre>/u)?.[1];
			const dev = await startDev(appDir, runtime);
			const { pid } = await dev.report();
			const before = await readUntouched();
			await readLabel(dev);

			writeFileSync(labelPath, "export const label = 'second';\n");
			await expect.poll(async () => (await readLabel(dev)).label, { timeout: 30_000 }).toBe('second');

			expect(before).toMatch(/^[0-9a-f-]{36}$/u);
			expect(await readUntouched()).toBe(before);
			expect((await dev.report()).pid).toBe(pid);
		},
	);

	it(
		'keeps serving the last good graph while a route does not build, then applies the fix',
		{ timeout: 120_000 },
		async () => {
			const appDir = createApp();
			const dev = await startDev(appDir, 'node');
			const { pid } = await dev.report();
			const otherPath = path.join(appDir, 'src/pages/other.kita.tsx');
			const original = readFileSync(otherPath, 'utf8');
			const storeId = readDynamic(await (await dev.get('/dynamic')).text());
			expect((await dev.get('/other')).status).toBe(200);

			writeFileSync(otherPath, `${original}\nexport const broken = ;\n`);
			await expect
				.poll(
					async () => {
						await dev.get('/other');
						return dev.output().includes('src/pages/other.kita.tsx');
					},
					{ timeout: 30_000 },
				)
				.toBe(true);
			const whileBroken = await dev.get('/dynamic');
			expect(whileBroken.status, dev.output()).toBe(200);
			expect(readDynamic(await whileBroken.text())).toBe(storeId);
			expect((await dev.get('/other')).status).toBe(200);

			writeFileSync(otherPath, original.replace('</', ' fixed</'));
			await expect
				.poll(async () => (await (await dev.get('/other')).text()).includes(' fixed</'), { timeout: 30_000 })
				.toBe(true);
			expect((await dev.report()).pid).toBe(pid);
		},
	);

	it('restarts the child on every server change under dev:watch', { timeout: 120_000 }, async () => {
		const appDir = createApp();
		const labelPath = addLabelPage(appDir);
		const dev = await startDev(appDir, 'node', { command: 'dev:watch' });
		const { pid } = await dev.report();
		expect((await readLabel(dev)).label).toBe('first');

		writeFileSync(labelPath, "export const label = 'second';\n");
		await dev.restartedFrom(pid);

		expect((await readLabel(dev)).label).toBe('second');
	});

	it("serves a Processor's new data through its virtual module without a restart", { timeout: 120_000 }, async () => {
		const appDir = createApp();
		const notesDir = path.join(appDir, 'src/notes');
		mkdirSync(notesDir);
		writeFileSync(path.join(notesDir, 'a.note'), 'a');
		const configPath = path.join(appDir, 'eco.config.ts');
		writeFileSync(
			configPath,
			readFileSync(configPath, 'utf8')
				.replace(
					"import { kitajsPlugin } from '@ecopages/kitajs';",
					[
						"import { readdirSync } from 'node:fs';",
						"import { kitajsPlugin } from '@ecopages/kitajs';",
						"import { Processor } from '@ecopages/core/processor';",
						`const notesDir = ${JSON.stringify(notesDir)};`,
						'let notes: string[] = [];',
						'const readNotes = () => (notes = readdirSync(notesDir).sort());',
						'class NotesProcessor extends Processor {',
						'\tconstructor() {',
						"\t\tsuper({ name: 'notes-processor', capabilities: [{ kind: 'image', extensions: ['*.note'] }], watch: { paths: [notesDir], extensions: ['.note'], onChanges: async () => void readNotes() } });",
						'\t}',
						'\toverride async setup() { readNotes(); }',
						"\toverride plugins() { return [{ name: 'app-notes', setup(build) { build.module('app:notes', () => ({ contents: `export const notes = ${JSON.stringify(notes)};`, loader: 'ts' })); } }]; }",
						'}',
					].join('\n'),
				)
				.replace(
					'integrations: [kitajsPlugin()],',
					'integrations: [kitajsPlugin()],\n\tprocessors: [new NotesProcessor()],',
				),
		);
		writeFileSync(
			path.join(appDir, 'src/pages/notes.kita.tsx'),
			"import { eco } from '@ecopages/core';\nimport { notes } from 'app:notes';\n\nexport default eco.page({ cache: 'dynamic', render: () => <pre id=\"notes\">{notes.join(',')}</pre> });\n",
		);
		const dev = await startDev(appDir, 'node');
		const { pid } = await dev.report();
		const readNotes = async () => (await (await dev.get('/notes')).text()).match(/<pre id="notes">([^<]*)</u)?.[1];
		expect(await readNotes(), dev.output()).toBe('a.note');

		writeFileSync(path.join(notesDir, 'b.note'), 'b');

		await expect.poll(readNotes, { timeout: 30_000 }).toBe('a.note,b.note');
		expect((await dev.report()).pid).toBe(pid);
	});

	it(
		'serves a Page once it is created and answers 404 once it is deleted, without a restart',
		{ timeout: 120_000 },
		async () => {
			const appDir = createApp();
			const dev = await startDev(appDir, 'node');
			const { pid } = await dev.report();
			const pagePath = path.join(appDir, 'src/pages/new.kita.tsx');
			expect((await dev.get('/new')).status).toBe(404);

			writeFileSync(
				pagePath,
				"import { eco } from '@ecopages/core';\n\nexport default eco.page({ cache: 'dynamic', render: () => <p id=\"new\">new</p> });\n",
			);
			await expect.poll(async () => (await dev.get('/new')).status, { timeout: 30_000 }).toBe(200);
			rmSync(pagePath);
			await expect.poll(async () => (await dev.get('/new')).status, { timeout: 30_000 }).toBe(404);

			expect((await dev.report()).pid).toBe(pid);
		},
	);
});

function readDynamic(html: string): string {
	const match = html.match(/<pre id="state">([^<]*)<\/pre>/u);
	if (!match?.[1]) throw new Error(`The Dynamic Page did not render its state:\n${html.slice(0, 500)}`);
	return (JSON.parse(match[1].replaceAll('&quot;', '"').replaceAll('&#34;', '"')) as { storeId: string }).storeId;
}
