import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRecordingFileSystem, fileSystem, installFileSystem, nodeFs } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { isPathInside } from '../utils/path-containment.ts';
import { createAppFromServerGraph } from './create-app-from-server-graph.ts';

const repoRoot = path.fromFileUrl(new URL('../../../../', import.meta.url));
const cliPath = path.join(repoRoot, 'packages/ecopages/bin/cli.js');

/** The Pages the fixture renders, by request path, with the file the build exported each one to. */
const pages = {
	'/': 'index.html',
	'/alpha/': 'alpha/index.html',
	'/beta/': 'beta/index.html',
	'/linked/': 'linked/index.html',
	'/lit/': 'lit/index.html',
	'/plain/': 'plain/index.html',
	'/card/': 'card/index.html',
	'/guide/intro/': 'guide/intro/index.html',
	'/chain/': 'chain/index.html',
	'/package-declared/': 'package-declared/index.html',
	'/package-imported/': 'package-imported/index.html',
};

/** The Dynamic Pages of the fixture, which the build does not export, so start renders what no file holds. */
const dynamicPages = ['/dynamic/', '/dynamic-reordered/'];

/**
 * The fixture app, its source folder written as `src/` and placed at the layout's `srcDir` ({@link inSourceFolder}),
 * with:
 * - a `package.json` that declares the packages the app imports, as an app does;
 * - `index.tsx`, whose `dependencies()` result the build packages into one Page stylesheet, while `alpha.tsx` and
 *   `beta.tsx` make the build record each of those stylesheets on its own as well;
 * - a Html template and a Page route that are symlinks to files elsewhere in the source folder, a Page reached through a
 *   chain of two symlinks, a folder of Pages that is a symlink to a folder there, and a component, with a stylesheet,
 *   in a folder that is a symlink to a folder there;
 * - a Lit Page, so rendering activates an Integration whose global script lives in an installed package;
 * - an HTML Page with an inline stylesheet, which the build compiles to a module of its own;
 * - two Dynamic Pages, one whose stylesheets come in the order `index.tsx` declares, one in another order. The build
 *   plans each and records the Page stylesheet it bundles for it, so start replays one link for each.
 */
