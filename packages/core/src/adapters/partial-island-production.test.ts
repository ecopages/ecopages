import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { EcoComponent } from '../types/contracts.ts';
import { createAppFromServerGraph } from './create-app-from-server-graph.ts';
import { withStartedServer } from './started-server.test-fixtures.ts';

const repoRoot = path.fromFileUrl(new URL('../../../../', import.meta.url));
const cliPath = path.join(repoRoot, 'packages/ecopages/bin/cli.js');
const installedModules = path.join(repoRoot, 'node_modules/.pnpm/node_modules');

const sources: Record<string, string> = {
	'package.json': JSON.stringify({
		name: 'partial-island-production-app',
		private: true,
		type: 'module',
		dependencies: {
			'@ecopages/core': '*',
			'@ecopages/ecopages-jsx': '*',
			'@ecopages/jsx': '*',
			'@ecopages/react': '*',
			'@ecopages/solid': '*',
			react: '*',
			'react-dom': '*',
			'solid-js': '*',
			'@solidjs/web': '*',
		},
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
	'eco.config.ts': [
		"import { defineConfig } from '@ecopages/core/config';",
		"import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';",
		"import { reactPlugin } from '@ecopages/react';",
		"import { solidPlugin } from '@ecopages/solid';",
		'export default defineConfig(() => ({',
		'\trootDir: import.meta.dirname,',
		"\tbuild: { standalone: false, inlineStylesheets: 'never' },",
		'\tintegrations: [',
		"\t\tecopagesJsxPlugin({ extensions: ['.eco.tsx'] }),",
		"\t\treactPlugin({ extensions: ['.react.tsx'], hydratePages: true }),",
		"\t\tsolidPlugin({ extensions: ['.solid.tsx'] }),",
		'\t],',
		'}));',
	].join('\n'),
	'app.ts': [
		"import { createApp } from '@ecopages/core/create-app';",
		"import { ReactAppCounter } from './src/components/react-app-counter.react.tsx';",
		"import { SolidAppCounter } from './src/components/solid-app-counter.solid.tsx';",
		"import { LazyNote } from './src/components/lazy-note.eco.tsx';",
		"import { ReactStaticNote } from './src/components/react-static-note.react.tsx';",
		"import ReactPanelView from './src/views/react-panel.react.tsx';",
		'const app = await createApp();',
		"app.get('/partial/lazy-script', (ctx) => ctx.renderPartial(LazyNote, {}));",
		"app.get('/partial/react-app', (ctx) => ctx.renderPartial(ReactAppCounter, { label: 'from-app' }));",
		"app.get('/partial/solid-app', (ctx) => ctx.renderPartial(SolidAppCounter, { label: 'from-app' }));",
		"app.get('/partial/react-static', (ctx) => ctx.renderPartial(ReactStaticNote, { text: 'plain-react' }));",
		"app.get('/partial/react-view', (ctx) => ctx.renderPartial(ReactPanelView, {}));",
		"app.get('/partial/react-assets', async (ctx) => ctx.json(await ctx.renderPartialData(ReactAppCounter, { label: 'from-app' })));",
		'await app.start();',
	].join('\n'),
	'src/includes/html.eco.tsx': [
		'/** @jsxImportSource @ecopages/jsx */',
		"import { eco } from '@ecopages/core';",
		"import type { JsxRenderable } from '@ecopages/jsx';",
		'export default eco.html<JsxRenderable>({',
		"\trender: ({ children }) => (<html><head><title>Partial Islands</title></head><body>{children as 'safe'}</body></html>),",
		'});',
	].join('\n'),
	'src/pages/index.eco.tsx': [
		'/** @jsxImportSource @ecopages/jsx */',
		"import { eco } from '@ecopages/core';",
		'export default eco.page({ render: () => <main>home</main> });',
	].join('\n'),
	'src/components/lazy-note.script.ts': "document.documentElement.dataset.lazyNote = 'loaded';\n",
	'src/components/lazy-note.eco.tsx': [
		'/** @jsxImportSource @ecopages/jsx */',
		"import { eco } from '@ecopages/core';",
		'export const LazyNote = eco.component({',
		"\tdependencies: { scripts: [{ src: './lazy-note.script.ts', lazy: { 'on:visible': true } }] },",
		'\trender: () => <p>lazy note</p>,',
		'});',
	].join('\n'),
	'src/components/react-app-counter.css': '.react-app-counter { color: navy; }\n',
	'src/components/react-app-counter.react.tsx': [
		'/** @jsxImportSource react */',
		"import './react-app-counter.css';",
		"import { eco } from '@ecopages/core';",
		"import type { ReactNode } from 'react';",
		'export const ReactAppCounter = eco.component<{ label: string }, ReactNode>({',
		'\tisland: true,',
		'\trender: ({ label }) => <button className="react-app-counter">React {label}</button>,',
		'});',
	].join('\n'),
	'src/components/react-lazy-counter.css': '.react-lazy-counter { color: teal; }\n',
	'src/components/react-lazy-counter.react.tsx': [
		'/** @jsxImportSource react */',
		"import './react-lazy-counter.css';",
		"import { eco } from '@ecopages/core';",
		"import type { ReactNode } from 'react';",
		'export const ReactLazyCounter = eco.component<{ label: string }, ReactNode>({',
		"\tisland: { 'on:visible': true },",
		'\trender: ({ label }) => <button className="react-lazy-counter">React Lazy {label}</button>,',
		'});',
	].join('\n'),
	'src/components/react-static-note.react.tsx': [
		'/** @jsxImportSource react */',
		"import { eco } from '@ecopages/core';",
		"import type { ReactNode } from 'react';",
		'export const ReactStaticNote = eco.component<{ text: string }, ReactNode>({',
		'\trender: ({ text }) => <p className="react-static">{text}</p>,',
		'});',
	].join('\n'),
	'src/components/react-view-counter.react.tsx': [
		'/** @jsxImportSource react */',
		"import { eco } from '@ecopages/core';",
		"import type { ReactNode } from 'react';",
		'export const ReactViewCounter = eco.component<{ label: string }, ReactNode>({',
		'\tisland: true,',
		'\trender: ({ label }) => <button className="react-view-counter">React {label}</button>,',
		'});',
	].join('\n'),
	'src/views/react-panel.css': '.react-panel { color: olive; }\n',
	'src/views/react-panel.react.tsx': [
		'/** @jsxImportSource react */',
		"import './react-panel.css';",
		"import { eco } from '@ecopages/core';",
		"import type { ReactNode } from 'react';",
		"import { ReactViewCounter } from '../components/react-view-counter.react.tsx';",
		'export default eco.page<object, ReactNode>({',
		'\trender: () => <section className="react-panel"><ReactViewCounter label="from-view" /></section>,',
		'});',
	].join('\n'),
	'src/components/solid-app-counter.css': '.solid-app-counter { color: forestgreen; }\n',
	'src/components/solid-app-counter.solid.tsx': [
		'/** @jsxImportSource @solidjs/web */',
		"import './solid-app-counter.css';",
		"import { eco } from '@ecopages/core';",
		"import type { JSX } from '@solidjs/web';",
		'export const SolidAppCounter = eco.component<{ label: string }, JSX.Element>({',
		'\tisland: true,',
		'\trender: (props) => <button class="solid-app-counter">Solid {props.label}</button>,',
		'});',
	].join('\n'),
	'src/components/solid-lazy-counter.css': '.solid-lazy-counter { color: sienna; }\n',
	'src/components/solid-lazy-counter.solid.tsx': [
		'/** @jsxImportSource @solidjs/web */',
		"import './solid-lazy-counter.css';",
		"import { eco } from '@ecopages/core';",
		"import type { JSX } from '@solidjs/web';",
		'export const SolidLazyCounter = eco.component<{ label: string }, JSX.Element>({',
		"\tisland: { 'on:idle': true },",
		'\trender: (props) => <button class="solid-lazy-counter">Solid Lazy {props.label}</button>,',
		'});',
	].join('\n'),
	'src/components/solid-static-note.solid.tsx': [
		'/** @jsxImportSource @solidjs/web */',
		"import { eco } from '@ecopages/core';",
		"import type { JSX } from '@solidjs/web';",
		'export const SolidStaticNote = eco.component<{ text: string }, JSX.Element>({',
		'\trender: (props) => <p class="solid-static">{props.text}</p>,',
		'});',
	].join('\n'),
	'src/pages/api/partials.api.ts': [
		"import { defineGet } from '@ecopages/core';",
		"import { ReactLazyCounter } from '../../components/react-lazy-counter.react.tsx';",
		"import { SolidLazyCounter } from '../../components/solid-lazy-counter.solid.tsx';",
		"import { SolidStaticNote } from '../../components/solid-static-note.solid.tsx';",
		'export const GET = defineGet({',
		'\thandler: (ctx) => {',
		'\t\tconst kind = ctx.query.kind;',
		"\t\tif (kind === 'react-lazy') return ctx.renderPartial(ReactLazyCounter, { label: 'from-endpoint' });",
		"\t\tif (kind === 'solid-lazy') return ctx.renderPartial(SolidLazyCounter, { label: 'from-endpoint' });",
		"\t\treturn ctx.renderPartial(SolidStaticNote, { text: 'plain-solid' });",
		'\t},',
		'});',
	].join('\n'),
};

describe('declared island partials reachable from app.ts or Endpoints in production', () => {
	let appDir: string;

	beforeAll(() => {
		if (!fileSystem.exists(installedModules)) {
			throw new Error(`Missing ${installedModules}. Run \`pnpm install\`.`);
		}
		appDir = path.join(path.fromNative(mkdtempSync(path.join(repoRoot, '.partial-island-'))), 'app');
		mkdirSync(appDir);
		symlinkSync(installedModules, path.join(appDir, 'node_modules'), 'dir');
		for (const [file, content] of Object.entries(sources)) {
			const target = path.join(appDir, file);
			mkdirSync(path.dirname(target), { recursive: true });
			writeFileSync(target, content);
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
		if (appDir) rmSync(path.dirname(appDir), { recursive: true, force: true });
	});

	it('emits browser modules and CSS for declared React and Solid islands, skips non-island components, and stamps fragments in ecopages start', async () => {
		const distDir = path.join(appDir, 'dist');
		const serverDir = path.join(distDir, 'server');
		const manifest = JSON.parse(readFileSync(path.join(serverDir, 'server-modules.json'), 'utf8')) as {
			partials?: Record<string, string[]>;
			modules: Record<string, string>;
		};
		expect(Object.keys(manifest.partials ?? {})).toEqual([
			'src/components/lazy-note.eco.tsx',
			'src/components/react-app-counter.react.tsx',
			'src/components/react-lazy-counter.react.tsx',
			'src/components/react-static-note.react.tsx',
			'src/components/solid-app-counter.solid.tsx',
			'src/components/solid-lazy-counter.solid.tsx',
			'src/components/solid-static-note.solid.tsx',
		]);

		const ledger = JSON.parse(readFileSync(path.join(serverDir, 'processed-assets.json'), 'utf8')) as {
			entries: Array<{ key: string; asset: { sourceKey?: string; srcUrl?: string; kind?: string } }>;
		};
		const entryBySourceKey = new Map(
			ledger.entries
				.filter(({ asset }) => Boolean(asset.sourceKey))
				.map(({ asset }) => [asset.sourceKey!, asset] as const),
		);
		for (const [cssKey, selector] of [
			['src/components/react-app-counter.css', '.react-app-counter'],
			['src/components/react-lazy-counter.css', '.react-lazy-counter'],
			['src/components/solid-app-counter.css', '.solid-app-counter'],
			['src/components/solid-lazy-counter.css', '.solid-lazy-counter'],
		] as const) {
			const cssAsset = entryBySourceKey.get(cssKey);
			expect(cssAsset?.srcUrl, cssKey).toMatch(/^\/assets\/.+\.css$/);
			expect(readFileSync(path.join(distDir, 'client', cssAsset!.srcUrl!), 'utf8')).toContain(selector);
		}
		expect(entryBySourceKey.has('src/components/react-app-counter.react.tsx')).toBe(true);
		expect(entryBySourceKey.has('src/components/react-lazy-counter.react.tsx')).toBe(true);
		expect(entryBySourceKey.has('src/components/solid-app-counter.solid.tsx')).toBe(true);
		expect(entryBySourceKey.has('src/components/solid-lazy-counter.solid.tsx')).toBe(true);
		expect(entryBySourceKey.has('src/components/react-static-note.react.tsx')).toBe(false);
		expect(entryBySourceKey.has('src/components/solid-static-note.solid.tsx')).toBe(false);

		const ledgerKeys = ledger.entries.map(({ key }) => key);
		expect(ledgerKeys.some((key) => key.includes('@ecopages/react/island-bootstrap'))).toBe(true);
		expect(ledgerKeys.some((key) => key.includes('@ecopages/react/late-island-bootstrap'))).toBe(true);
		expect(ledgerKeys.some((key) => key.includes('@ecopages/solid/bootstrap'))).toBe(true);
		expect(ledgerKeys.some((key) => key.includes('@ecopages/solid/late-bootstrap'))).toBe(true);

		await withStartedServer(
			process.execPath,
			[cliPath, 'start'],
			{ cwd: appDir, env: { ...process.env, VITEST: '', NODE_ENV: 'production' } },
			async ({ origin }) => {
				const reactAppResponse = await fetch(`${origin}/partial/react-app`);
				expect(reactAppResponse.status).toBe(200);
				const reactAppHtml = await reactAppResponse.text();
				expect(reactAppHtml).toContain('<eco-island');
				expect(reactAppHtml).toContain('data-eco-island=""');
				expect(reactAppHtml).toContain('data-eco-island-integration="react"');
				expect(reactAppHtml).toMatch(/^<template data-eco-assets=/);
				const reactAssetsResponse = await fetch(`${origin}/partial/react-assets`);
				expect(reactAssetsResponse.status).toBe(200);
				const reactAssets = (await reactAssetsResponse.json()) as {
					html: string;
					assets: { styles: string[]; scripts: string[] };
				};
				expect(reactAssets.html).toContain('React <!-- -->from-app');
				expect(reactAssets.assets.styles).toEqual([
					entryBySourceKey.get('src/components/react-app-counter.css')!.srcUrl,
				]);
				expect(reactAssets.assets.scripts).toEqual([expect.stringMatching(/^\/assets\/.+\.js$/)]);

				const reactViewResponse = await fetch(`${origin}/partial/react-view`);
				const reactViewHtml = await reactViewResponse.text();
				expect(reactViewResponse.status, reactViewHtml).toBe(200);
				expect(reactViewHtml).toMatch(/^<template data-eco-assets=/);
				expect(reactViewHtml).toContain('from-view');

				const reactAppModule = reactAppHtml.match(/data-eco-island-module="([^"]+)"/)?.[1];
				expect(reactAppModule).toMatch(/^\/assets\/.+\.js$/);
				expect(fileSystem.exists(path.join(distDir, 'client', reactAppModule!))).toBe(true);

				const reactLazyResponse = await fetch(`${origin}/api/partials?kind=react-lazy`);
				expect(reactLazyResponse.status).toBe(200);
				const reactLazyHtml = await reactLazyResponse.text();
				expect(reactLazyHtml).toContain('<eco-island');
				expect(reactLazyHtml).toContain('data-eco-island=""');
				const reactLazyModule = reactLazyHtml.match(/data-eco-late-island-module="([^"]+)"/)?.[1];
				expect(reactLazyModule).toMatch(/^\/assets\/.+\.js$/);
				expect(reactLazyHtml).toContain('data-eco-late-island-trigger="{&quot;on:visible&quot;:true}"');
				expect(fileSystem.exists(path.join(distDir, 'client', reactLazyModule!))).toBe(true);

				const solidAppResponse = await fetch(`${origin}/partial/solid-app`);
				expect(solidAppResponse.status).toBe(200);
				const solidAppHtml = await solidAppResponse.text();
				expect(solidAppHtml).toContain('<eco-solid-root');
				expect(solidAppHtml).toContain('data-eco-island=""');
				expect(solidAppHtml).toContain('data-eco-island-integration="solid"');
				const solidAppModule = solidAppHtml.match(/data-eco-root-module="([^"]+)"/)?.[1];
				expect(solidAppModule).toMatch(/^\/assets\/.+\.js$/);
				expect(fileSystem.exists(path.join(distDir, 'client', solidAppModule!))).toBe(true);

				const solidLazyResponse = await fetch(`${origin}/api/partials?kind=solid-lazy`);
				expect(solidLazyResponse.status).toBe(200);
				const solidLazyHtml = await solidLazyResponse.text();
				expect(solidLazyHtml).toContain('<eco-solid-root');
				expect(solidLazyHtml).toContain('data-eco-island=""');
				const solidLazyModule = solidLazyHtml.match(/data-eco-late-root-module="([^"]+)"/)?.[1];
				expect(solidLazyModule).toMatch(/^\/assets\/.+\.js$/);
				expect(solidLazyHtml).toContain('data-eco-late-root-trigger="{&quot;on:idle&quot;:true}"');
				expect(fileSystem.exists(path.join(distDir, 'client', solidLazyModule!))).toBe(true);

				const lazyScriptHtml = await (await fetch(`${origin}/partial/lazy-script`)).text();
				expect(lazyScriptHtml).toMatch(/<p data-eco-trigger="eco-trigger-[^"]+">lazy note<\/p>/);
				const lazyScriptDependencies = lazyScriptHtml.match(
					/^<template data-eco-assets="[^"]*">([\s\S]*?)<\/template>/,
				)?.[1];
				expect(lazyScriptDependencies).toContain('type="ecopages/global-injector-map"');
				expect(lazyScriptDependencies).toContain('on:visible');
				expect(lazyScriptDependencies).toContain('global-injector-bootstrap');
				const lazyScriptUrl = lazyScriptHtml.match(/"scripts":\["([^"]+)"\]/)?.[1];
				expect(fileSystem.exists(path.join(distDir, 'client', lazyScriptUrl!))).toBe(true);
				const bootstrapUrl = lazyScriptHtml.match(/src="([^"]*global-injector-bootstrap[^"]*)"/)?.[1];
				expect(fileSystem.exists(path.join(distDir, 'client', bootstrapUrl!))).toBe(true);

				const reactStaticResponse = await fetch(`${origin}/partial/react-static`);
				expect(reactStaticResponse.status).toBe(200);
				expect(await reactStaticResponse.text()).toBe('<p class="react-static">plain-react</p>');

				const solidStaticResponse = await fetch(`${origin}/api/partials?kind=solid-static`);
				expect(solidStaticResponse.status).toBe(200);
				expect(await solidStaticResponse.text()).toBe('<p class="solid-static">plain-solid</p>');
			},
		);
	}, 90_000);

	it('throws an actionable error when a declared React or Solid island renders without a built browser module', async () => {
		const serverDir = path.join(appDir, 'dist/server');
		const manifest = JSON.parse(readFileSync(path.join(serverDir, 'server-modules.json'), 'utf8')) as {
			modules: Record<string, string>;
		};

		vi.stubEnv('NODE_ENV', 'production');
		const cwd = path.cwd();
		process.chdir(appDir);
		try {
			await using app = await createAppFromServerGraph(
				{ url: path.toFileUrl(serverDir).href, cwd: '../..', sourceConfig: '../../eco.config.ts' },
				{},
			);
			const { ReactAppCounter } = (await import(
				path.toFileUrl(path.join(serverDir, manifest.modules['src/components/react-app-counter.react.tsx']!))
					.href
			)) as { ReactAppCounter: EcoComponent<{ label: string }> };
			const unbuiltSolidIsland = Object.assign(() => null, {
				config: {
					island: true as const,
					integration: 'solid',
					identity: {
						id: 'unbuilt-solid',
						file: 'src/components/unbuilt-solid.solid.tsx',
						integration: 'solid',
					},
				},
			}) as EcoComponent<Record<string, unknown>>;
			const unbuiltReactIsland = Object.assign(
				(props: Record<string, unknown>) => ReactAppCounter({ label: String(props.label ?? 'unbuilt') }),
				{
					config: {
						island: true as const,
						integration: 'react',
						identity: {
							id: 'unbuilt-react',
							file: 'src/components/unbuilt-react.react.tsx',
							integration: 'react',
						},
					},
				},
			) as EcoComponent<Record<string, unknown>>;
			app.get('/partial/unbuilt-solid', async (ctx) => {
				try {
					return await ctx.renderPartial(unbuiltSolidIsland, {});
				} catch (error) {
					return new Response(error instanceof Error ? error.message : String(error), { status: 500 });
				}
			});
			app.get('/partial/unbuilt-react', async (ctx) => {
				try {
					return await ctx.renderPartial(unbuiltReactIsland, {});
				} catch (error) {
					return new Response(error instanceof Error ? error.message : String(error), { status: 500 });
				}
			});

			const unbuiltSolidResponse = await app.fetch(new Request('http://localhost:3000/partial/unbuilt-solid'));
			expect(unbuiltSolidResponse.status).toBe(500);
			expect(await unbuiltSolidResponse.text()).toMatch(/unbuilt-solid\.solid\.tsx.*browser module/i);

			const unbuiltReactResponse = await app.fetch(new Request('http://localhost:3000/partial/unbuilt-react'));
			expect(unbuiltReactResponse.status).toBe(500);
			expect(await unbuiltReactResponse.text()).toMatch(/unbuilt-react\.react\.tsx.*browser module/i);
		} finally {
			process.chdir(cwd);
			vi.unstubAllEnvs();
		}
	});
});
