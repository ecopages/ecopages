import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { finalizeEcoPagesConfig } from '../config/assembly/finalize-config.ts';
import { getCompiledHtmlTemplate } from './html-page-module.ts';
import { HtmlPagesPlugin } from './html-pages.plugin.ts';

describe('HtmlPagesPlugin', () => {
	let rootDir: string;
	let appConfig: EcoPagesAppConfig;
	const at = (relativePath: string) => path.join(rootDir, relativePath);

	beforeEach(async () => {
		rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-html-plugin-')));
		mkdirSync(at('src/pages/blog'), { recursive: true });
		mkdirSync(at('src/includes'), { recursive: true });
		appConfig = await finalizeEcoPagesConfig({
			rootDir,
			defaultMetadata: { title: 'Site', description: 'Default description' },
		});
	});

	afterEach(() => {
		rmSync(rootDir, { recursive: true, force: true });
	});

	it('compiles the html.html template as the shell, and any other .html file as a Page', async () => {
		const plugin = new HtmlPagesPlugin();
		mkdirSync(at('src/views'), { recursive: true });
		for (const file of ['src/pages/about.html', 'src/pages/blog/post.html', 'src/views/notes.html']) {
			writeFileSync(at(file), '<main>x</main>');
		}
		writeFileSync(at('src/includes/html.html'), '<html><head></head><body><!-- eco:children --></body></html>');
		const kindOf = async (file: string) =>
			getCompiledHtmlTemplate((await plugin.compilePageModule(at(file), appConfig))?.default)?.kind;

		expect(await kindOf('src/pages/about.html')).toBe('page');
		expect(await kindOf('src/pages/blog/post.html')).toBe('page');
		expect(await kindOf('src/views/notes.html')).toBe('page');
		expect(await kindOf('src/includes/html.html')).toBe('shell');
	});

	it('fails to compile a view outside the app root, whose assets cannot be under the source directory', () => {
		const outside = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-html-outside-')));
		onTestFinished(() => rmSync(outside, { recursive: true, force: true }));
		const plugin = new HtmlPagesPlugin();
		const bare = path.join(outside, 'bare.html');
		const scripted = path.join(outside, 'scripted.html');
		writeFileSync(bare, '<main>x</main>');
		writeFileSync(scripted, '<script type="module" src="./notes.ts"></script>');

		expect(() => plugin.compilePageModule(bare, appConfig)).toThrow('is outside the app root');
		expect(() => plugin.compilePageModule(scripted, appConfig)).toThrow('outside the source directory');
	});

	it('round-trips a compiled Page through serialize and revive without compiling again', async () => {
		const plugin = new HtmlPagesPlugin();
		const filePath = at('src/pages/about.html');
		writeFileSync(filePath, '<main>html-static</main>');
		const compiled = plugin.compilePageModule(filePath, appConfig);
		const { contents } = plugin.serializeCompiledPageModule(compiled, { rootDir, filePath });
		rmSync(filePath);
		const revived = plugin.serveIntegration.reviveCompiledPageModule!(contents, { rootDir, filePath });
		expect(getCompiledHtmlTemplate(revived.default)?.kind).toBe('page');
		expect(JSON.stringify(getCompiledHtmlTemplate(revived.default))).toBe(
			JSON.stringify(getCompiledHtmlTemplate(compiled.default)),
		);
	});
});
