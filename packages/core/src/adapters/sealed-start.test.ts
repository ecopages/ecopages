import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRecordingFileSystem, fileSystem, installFileSystem, nodeFs } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { isPathInside } from '../utils/path-containment.ts';
import { createAppFromServerGraph } from './create-app.ts';

const repoRoot = path.fromFileUrl(new URL('../../../../', import.meta.url));
const cliPath = path.join(repoRoot, 'packages/ecopages/bin/cli.js');

/** The Pages the fixture renders, by request path, with the file the build exported each one to. */
const pages = {
	'/': 'index.html',
	'/alpha': 'alpha.html',
	'/beta': 'beta.html',
	'/linked': 'linked.html',
	'/lit': 'lit.html',
	'/plain': 'plain.html',
};

/**
 * The fixture app, with:
 * - `index.tsx`, whose `dependencies()` result the build packages into one Page stylesheet, while `alpha.tsx` and
 *   `beta.tsx` make the build record each of those stylesheets on its own as well;
 * - a Html template and a Page route that are symlinks to files elsewhere under `src/`;
 * - a Lit Page, so rendering activates an Integration whose global script lives in an installed package;
 * - an HTML Page with an inline stylesheet, which the build compiles to a module of its own.
 */
const sources: Record<string, string> = {
	'eco.config.ts': [
		"import { defineConfig } from '@ecopages/core/config';",
		"import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';",
		"import { litPlugin } from '@ecopages/lit';",
		'export default defineConfig(() => ({ rootDir: import.meta.dirname, integrations: [ecopagesJsxPlugin(), litPlugin()] }));',
	].join('\n'),
	'app.ts': [
		"import { createApp } from '@ecopages/core/create-app';",
		'const app = await createApp();',
		"app.get('/health', () => new Response('ok'));",
		'await app.start();',
	].join('\n'),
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
	'src/shared/linked-page.tsx': [
		"import { eco } from '@ecopages/core';",
		'export default eco.page({ render: () => <main>linked</main> });',
	].join('\n'),
};

const symlinks: Record<string, string> = {
	'src/includes/html.tsx': '../shell/frame.tsx',
	'src/pages/linked.tsx': '../shared/linked-page.tsx',
};

let appDir: string;

beforeAll(() => {
	appDir = path.fromNative(mkdtempSync(path.join(repoRoot, '.sealed-start-')));
	symlinkSync(path.join(repoRoot, 'node_modules/.pnpm/node_modules'), path.join(appDir, 'node_modules'), 'dir');
	for (const [file, content] of Object.entries(sources)) {
		mkdirSync(path.dirname(path.join(appDir, file)), { recursive: true });
		writeFileSync(path.join(appDir, file), content);
	}
	for (const [link, target] of Object.entries(symlinks)) {
		mkdirSync(path.dirname(path.join(appDir, link)), { recursive: true });
		symlinkSync(target, path.join(appDir, link));
	}
	const built = spawnSync(process.execPath, [cliPath, 'build', '--runtime', 'node'], {
		cwd: appDir,
		env: { ...process.env, VITEST: '', NODE_ENV: 'production' },
		encoding: 'utf8',
		timeout: 180_000,
	});
	expect(built.status, `${built.stdout}\n${built.stderr}`).toBe(0);
}, 200_000);

afterAll(() => {
	if (appDir) rmSync(appDir, { recursive: true, force: true });
	rmSync(`${appDir}-copy`, { recursive: true, force: true });
});

/**
 * Serves every path the process reads or probes from Node's file system and records the ones in `sourceTree`.
 *
 * @remarks
 * It records every path argument of every method, the patterns of a glob included.
 */
function guardSourceTree(sourceTree: readonly string[]): { touched: () => string[]; restore: () => void } {
	const recording = createRecordingFileSystem(nodeFs);
	const globPatterns: string[] = [];
	const restore = installFileSystem({
		...recording,
		glob: (patterns, options) => {
			globPatterns.push(...patterns);
			return recording.glob(patterns, options);
		},
	});
	return {
		touched: () =>
			[...recording.recordedPaths, ...globPatterns].filter((file) =>
				sourceTree.some((source) => isPathInside(path.resolve(file), source)),
			),
		restore,
	};
}

/**
 * Starts the build in `distDir` in this process, as `ecopages start` runs the graph's `app.mjs`, renders every fixture
 * Page, and fails on any read of the build machine's source tree.
 */
async function renderSealedStart(distDir: string): Promise<Record<string, string>> {
	vi.stubEnv('NODE_ENV', 'production');
	vi.stubEnv('ECOPAGES_CONFIG_FILE', path.join(distDir, 'server/eco.config.mjs'));
	const guard = guardSourceTree(
		[appDir, `${appDir}-copy`].flatMap((root) => [path.join(root, 'src'), path.join(root, 'eco.config.ts')]),
	);
	try {
		await using app = await createAppFromServerGraph({
			url: path.toFileUrl(path.join(distDir, 'server')).href,
			sourceConfig: '../../eco.config.ts',
		});
		const rendered: Record<string, string> = {};
		for (const pathname of Object.keys(pages)) {
			const response = await app.fetch(new Request(`http://localhost:3000${pathname}`));
			rendered[pathname] = `${response.status} ${await response.text()}`;
		}
		expect(guard.touched()).toEqual([]);
		return rendered;
	} finally {
		guard.restore();
	}
}

function readBuildRenders(distDir: string): Record<string, string> {
	return Object.fromEntries(
		Object.entries(pages).map(([pathname, file]) => [
			pathname,
			`200 ${fileSystem.readFileSync(path.join(distDir, 'client', file))}`,
		]),
	);
}

describe('a sealed start of a real build', () => {
	it('renders the one Page stylesheet the build packaged', () => {
		const html = fileSystem.readFileSync(path.join(appDir, 'dist/client/index.html'));

		expect(html.match(/<link\b[^>]*rel="stylesheet"/g)).toHaveLength(1);
	});

	it('renders exactly what the build rendered, with src present, with src absent, and from a copied dist', async () => {
		const distDir = path.join(appDir, 'dist');
		const srcDir = path.join(appDir, 'src');
		const built = readBuildRenders(distDir);

		const withSource = await renderSealedStart(distDir);
		renameSync(srcDir, `${srcDir}-away`);
		try {
			const withoutSource = await renderSealedStart(distDir);
			const copyDir = `${appDir}-copy`;
			cpSync(distDir, path.join(copyDir, 'dist'), { recursive: true });
			symlinkSync(
				path.join(repoRoot, 'node_modules/.pnpm/node_modules'),
				path.join(copyDir, 'node_modules'),
				'dir',
			);
			const fromCopy = await renderSealedStart(path.join(copyDir, 'dist'));

			expect.soft(withSource).toEqual(built);
			expect.soft(withoutSource).toEqual(built);
			expect(fromCopy).toEqual(built);
		} finally {
			renameSync(`${srcDir}-away`, srcDir);
		}
	});
});