const sources: Record<string, string> = {
	'package.json': JSON.stringify({
		name: 'sealed-start-app',
		private: true,
		type: 'module',
		dependencies: Object.fromEntries(
			[
				'@ecopages/core',
				'@ecopages/ecopages-jsx',
				'@ecopages/jsx',
				'@ecopages/lit',
				'lit',
				'prosemirror-gapcursor',
			].map((name) => [name, '*']),
		),
	}),
	'tsconfig.json': JSON.stringify({
		compilerOptions: {
			jsx: 'react-jsx',
			jsxImportSource: '@ecopages/jsx',
			module: 'ESNext',
			moduleResolution: 'bundler',
			target: 'ES2024',
			allowImportingTsExtensions: true,
			noEmit: true,
		},
	}),
	'src/shell/frame.tsx': [
		"import { eco } from '@ecopages/core';",
		"import type { JsxRenderable } from '@ecopages/jsx';",
		'export default eco.html<JsxRenderable>({',
		'\trender: ({ children }) => (<html><head><title>Sealed</title></head><body data-shell="frame">{children as \'safe\'}</body></html>),',
		'});',
	].join('\n'),
	'src/styles/alpha.css': '.alpha { color: red; }\n',
	'src/styles/beta.css': '.beta { color: blue; }\n',
	'src/styles/gamma.css': '.gamma { color: teal; }\n',
	'src/pages/dynamic-query.tsx': [
		"import { eco } from '@ecopages/core';",
		'const lists: Record<string, string[]> = {',
		"\tpair: ['../styles/alpha.css', '../shared/components/card.css'],",
		"\tunbuilt: ['../styles/alpha.css', '../styles/gamma.css'],",
		'};',
		'export default eco.page({',
		"\tcache: 'dynamic',",
		"\tdependencies: ({ query }) => ({ stylesheets: lists[String(query?.list)] ?? ['../styles/alpha.css', '../styles/beta.css'] }),",
		'\trender: () => <main>query</main>,',
		'});',
	].join('\n'),
	'src/pages/index.tsx': [
		"import { eco } from '@ecopages/core';",
		'export default eco.page({',
		"\tdependencies: () => ({ stylesheets: ['../styles/alpha.css', '../styles/beta.css'] }),",
		'\trender: () => <main>bundled</main>,',
		'});',
	].join('\n'),
	'src/pages/alpha.tsx': [
		"import { eco } from '@ecopages/core';",
		"export default eco.page({ dependencies: { stylesheets: ['../styles/alpha.css'] }, render: () => <main>alpha</main> });",
	].join('\n'),
	'src/pages/beta.tsx': [
		"import { eco } from '@ecopages/core';",
		"export default eco.page({ dependencies: { stylesheets: ['../styles/beta.css'] }, render: () => <main>beta</main> });",
	].join('\n'),
	'src/pages/lit.lit.tsx': [
		"import { eco, type EcoPagesElement } from '@ecopages/core';",
		"import { html } from 'lit';",
		'export default eco.page({ render: () => html`<main>lit</main>` as unknown as EcoPagesElement });',
	].join('\n'),
	'src/pages/plain.html': '<style>.plain { color: green; }</style><main>plain</main>\n',
	'src/pages/dynamic.tsx': [
		"import { eco } from '@ecopages/core';",
		'export default eco.page({',
		"\tcache: 'dynamic',",
		"\tdependencies: () => ({ stylesheets: ['../styles/alpha.css', '../styles/beta.css'] }),",
		'\trender: () => <main>dynamic</main>,',
		'});',
	].join('\n'),
	'src/pages/dynamic-reordered.tsx': [
		"import { eco } from '@ecopages/core';",
		'export default eco.page({',
		"\tcache: 'dynamic',",
		"\tdependencies: () => ({ stylesheets: ['../styles/beta.css', '../styles/alpha.css'] }),",
		'\trender: () => <main>dynamic reordered</main>,',
		'});',
	].join('\n'),
	'src/pages/card.tsx': [
		"import { eco } from '@ecopages/core';",
		"import { Card } from '../components/card.tsx';",
		'export default eco.page({ dependencies: { components: [Card] }, render: () => <main>{Card({})}</main> });',
	].join('\n'),
	'src/shared/components/card.tsx': [
		"import { eco } from '@ecopages/core';",
		'export const Card = eco.component({ dependencies: { stylesheets: [\'./card.css\'] }, render: () => <p class="card">card</p> });',
	].join('\n'),
	'src/shared/components/card.css': '.card { color: purple; }\n',
	'src/pages/package-declared.tsx': [
		"import { eco } from '@ecopages/core';",
		"export default eco.page({ dependencies: () => ({ stylesheets: ['../styles/alpha.css', '<root>/node_modules/prosemirror-gapcursor/style/gapcursor.css'] }), render: () => <main>declared</main> });",
	].join('\n'),
	'src/pages/package-imported.tsx': [
		"import { eco } from '@ecopages/core';",
		"import { GapNote } from '../shared/gap-note.tsx';",
		"export default eco.page({ dependencies: () => ({ stylesheets: ['../styles/alpha.css'], components: [GapNote] }), render: () => <main>{GapNote({})}</main> });",
	].join('\n'),
	'src/shared/gap-note.tsx': [
		"import 'prosemirror-gapcursor/style/gapcursor.css';",
		"import { eco } from '@ecopages/core';",
		'export const GapNote = eco.component({ render: () => <p class="gap">gap</p> });',
	].join('\n'),
	'src/shared/guide/intro.tsx': [
		"import { eco } from '@ecopages/core';",
		"export default eco.page({ dependencies: { stylesheets: ['../../styles/alpha.css'] }, render: () => <main>guide</main> });",
	].join('\n'),
	'src/shared/chain-page.tsx': [
		"import { eco } from '@ecopages/core';",
		'export default eco.page({ render: () => <main>chain</main> });',
	].join('\n'),
	'src/shared/linked-page.tsx': [
		"import { eco } from '@ecopages/core';",
		'export default eco.page({ render: () => <main>linked</main> });',
	].join('\n'),
};

