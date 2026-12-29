import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createAppFromServerGraph } from './create-app-from-server-graph.ts';

const repoRoot = path.fromFileUrl(new URL('../../../../', import.meta.url));
const cliPath = path.join(repoRoot, 'packages/ecopages/bin/cli.js');
const installedModules = path.join(repoRoot, 'node_modules/.pnpm/node_modules');

const sources: Record<string, string> = {
	'package.json': JSON.stringify({
		name: 'endpoint-view-production-app',
		private: true,
		type: 'module',
		dependencies: {
			'@ecopages/core': '*',
			'@ecopages/ecopages-jsx': '*',
			'@ecopages/jsx': '*',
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
		'export default defineConfig(() => ({',
		'\trootDir: import.meta.dirname,',
		'\tbuild: { standalone: false },',
		'\tintegrations: [ecopagesJsxPlugin()],',
		'}));',
	].join('\n'),
	'app.ts': [
		"import { createApp } from '@ecopages/core/create-app';",
		'const app = await createApp();',
		'await app.start();',
	].join('\n'),
	'src/includes/html.tsx': [
		"import { eco } from '@ecopages/core';",
		"import type { JsxRenderable } from '@ecopages/jsx';",
		'export default eco.html<JsxRenderable>({',
		"\trender: ({ children }) => (<html><head><title>Endpoint View</title></head><body>{children as 'safe'}</body></html>),",
		'});',
	].join('\n'),
	'src/pages/index.tsx': [
		"import { eco } from '@ecopages/core';",
		'export default eco.page({ render: () => <main>home</main> });',
	].join('\n'),
	'src/views/preview.css': '.preview-banner { color: crimson; }\n',
	'src/views/preview.script.ts': "document.documentElement.dataset.previewLoaded = 'true';\n",
	'src/views/preview.tsx': [
		"import { eco } from '@ecopages/core';",
		'export default eco.page<{ label?: string }>({',
		"\tdependencies: { stylesheets: ['./preview.css'], scripts: ['./preview.script.ts'] },",
		'\trender: ({ label }) => <section class="preview-banner">Preview {label ?? "default"}</section>,',
		'});',
	].join('\n'),
	'src/pages/api/preview.api.ts': [
		"import { defineGet, definePost } from '@ecopages/core';",
		"import PreviewView from '../../views/preview.tsx';",
		'export const GET = defineGet({',
		"\thandler: (ctx) => ctx.render(PreviewView, { label: 'full' }),",
		'});',
		'export const POST = definePost({',
		"\thandler: (ctx) => ctx.renderPartial(PreviewView, { label: 'partial' }),",
		'});',
	].join('\n'),
};

describe('Scenario: A view imported only by an Endpoint file is planned and built for production', () => {
	let appDir: string;

	beforeAll(() => {
		if (!fileSystem.exists(installedModules)) {
			throw new Error(`Missing ${installedModules}. Run \`pnpm install\`.`);
		}
		appDir = path.join(path.fromNative(mkdtempSync(path.join(repoRoot, '.endpoint-view-'))), 'app');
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

	it('records the Endpoint-imported view in server-modules.json and emits its processed CSS and JS for ecopages start', async () => {
		const distDir = path.join(appDir, 'dist');
		const serverDir = path.join(distDir, 'server');
		const manifest = JSON.parse(readFileSync(path.join(serverDir, 'server-modules.json'), 'utf8')) as {
			views?: string[];
		};
		expect(manifest.views).toContain('src/views/preview.tsx');

		vi.stubEnv('NODE_ENV', 'production');
		const cwd = path.cwd();
		process.chdir(appDir);
		try {
			await using app = await createAppFromServerGraph(
				{ url: path.toFileUrl(serverDir).href, cwd: '../..', sourceConfig: '../../eco.config.ts' },
				{},
			);

			const fullResponse = await app.fetch(new Request('http://localhost:3000/api/preview'));
			expect(fullResponse.status).toBe(200);
			const fullHtml = await fullResponse.text();
			expect(fullHtml).toContain('Preview full');
			const cssHref = fullHtml.match(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"/)?.[1];
			const scriptSrc = fullHtml.match(/<script\b[^>]*src="([^"]+)"/)?.[1];
			expect(cssHref).toMatch(/^\/assets\/.+\.css$/);
			expect(scriptSrc).toMatch(/^\/assets\/.+\.js$/);
			expect(readFileSync(path.join(distDir, 'client', cssHref!), 'utf8')).toContain('.preview-banner');
			expect(readFileSync(path.join(distDir, 'client', scriptSrc!), 'utf8')).toContain('previewLoaded');

			const partialResponse = await app.fetch(
				new Request('http://localhost:3000/api/preview', {
					method: 'POST',
					headers: { Origin: 'http://localhost:3000' },
				}),
			);
			expect(partialResponse.status).toBe(200);
			const partial = await partialResponse.text();
			expect(partial).toMatch(/^<template data-eco-assets=/);
			expect(partial).toContain('<section class="preview-banner">Preview partial</section>');
		} finally {
			process.chdir(cwd);
			vi.unstubAllEnvs();
		}
	});
});
