import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { finalizeEcoPagesConfig } from '../config/assembly/finalize-config.ts';
import { requireBuildRuntime } from '../utils/app-runtime.ts';
import { serializeHtmlPageModule } from './html-page-module.ts';
import { loadHtmlPageModule } from './html-page-build.ts';

describe('loadHtmlPageModule', () => {
	let rootDir: string;
	let appConfig: EcoPagesAppConfig;
	const write = (relativePath: string, source: string) => {
		const file = path.join(rootDir, relativePath);
		mkdirSync(path.dirname(file), { recursive: true });
		writeFileSync(file, source);
		return file;
	};

	beforeEach(async () => {
		rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-html-build-')));
		mkdirSync(path.join(rootDir, 'src/pages'), { recursive: true });
		appConfig = await finalizeEcoPagesConfig({ rootDir });
	});

	afterEach(() => {
		rmSync(rootDir, { recursive: true, force: true });
	});

	it.each([
		"import { a } from './a.ts';",
		"export * from '../shared.js';",
		"const { b } = await import('./b.ts');",
		'const { c } = await import(`./c.ts`);',
	])('fails a Page whose inline module script imports a relative file, naming the file: %s', (script) => {
		const file = write('src/pages/inline.html', `<main>Inline</main><script type="module">${script}</script>`);

		expect(() => loadHtmlPageModule(appConfig, file)).toThrow(
			`${file}: an inline <script type="module"> imports "`,
		);
	});

	it.each(['type="module" ', ''])(
		'refuses a script <script %ssrc> that links to a file browser code may not hold',
		(type) => {
			write('src/pages/production.js', 'console.log(1);\n');
			symlinkSync('production.js', path.join(rootDir, 'src/pages/.env.js'));
			symlinkSync('.env.js', path.join(rootDir, 'src/pages/link.js'));
			const file = write(
				'src/pages/index.html',
				`<!doctype html><html><head></head><body><script ${type}src="./link.js"></script></body></html>`,
			);

			expect(() => loadHtmlPageModule(appConfig, file)).toThrow(
				'a page loads src/pages/link.js, which leads to src/pages/.env.js\n',
			);
		},
	);

	it('leaves a preload alone, since it puts no file into the output', () => {
		write('src/pages/drm/fairplay.cer', 'certificate');
		const file = write(
			'src/pages/index.html',
			'<!doctype html><html><head><link rel="preload" as="fetch" href="./drm/fairplay.cer"></head><body></body></html>',
		);

		expect(() => loadHtmlPageModule(appConfig, file)).not.toThrow();
	});

	it('leaves a package, root-relative or computed import and an inline classic script alone', () => {
		const file = write(
			'src/pages/inline.html',
			"<script type=\"module\">import 'lit'; import '/x.js'; import(`./${name}.js`);</script><script>import('./c.js');</script>",
		);

		expect(() => loadHtmlPageModule(appConfig, file)).not.toThrow();
	});

	it('fails a Page whose classic script cannot be one when the build compiles it, naming the HTML file', () => {
		write('src/pages/legacy.js', "import { x } from './x.js';\nconsole.log(x);");
		const file = write('src/pages/index.html', '<main>Home</main><script src="./legacy.js"></script>');

		expect(() => requireBuildRuntime(appConfig).htmlPages.loadModule(file)).toThrow(
			`${file}: "./legacy.js" uses import, export, import.meta or a top-level await, which a classic script cannot. Add type="module" to its <script> tag.`,
		);
	});

	it('records a checked classic script by its source key, so a sealed start finds its output without the source', () => {
		write('src/pages/legacy.js', 'var ready = true;');
		const file = write('src/pages/index.html', '<main>Home</main><script src="./legacy.js"></script>');

		const { template } = serializeHtmlPageModule(loadHtmlPageModule(appConfig, file), rootDir);

		expect(template.assets).toEqual([
			expect.objectContaining({
				kind: 'classic-script',
				filepath: 'src/pages/legacy.js',
				key: 'src/pages/legacy.js',
			}),
		]);
	});

	it('leaves a classic script that does not exist to the render, which names it as missing', () => {
		const file = write('src/pages/index.html', '<main>Home</main><script src="./missing.js"></script>');

		expect(() => loadHtmlPageModule(appConfig, file)).not.toThrow();
	});
});