const symlinks: Record<string, string> = {
	'src/includes/html.tsx': '../shell/frame.tsx',
	'src/pages/linked.tsx': '../shared/linked-page.tsx',
	'src/components': 'shared/components',
	'src/pages/guide': '../shared/guide',
	'src/links/chain-hop.tsx': '../shared/chain-page.tsx',
	'src/pages/chain.tsx': '../links/chain-hop.tsx',
};

/** The install the fixture links as its `node_modules`: pnpm's flat folder of every workspace dependency. */
const installedModules = path.join(repoRoot, 'node_modules/.pnpm/node_modules');

/**
 * Where the fixture puts its source folder (`srcDir`) and its config file, relative to the root. A config outside the
 * root's top folder is built with `--config` and named by the entry's `createApp({ configFile })`. A source folder
 * beside the root is a named package the root does not install, referenced by path. `runtime` runs the build, Node by
 * default.
 */
type Layout = { srcDir: string; configFile: string; standalone?: boolean; runtime?: 'node' | 'bun' };

/**
 * The fixture's config, with `srcDir` set when the source folder is not the default `src`, and opting out of the
 * standalone build unless `standalone` says otherwise.
 */
function ecoConfig({ srcDir, configFile, standalone }: Layout): string {
	const options = `${srcDir === 'src' ? '' : ` srcDir: '${srcDir}',`}${standalone ? '' : ' build: { standalone: false },'}`;
	const rootDir = path.dirname(configFile) === '.' ? 'import.meta.dirname' : '`${import.meta.dirname}/..`';
	return [
		"import { defineConfig } from '@ecopages/core/config';",
		"import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';",
		"import { litPlugin } from '@ecopages/lit';",
		`export default defineConfig(() => ({ rootDir: ${rootDir},${options} integrations: [ecopagesJsxPlugin(), litPlugin()] }));`,
	].join('\n');
}

/**
 * The fixture's server entry, naming the config file when the CLI is given one. `/env` answers `NODE_ENV` as the
 * entry's first import read it, before any module of the app ran, and as it is when the request comes.
 */
function appEntry({ configFile }: Layout): string {
	const options = configFile === 'eco.config.ts' ? '' : `{ configFile: '${configFile}' }`;
	return [
		"import { modeAtImport } from './runtime-mode.ts';",
		"import { createApp } from '@ecopages/core/create-app';",
		`const app = await createApp(${options});`,
		"app.get('/health', () => new Response('ok'));",
		"app.get('/env', () => new Response(`${modeAtImport} ${process.env.NODE_ENV ?? 'unset'}`));",
		'await app.start();',
	].join('\n');
}

/**
 * The content of the fixture file at `target` in `appDir`: `source` with each `<root>/` written as the path from the
 * file's folder to the root, so a declaration names the root's `node_modules` in every layout.
 */
function writtenAt(source: string, target: string, appDir: string): string {
	const toRoot = path.relative(path.dirname(target), appDir) || '.';
	return source.replaceAll('<root>/', `${toRoot}/`);
}

/** The fixture path of `file`, a path of {@link sources} or {@link symlinks}, with its `src/` folder at `srcDir`. */
function inSourceFolder(file: string, srcDir: string): string {
	return file.startsWith('src/') ? path.join(srcDir, file.slice('src/'.length)) : file;
}

/** Writes the fixture in `layout`, builds it, and returns its root. */
function buildFixture(layout: Layout): string {
	const { srcDir, configFile, runtime = 'node' } = layout;
	if (!fileSystem.exists(installedModules)) {
		throw new Error(`The sealed-start fixture links ${installedModules}, which is missing. Run \`pnpm install\`.`);
	}
	const appDir = path.join(path.fromNative(mkdtempSync(path.join(repoRoot, '.sealed-start-'))), 'app');
	mkdirSync(appDir);
	symlinkSync(installedModules, path.join(appDir, 'node_modules'), 'dir');
	const sourceRoot = path.resolve(appDir, srcDir);
	if (!isPathInside(sourceRoot, appDir)) {
		mkdirSync(sourceRoot, { recursive: true });
		writeFileSync(path.join(sourceRoot, 'package.json'), JSON.stringify({ name: 'shared-site', type: 'module' }));
		writeFileSync(path.join(sourceRoot, 'tsconfig.json'), sources['tsconfig.json']!);
		symlinkSync(installedModules, path.join(sourceRoot, 'node_modules'), 'dir');
	}
	const files = {
		...sources,
		'app.ts': appEntry(layout),
		'runtime-mode.ts': "export const modeAtImport = process.env.NODE_ENV ?? 'unset';",
	};
	for (const [file, content] of Object.entries(files)) {
		const target = path.join(appDir, inSourceFolder(file, srcDir));
		mkdirSync(path.dirname(target), { recursive: true });
		writeFileSync(target, writtenAt(content, target, appDir));
	}
	writeFileSync(path.join(appDir, configFile), ecoConfig(layout));
	for (const [link, target] of Object.entries(symlinks)) {
		const linkPath = path.join(appDir, inSourceFolder(link, srcDir));
		mkdirSync(path.dirname(linkPath), { recursive: true });
		symlinkSync(target, linkPath);
	}
	const configArgs = configFile === 'eco.config.ts' ? [] : ['--config', configFile];
	const built = spawnSync(process.execPath, [cliPath, 'build', '--runtime', runtime, ...configArgs], {
		cwd: appDir,
		env: { ...process.env, VITEST: '', NODE_ENV: 'production' },
		encoding: 'utf8',
		timeout: 180_000,
	});
	expect(built.status, `${built.stdout}\n${built.stderr}`).toBe(0);
	return appDir;
}

/**
 * Removes everything from `appDir` but the build and the install, and the source folder of `layout` when it lies
 * beside the root, as a deploy that ships only the build and the install does.
 */
function removeSourceTree(appDir: string, layout: Layout): void {
	for (const entry of readdirSync(appDir)) {
		if (entry !== 'dist' && entry !== 'node_modules')
			rmSync(path.join(appDir, entry), { recursive: true, force: true });
	}
	const sourceRoot = path.resolve(appDir, layout.srcDir);
	if (!isPathInside(sourceRoot, appDir)) rmSync(sourceRoot, { recursive: true, force: true });
}

/**
 * Whether `file` is in a package folder that `nodeModules` links to: a workspace package the install links, which a
 * published install would hold under `node_modules` itself.
 *
 * @remarks
 * It reads through `nodeFs`, not the installed file system, so its own probes are not recorded.
 */
function isInLinkedPackage(file: string, nodeModules: string): boolean {
	for (let dir = path.dirname(file); dir !== path.dirname(dir); dir = path.dirname(dir)) {
		const manifest = path.join(dir, 'package.json');
		if (!nodeFs.exists(manifest)) continue;
		const { name } = JSON.parse(nodeFs.readFileSync(manifest)) as { name?: string };
		const installed = name ? path.join(nodeModules, name) : undefined;
		return installed !== undefined && nodeFs.exists(installed) && nodeFs.realpath(installed) === dir;
	}
	return false;
}

/**
 * Serves every path the process reads or probes from Node's file system and records the ones outside `distDir` and
 * outside the installed packages: a `node_modules` folder, or a package folder the app's `node_modules` links to. It
 * records apart each `node_modules` folder the process lists, which a start keying a package file need not.
 *
 * @remarks
 * It records every path argument of every method, the patterns of a glob included, resolved against the glob's `cwd`.
 * Module loads through Node's loader or `createRequire` do not go through `@ecopages/file-system`, so it cannot see
 * them.
 */
function guardOutsideDist(distDir: string): {
	touched: () => string[];
	listedNodeModules: () => string[];
	restore: () => void;
} {
	const nodeModules = path.join(path.dirname(distDir), 'node_modules');
	const recording = createRecordingFileSystem(nodeFs);
	const globPatterns: string[] = [];
	const listed: string[] = [];
	const restore = installFileSystem({
		...recording,
		readdir: (dir, options) => {
			if (path.resolve(dir).split('/').includes('node_modules')) listed.push(path.resolve(dir));
			return recording.readdir(dir, options);
		},
		glob: (patterns, options) => {
			globPatterns.push(...patterns.map((pattern) => path.resolve(options?.cwd ?? path.cwd(), pattern)));
			return recording.glob(patterns, options);
		},
	});
	return {
		touched: () =>
			[...new Set([...recording.recordedPaths, ...globPatterns].map((file) => path.resolve(file)))].filter(
				(file) =>
					!isPathInside(file, distDir) &&
					!file.split('/').includes('node_modules') &&
					!isInLinkedPackage(file, nodeModules),
			),
		listedNodeModules: () => listed,
		restore,
	};
}

/**
 * Starts the build in `distDir` in this process, as `ecopages start` runs the graph's `app.mjs` from the folder
 * holding `distDir`, answers `requests` with it, and fails on any read outside `distDir` but in a `node_modules`
 * folder.
 */
async function fetchSealedStart(
	distDir: string,
	requests: readonly string[],
	layout: Layout,
): Promise<Record<string, string>> {
	const serverDir = path.join(distDir, 'server');
	vi.stubEnv('NODE_ENV', 'production');
	const cwd = path.cwd();
	process.chdir(path.dirname(distDir));
	const guard = guardOutsideDist(distDir);
	try {
		await using app = await createAppFromServerGraph(
			{
				url: path.toFileUrl(serverDir).href,
				cwd: '../..',
				sourceConfig: path.relative(serverDir, path.join(path.dirname(distDir), layout.configFile)),
			},
			layout.configFile === 'eco.config.ts' ? {} : { configFile: layout.configFile },
		);
		const rendered: Record<string, string> = {};
		for (const request of requests) {
			const response = await app.fetch(new Request(`http://localhost:3000${request}`));
			rendered[request] = `${response.status} ${await response.text()}`;
		}
		expect(guard.touched()).toEqual([]);
		expect(guard.listedNodeModules()).toEqual([]);
		return rendered;
	} finally {
		guard.restore();
		process.chdir(cwd);
		vi.unstubAllEnvs();
	}
}

/** Renders every fixture Page at a sealed start of the build in `distDir` ({@link fetchSealedStart}). */
function renderSealedStart(distDir: string, layout: Layout): Promise<Record<string, string>> {
	return fetchSealedStart(distDir, [...Object.keys(pages), ...dynamicPages], layout);
}

/** The `href` of every stylesheet link of a rendered document, in order. */
function stylesheetLinks(html: string | undefined): string[] {
	return [...(html ?? '').matchAll(/<link\b[^>]*rel="stylesheet"[^>]*>/g)].map(
		([link]) => link.match(/href="([^"]+)"/)?.[1] ?? link,
	);
}

function readBuildRenders(distDir: string): Record<string, string> {
	return Object.fromEntries(
		Object.entries(pages).map(([pathname, file]) => [
			pathname,
			`200 ${fileSystem.readFileSync(path.join(distDir, 'client', file))}`,
		]),
	);
}

/** A port no server listens on now. */
async function freePort(): Promise<number> {
	const server = createServer();
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const address = server.address();
	await new Promise<void>((resolve) => server.close(() => resolve()));
	if (typeof address !== 'object' || address === null) throw new Error('No port to listen on.');
	return address.port;
}

/**
 * Runs `command`, Node by default, with `args` in `appDir` on a free port (`ECOPAGES_PORT`), answers `requests` with
 * the server it starts, and stops it. `env` replaces the environment, which is otherwise this process's in production.
 *
 * @throws With the server's output when it does not answer within the deadline.
 */
async function fetchStarted(
	appDir: string,
	args: readonly string[],
	requests: readonly string[],
	{ command = process.execPath, env }: { command?: string; env?: Record<string, string> } = {},
) {
	const port = await freePort();
	const server = spawn(command, args, {
		cwd: appDir,
		env: {
			...(env ?? { ...process.env, VITEST: '', NODE_ENV: 'production' }),
			ECOPAGES_PORT: String(port),
		},
	});
	let output = '';
	server.stdout.on('data', (chunk) => (output += chunk));
	server.stderr.on('data', (chunk) => (output += chunk));
	try {
		await vi
			.waitFor(
				async () => {
					if (server.exitCode !== null) throw new Error(`${args.join(' ')} exited`);
					await fetch(`http://localhost:${port}/`);
				},
				{ timeout: 30_000, interval: 200 },
			)
			.catch((error: unknown) => {
				throw new Error(`${args.join(' ')} did not answer:\n${output}`, { cause: error });
			});
		const answered: Record<string, string> = {};
		for (const request of requests) {
			const response = await fetch(`http://localhost:${port}${request}`);
			answered[request] = `${response.status} ${await response.text()}`;
		}
		return answered;
	} finally {
		await stopServer(server);
	}
}

/**
 * Stops `server` with the processes it started, and waits until it exited.
 *
 * @remarks
 * On Windows `kill()` ends only the process itself, so the server `ecopages start` launched would keep running in the
 * fixture's folder, and keep it from being removed: `taskkill /T` ends the tree.
 */
async function stopServer(server: ChildProcess): Promise<void> {
	if (server.exitCode !== null || server.signalCode !== null) return;
	const exited = new Promise((resolve) => server.once('exit', resolve));
	if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F']);
	else server.kill();
	await exited;
}

describe.each<Layout>([
	{ srcDir: 'src', configFile: 'eco.config.ts' },
	{ srcDir: '.', configFile: 'eco.config.ts' },
	{ srcDir: 'src', configFile: 'src/eco.config.ts' },
	{ srcDir: '../shared-site', configFile: 'eco.config.ts' },
])('a sealed start of a real build with srcDir $srcDir and config $configFile', (layout) => {
	let appDir: string;

	beforeAll(() => {
		appDir = buildFixture(layout);
	}, 200_000);

	afterAll(() => {
		if (appDir) rmSync(path.dirname(appDir), { recursive: true, force: true });
	});

	it('leaves the server importing the installed packages when the config opts out of a standalone build', () => {
		expect(fileSystem.exists(path.join(appDir, 'dist/server/node_modules'))).toBe(false);
		expect(JSON.parse(fileSystem.readFileSync(path.join(appDir, 'dist/server/manifest.json')))).not.toHaveProperty(
			'standalone',
		);
	});

	it('renders the one Page stylesheet the build packaged', () => {
		const html = fileSystem.readFileSync(path.join(appDir, 'dist/client/index.html'));

		expect(stylesheetLinks(html)).toHaveLength(1);
	});

	it('bundles a package stylesheet a Page declares, and not the same one a Component imports', () => {
		const links = (file: string) =>
			stylesheetLinks(fileSystem.readFileSync(path.join(appDir, 'dist/client', file)));

		const declared = links('package-declared/index.html');
		expect(declared).toHaveLength(1);
		expect(fileSystem.readFileSync(path.join(appDir, 'dist/client', declared[0]!))).toContain(
			'.ProseMirror-gapcursor',
		);
		expect(links('package-imported/index.html')).toHaveLength(2);
	});

	it('serves a list the build never planned one recorded output per stylesheet, warning once, and fails on an unbuilt one without a warning', async () => {
		const links = (file: string) =>
			stylesheetLinks(fileSystem.readFileSync(path.join(appDir, 'dist/client', file)));
		const warn = vi.spyOn(console, 'warn');
		const unplanned = (calls: unknown[][]) =>
			calls.filter((call) => call.some((part) => String(part).includes('never rendered the Page stylesheets')));

		const served = await fetchSealedStart(
			path.join(appDir, 'dist'),
			['/dynamic-query/?list=pair', '/dynamic-query/?list=pair&visit=2', '/dynamic-query/?list=unbuilt'],
			layout,
		);

		expect(served['/dynamic-query/?list=pair']).toMatch(/^200 /);
		expect(stylesheetLinks(served['/dynamic-query/?list=pair'])).toEqual([
			links('alpha/index.html')[0],
			links('card/index.html')[0],
		]);
		expect(served['/dynamic-query/?list=pair&visit=2']).toEqual(served['/dynamic-query/?list=pair']);
		const warnings = unplanned(warn.mock.calls);
		expect(warnings).toHaveLength(1);
		expect(warnings[0]!.join(' ')).toContain('card.css');
		expect(served['/dynamic-query/?list=unbuilt']).toMatch(/^500 /);
	});

	it('renders exactly what the build rendered, with the source tree present, with it removed, and from a copied dist', async () => {
		const distDir = path.join(appDir, 'dist');
		const built = readBuildRenders(distDir);

		const withSource = await renderSealedStart(distDir, layout);
		removeSourceTree(appDir, layout);
		const withoutSource = await renderSealedStart(distDir, layout);
		const copyDir = `${appDir}-copy`;
		cpSync(distDir, path.join(copyDir, 'dist'), { recursive: true });
		symlinkSync(installedModules, path.join(copyDir, 'node_modules'), 'dir');
		const fromCopy = await renderSealedStart(path.join(copyDir, 'dist'), layout);

		const exported = (rendered: Record<string, string>) =>
			Object.fromEntries(Object.keys(pages).map((pathname) => [pathname, rendered[pathname]]));
		const dynamic = (rendered: Record<string, string>) =>
			Object.fromEntries(dynamicPages.map((pathname) => [pathname, rendered[pathname]]));

		expect.soft(exported(withSource)).toEqual(built);
		expect.soft(exported(withoutSource)).toEqual(built);
		expect.soft(exported(fromCopy)).toEqual(built);
		expect.soft(dynamic(withoutSource)).toEqual(dynamic(withSource));
		expect.soft(dynamic(fromCopy)).toEqual(dynamic(withSource));
		expect(withSource['/dynamic/']).toMatch(/^200 /);
		expect(stylesheetLinks(withSource['/dynamic/'])).toEqual(stylesheetLinks(built['/']));
		const reordered = stylesheetLinks(withSource['/dynamic-reordered/']);
		expect(reordered).toHaveLength(1);
		expect(reordered).not.toEqual(stylesheetLinks(built['/']));
	});

	/**
	 * @remarks
	 * Node names the graph's modules by their real path, so the graph's folder is `release/server` while the CLI names
	 * `dist/server/app.mjs`.
	 */
	it.runIf(layout.srcDir === 'src')(
		'starts, through the CLI and directly, from a dist that links to a folder of another name',
		async () => {
			const built = readBuildRenders(path.join(appDir, 'dist'));
			renameSync(path.join(appDir, 'dist'), path.join(appDir, 'release'));
			symlinkSync('release', path.join(appDir, 'dist'), 'dir');
			const requests = Object.keys(pages);

			expect(await fetchStarted(appDir, [cliPath, 'start', '--dist-dir', 'dist'], requests)).toEqual(built);
			expect(await fetchStarted(appDir, ['dist/server/app.mjs'], requests)).toEqual(built);
		},
		90_000,
	);

	it.runIf(layout.srcDir === 'src')(
		'starts, through the CLI and directly, from the folder above the app',
		async () => {
			const release = fileSystem.realpath(path.join(appDir, 'dist'));
			rmSync(path.join(appDir, 'dist'));
			renameSync(release, path.join(appDir, 'dist'));
			const built = readBuildRenders(path.join(appDir, 'dist'));
			const parent = path.dirname(appDir);
			const requests = Object.keys(pages);

			expect(await fetchStarted(parent, [cliPath, 'start', '--dist-dir', 'app/dist'], requests)).toEqual(built);
			expect(
				await fetchStarted(parent, [cliPath, 'start', '--dist-dir', path.join(appDir, 'dist')], requests),
			).toEqual(built);
			expect(await fetchStarted(parent, ['app/dist/server/app.mjs'], requests)).toEqual(built);
		},
		90_000,
	);
});

/** The folders from `dir` up to the root of the file system that hold a `node_modules` folder. */
function nodeModulesAbove(dir: string): string[] {
	const found: string[] = [];
	for (let current = dir; ; current = path.dirname(current)) {
		if (fileSystem.exists(path.join(current, 'node_modules'))) found.push(current);
		if (path.dirname(current) === current) return found;
	}
}

/**
 * The environment of a plain run on a deploy target: no `NODE_ENV`, no `NODE_PATH`, nothing from this process but
 * where to find the runtimes and a home and temporary folder for Bun.
 */
function deployEnv(extra: Record<string, string> = {}): Record<string, string> {
	return {
		PATH: process.env.PATH ?? '',
		HOME: process.env.HOME ?? fileSystem.tempDir(),
		TMPDIR: fileSystem.tempDir(),
		...extra,
	};
}

describe.each<Layout>([
	{ srcDir: 'src', configFile: 'eco.config.ts', standalone: true, runtime: 'node' },
	{ srcDir: 'src', configFile: 'src/eco.config.ts', standalone: true, runtime: 'node' },
	{ srcDir: 'src', configFile: 'eco.config.ts', standalone: true, runtime: 'bun' },
])('a standalone build with config $configFile on $runtime', (layout) => {
	let appDir: string;
	const requests = [...Object.keys(pages), ...dynamicPages];

	beforeAll(() => {
		appDir = buildFixture(layout);
	}, 300_000);

	afterAll(() => {
		if (appDir) rmSync(path.dirname(appDir), { recursive: true, force: true });
	});

	/**
	 * @remarks
	 * The copy sits in the system's temporary folder, outside the repository, with no `node_modules` above it, and runs
	 * with no `NODE_ENV`. Bun runs it with a registry that refuses every connection, so a package the copy lacks fails
	 * instead of being installed from the registry. Every Page renders as the build rendered it, and a dynamic Page
	 * as an in-place `ecopages start` renders it.
	 */
	it('runs a copy of dist/ alone with node and with bun, as a production server that renders what the build did', async () => {
		const distDir = path.join(appDir, 'dist');
		const built = readBuildRenders(distDir);
		const inPlace = await fetchStarted(appDir, [cliPath, 'start'], requests);
		const copyRoot = path.fromNative(
			fileSystem.realpath(fileSystem.mkdtemp(path.join(fileSystem.tempDir(), 'eco-standalone-copy-'))),
		);
		try {
			cpSync(distDir, path.join(copyRoot, 'dist'), { recursive: true });
			expect(nodeModulesAbove(copyRoot)).toEqual([]);
			const expected = { ...inPlace, ...built, '/env': '200 production production' };

			const withNode = await fetchStarted(copyRoot, ['dist/server/app.mjs'], [...requests, '/env'], {
				env: deployEnv(),
			});
			const withBun = await fetchStarted(copyRoot, ['dist/server/app.mjs'], [...requests, '/env'], {
				command: 'bun',
				env: deployEnv({ BUN_CONFIG_REGISTRY: 'http://127.0.0.1:9' }),
			});

			expect.soft(withNode).toEqual(expected);
			expect.soft(withBun).toEqual(expected);
			expect(withNode['/dynamic/']).toMatch(/^200 /);
		} finally {
			rmSync(copyRoot, { recursive: true, force: true });
		}
	}, 120_000);

	/**
	 * @remarks
	 * The graph's real folder is `releases/v1/server`, one level deeper than `dist/server`, so a root or a config
	 * inferred from the graph's folder would land in `releases/`. The bundle owns its layout, and its packages are in
	 * it, so it starts through the CLI and directly, from the app and from the folder above it.
	 */
	it('starts, through the CLI and directly, from a dist that links to a folder at another depth', async () => {
		const built = readBuildRenders(path.join(appDir, 'dist'));
		mkdirSync(path.join(appDir, 'releases'));
		renameSync(path.join(appDir, 'dist'), path.join(appDir, 'releases/v1'));
		symlinkSync('releases/v1', path.join(appDir, 'dist'), 'dir');
		const pagesOnly = Object.keys(pages);
		const parent = path.dirname(appDir);

		expect(await fetchStarted(appDir, [cliPath, 'start', '--dist-dir', 'dist'], pagesOnly)).toEqual(built);
		expect(await fetchStarted(appDir, ['dist/server/app.mjs'], pagesOnly)).toEqual(built);
		expect(await fetchStarted(parent, [cliPath, 'start', '--dist-dir', 'app/dist'], pagesOnly)).toEqual(built);
		expect(await fetchStarted(parent, ['app/dist/server/app.mjs'], pagesOnly)).toEqual(built);
	}, 120_000);
});
