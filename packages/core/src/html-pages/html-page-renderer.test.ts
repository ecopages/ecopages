import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { finalizeEcoPagesConfig } from '../config/assembly/finalize-config.ts';
import { AssetProcessingService } from '../assets/asset-processing-service/asset-processing.service.ts';
import type { AssetDefinition } from '../assets/asset-processing-service/assets.types.ts';
import type { AssetResolver } from '../assets/asset-processing-service/asset-resolver.ts';
import type { IHmrManager } from '../types/contracts.ts';
import { appLogger } from '../global/app-logger.ts';
import { HttpError } from '../errors/http-error.ts';
import { PageRenderError } from '../errors/page-render-error.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import type { EcoComponent, HtmlTemplateProps, IntegrationRendererRenderOptions } from '../types/contracts.ts';
import {
	getBuiltInHtmlShell,
	getCompiledHtmlTemplate,
	reviveHtmlPageModule,
	serializeHtmlPageModule,
} from './html-page-module.ts';
import { loadHtmlPageModule } from './html-page-build.ts';
import { HtmlPageRenderer } from './html-page-renderer.ts';
import { collectHtmlPageModuleScriptBuildInputs, findHtmlFilesLoading } from './html-page-module-scripts.ts';
import { restorePrebuiltHtmlPageModuleScriptUrls } from './html-page-module-script-state.ts';
import { requireAppRuntime, requireBuildRuntime } from '../utils/app-runtime.ts';

vi.mock('./html-page-module-scripts.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('./html-page-module-scripts.ts')>();
	return { ...actual, findHtmlFilesLoading: vi.fn(actual.findHtmlFilesLoading) };
});

describe('HtmlPageRenderer', () => {
	let rootDir: string;
	let appConfig: EcoPagesAppConfig;
	let processed: AssetDefinition[];
	const at = (relativePath: string) => path.join(rootDir, relativePath);
	const write = (relativePath: string, source: string) => {
		mkdirSync(path.dirname(at(relativePath)), { recursive: true });
		writeFileSync(at(relativePath), source);
		return at(relativePath);
	};

	const assetService = {
		processDependencies: vi.fn(async (definitions: AssetDefinition[]) => {
			processed.push(...definitions);
			return definitions.map((definition) => ({
				kind: definition.kind,
				srcUrl:
					definition.source === 'file' && definition.filepath
						? `/assets/${path.basename(definition.filepath)}`
						: undefined,
				content: 'content' in definition ? definition.content : undefined,
			}));
		}),
	} as unknown as AssetResolver;

	const enableHmr = () => {
		requireBuildRuntime(appConfig).hmr = {
			isEnabled: () => true,
			invalidateCompiledModules: () => {},
		} as unknown as IHmrManager;
	};

	const createRenderer = () =>
		new HtmlPageRenderer({
			appConfig,
			assetResolver: assetService,
			resolvedIntegrationDependencies: [],
		});

	const renderPage = (renderer: HtmlPageRenderer, file: string, HtmlTemplate: EcoComponent<HtmlTemplateProps>) =>
		renderer.render({
			params: {},
			query: {},
			props: {},
			file,
			metadata: { title: 'Site', description: 'Site' },
			Page: loadHtmlPageModule(appConfig, file).default as IntegrationRendererRenderOptions['Page'],
			resolvedDependencies: [],
			HtmlTemplate,
		});

	beforeEach(async () => {
		rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-html-renderer-')));
		mkdirSync(at('src/pages'), { recursive: true });
		appConfig = await finalizeEcoPagesConfig({ rootDir });
		processed = [];
	});

	afterEach(() => {
		rmSync(rootDir, { recursive: true, force: true });
	});

	it('falls back to the built-in shell when the app has no html.html', async () => {
		const shell = await (createRenderer() as unknown as { getHtmlTemplate(): Promise<unknown> }).getHtmlTemplate();

		expect(getCompiledHtmlTemplate(shell)).toBe(getCompiledHtmlTemplate(getBuiltInHtmlShell()));
	});

	it('renders a Page inside the built-in shell', async () => {
		const file = write('src/pages/about.html', '<main>About</main>');

		const html = String(
			await renderPage(createRenderer(), file, getBuiltInHtmlShell() as EcoComponent<HtmlTemplateProps>),
		);

		expect(html).toMatch(/<body>\s*<main>About<\/main>\s*<\/body>/);
		expect(html).toContain('<meta charset="utf-8"');
	});

	it('applies the Page head when render() is called directly', async () => {
		const file = write('src/pages/about.html', '<head><title>About</title></head><main>About</main>');

		const html = String(
			await renderPage(createRenderer(), file, getBuiltInHtmlShell() as EcoComponent<HtmlTemplateProps>),
		);

		expect(html).toContain('<title>About</title>');
		expect(html).toContain('<meta property="og:title" content="About">');
	});

	it('wraps a route render error in core, keeping its cause, and passes an HttpError through', async () => {
		const file = write('src/pages/about.html', '<main>About</main>');
		const failure = new Error('shell failed');
		const notFound = HttpError.NotFound('No such post');
		const throwingShell = (error: Error) =>
			Object.assign(
				() => {
					throw error;
				},
				{ config: {} },
			) as unknown as EcoComponent<HtmlTemplateProps>;
		const renderer = createRenderer();
		const routeOptions = {
			params: {},
			query: {},
			props: {},
			file,
			metadata: { title: 'Site', description: 'Site' },
			Page: loadHtmlPageModule(appConfig, file).default as IntegrationRendererRenderOptions['Page'],
			resolvedDependencies: [],
			HtmlTemplate: throwingShell(failure),
		};

		const wrapped = await renderer.renderRouteBody(routeOptions).catch((error: unknown) => error);

		expect(wrapped).toBeInstanceOf(PageRenderError);
		expect(wrapped).toMatchObject({ message: 'Error rendering page: shell failed', cause: failure });
		await expect(renderPage(renderer, file, throwingShell(notFound))).rejects.toBe(notFound);
	});

	it('renders the body of an HTML Page as its partial, without the head or a shell', async () => {
		const file = write('src/pages/about.html', '<head><title>About</title></head><main>About</main>');
		const Page = loadHtmlPageModule(appConfig, file).default as EcoComponent<Record<string, never>>;

		const response = await createRenderer().renderExplicitView(Page, {}, { partial: true });

		expect(await response.text()).toBe('<main>About</main>');
	});

	it('lists the stylesheets and scripts of an HTML Page in the asset manifest of its partial', async () => {
		enableHmr();
		write('src/pages/card.css', 'main {}');
		write('src/pages/head.ts', '');
		write('src/pages/body.ts', '');
		const file = write(
			'src/pages/about.html',
			'<head><link rel="stylesheet" href="./card.css"><script type="module" src="./head.ts"></script></head><main>About</main><script type="module" src="./body.ts" data-widget></script>',
		);
		const Page = loadHtmlPageModule(appConfig, file).default as EcoComponent<Record<string, never>>;

		const partial = await createRenderer().renderExplicitPartial(Page, {}, { partial: true });

		expect(partial.assets).toEqual({
			styles: ['/assets/card.css'],
			scripts: ['/assets/head.ts', '/assets/body.ts'],
		});
		expect(partial.html).toContain('<script src="/assets/body.ts" type="module" data-widget=""></script>');
		expect(partial.html).toMatch(/<\/template><main>About<\/main>$/);
	});

	it('reconciles the Page head through document finalization after route transforms', async () => {
		const file = write('src/pages/about.html', '<head><title>About</title></head><main>About</main>');
		const renderer = createRenderer();
		const options = {
			params: {},
			query: {},
			props: {},
			file,
			metadata: { title: 'Site', description: 'Site' },
			Page: loadHtmlPageModule(appConfig, file).default as IntegrationRendererRenderOptions['Page'],
			resolvedDependencies: [],
			HtmlTemplate: getBuiltInHtmlShell() as EcoComponent<HtmlTemplateProps>,
		} satisfies IntegrationRendererRenderOptions;

		const body = await renderer.renderRouteBody(options);
		const transformed = await renderer.transformRouteHtml(
			body as string,
			[{ placement: 'head-append', html: '<title>Injected</title>' }],
			options,
		);
		const html = await new Response(transformed as BodyInit).text();

		expect(html).toContain('<title>About</title>');
		expect(html).not.toContain('<title>Injected</title>');
		expect(html.match(/<title>/g)).toHaveLength(1);
		expect(html).toContain('<meta property="og:title" content="About">');
	});

	it('leaves the browser build identity off a Page that runs no script', async () => {
		const file = write('src/pages/about.html', '<head><title>About</title></head><main>About</main>');
		requireAppRuntime(appConfig).processedAssets.restore({
			entries: [],
			browserOutputs: [],
			browserBuildId: 'published-build',
		});

		const html = String((await createRenderer().execute({ file })).body);

		expect(html).toContain('<title>About</title>');
		expect(html).not.toContain('eco-browser-build');
	});

	it('stamps the browser build identity before a copy in the head of an HTML Page', async () => {
		const file = write(
			'src/pages/about.html',
			'<head><meta content="stale" name="eco-browser-build"><title>About</title><script>go()</script></head><main>About</main>',
		);
		const ledger = requireAppRuntime(appConfig).processedAssets;
		const build = { entries: [], browserOutputs: [], browserBuildId: 'published-build' };
		ledger.restore(build);

		const result = await createRenderer().execute({ file });
		const html = String(result.body);

		expect(html).toContain('<title>About</title>');
		expect(html.match(/<meta[^>]*name="eco-browser-build"[^>]*>/)?.[0]).toBe(
			'<meta name="eco-browser-build" content="published-build">',
		);
	});

	it('wraps the Page in <body> when a JSX shell leaves <body> to its layouts', async () => {
		const file = write('src/pages/about.html', '<main>About</main>');
		const BodylessShell = (async ({ children }: HtmlTemplateProps) =>
			`<html><head><title>x</title></head>${children}</html>`) as EcoComponent<HtmlTemplateProps>;

		const html = String(await renderPage(createRenderer(), file, BodylessShell));

		expect(html).toMatch(/<body><main>About<\/main><\/body>/);
	});

	it('renders the html.html shell for a Page another Integration owns', async () => {
		write(
			'src/includes/html.html',
			'<html><head></head><body><header>Site</header><!-- eco:children --></body></html>',
		);
		appConfig = await finalizeEcoPagesConfig({ rootDir });
		const shell = loadHtmlPageModule(appConfig, appConfig.absolutePaths.htmlTemplatePath).default;

		const result = await createRenderer().renderComponent({
			component: shell,
			props: { children: '<main>From JSX</main>' },
		} as never);

		expect(result.html).toContain('<header>Site</header><main>From JSX</main>');
	});

	it('keeps processed inline CSS that contains </style> inside its element', async () => {
		vi.mocked(assetService.processDependencies).mockResolvedValueOnce([
			{ kind: 'stylesheet', content: '.quote::after { content: "</STYLE>"; } .after { color: red; }' },
		] as never);
		const file = write(
			'src/pages/about.html',
			"<head><style>@import './quote.css';</style></head><main>About</main>",
		);

		const html = String(
			await renderPage(createRenderer(), file, getBuiltInHtmlShell() as EcoComponent<HtmlTemplateProps>),
		);

		expect(html.match(/<\/style>/gi)).toHaveLength(1);
		expect(html).toMatch(/<style>[^<]*<\\\/STYLE>[^<]*\.after \{ color: red; \}<\/style>/);
	});

	it('emits a stylesheet both the shell and the Page declare once, from the shell', async () => {
		write('src/styles/site.css', 'body { color: red; }');
		write(
			'src/includes/html.html',
			'<html><head><link rel="stylesheet" href="../styles/site.css"></head><body><!-- eco:children --></body></html>',
		);
		const file = write(
			'src/pages/about.html',
			'<head><link rel="stylesheet" href="../styles/site.css"></head><main>About</main>',
		);
		appConfig = await finalizeEcoPagesConfig({ rootDir });
		const shell = loadHtmlPageModule(appConfig, appConfig.absolutePaths.htmlTemplatePath).default;

		const html = String(await renderPage(createRenderer(), file, shell as EcoComponent<HtmlTemplateProps>));

		expect(html.match(/href="\/assets\/site\.css"/g)).toHaveLength(1);
	});

	/** Runs `run` in development and returns the messages it logged with `appLogger.warn()`. */
	const devWarnings = async (run: () => Promise<unknown>) => {
		vi.stubEnv('NODE_ENV', 'development');
		const warn = vi.spyOn(appLogger, 'warn').mockReturnValue(appLogger);
		try {
			await run();
			return warn.mock.calls.map(([message]) => String(message));
		} finally {
			warn.mockRestore();
			vi.unstubAllEnvs();
		}
	};
	const builtInShell = () => getBuiltInHtmlShell() as EcoComponent<HtmlTemplateProps>;
	const loadShell = async (source: string) => {
		write('src/includes/html.html', source);
		appConfig = await finalizeEcoPagesConfig({ rootDir });
		return loadHtmlPageModule(appConfig, appConfig.absolutePaths.htmlTemplatePath)
			.default as EcoComponent<HtmlTemplateProps>;
	};

	describe('preload hints', () => {
		it('points a preload at the processed file of the shell, and warns once about one that names no processed file', async () => {
			write('src/styles/site.css', 'body { color: red; }');
			const shell = await loadShell(
				'<html><head><link rel="stylesheet" href="../styles/site.css"></head><body><!-- eco:children --></body></html>',
			);
			const file = write(
				'src/pages/about.html',
				'<head><link rel="preload" as="style" href="../styles/site.css"><link rel="preload" as="font" href="./font.woff2" crossorigin></head><main>About</main>',
			);
			const renderer = createRenderer();
			let html = '';

			const warnings = await devWarnings(async () => {
				html = String(await renderPage(renderer, file, shell));
				await renderPage(renderer, file, shell);
			});

			expect(html).toContain('<link rel="preload" as="style" href="/assets/site.css">');
			expect(html).toContain('<link rel="preload" as="font" href="./font.woff2" crossorigin>');
			expect(warnings).toHaveLength(1);
			expect(warnings[0]).toContain(
				'the preload for "./font.woff2" names no stylesheet or script this Page or its shell processes',
			);
		});

		it('points a preload at a stylesheet of the Page, processing the file once', async () => {
			write('src/pages/about.css', 'main { color: red; }');
			const file = write(
				'src/pages/about.html',
				'<head><link rel="preload" as="style" href="./about.css"><link rel="stylesheet" href="./about.css"></head><main>About</main>',
			);

			const html = String(await renderPage(createRenderer(), file, builtInShell()));

			expect(html).toContain('<link rel="preload" as="style" href="/assets/about.css">');
			expect(html).toContain('<link rel="stylesheet" href="/assets/about.css">');
			expect(processed.filter((definition) => 'filepath' in definition)).toHaveLength(1);
		});

		it('leaves a preload whose kind does not match the file as written, naming the right preload', async () => {
			write('src/pages/counter.ts', "console.log('counter');");
			write('src/pages/about.css', 'main { color: red; }');
			const file = write(
				'src/pages/about.html',
				'<head><link rel="preload" as="script" href="./counter.ts"><link rel="modulepreload" href="./about.css"><link rel="stylesheet" href="./about.css"></head><script type="module" src="./counter.ts"></script>',
			);
			enableHmr();
			const renderer = createRenderer();
			let html = '';

			const warnings = await devWarnings(async () => {
				html = String(await renderPage(renderer, file, builtInShell()));
			});

			expect(html).toContain('<link rel="preload" as="script" href="./counter.ts">');
			expect(html).toContain('<link rel="modulepreload" href="./about.css">');
			expect(warnings).toEqual([
				expect.stringContaining(
					'"./counter.ts" names a module script, so it is left as written. Use <link rel="modulepreload">',
				),
				expect.stringContaining(
					'"./about.css" names a stylesheet, so it is left as written. Use <link rel="preload" as="style">',
				),
			]);
		});

		it('rejects an integrity attribute on a preload it rewrites, and keeps one it leaves as written', async () => {
			write('src/pages/about.css', 'main { color: red; }');
			const rewritten = write(
				'src/pages/about.html',
				'<head><link rel="preload" as="style" href="./about.css" integrity="sha384-x"><link rel="stylesheet" href="./about.css"></head>',
			);
			const literal = write(
				'src/pages/font.html',
				'<head><link rel="preload" as="font" href="./font.woff2" integrity="sha384-x"></head>',
			);
			let html = '';

			await expect(renderPage(createRenderer(), rewritten, builtInShell())).rejects.toThrow(
				`${rewritten}: the preload for "./about.css" has an integrity attribute`,
			);
			const warnings = await devWarnings(async () => {
				html = String(await renderPage(createRenderer(), literal, builtInShell()));
			});

			expect(html).toContain('<link rel="preload" as="font" href="./font.woff2" integrity="sha384-x">');
			expect(warnings).toEqual([expect.stringContaining('the preload for "./font.woff2" names no stylesheet')]);
		});

		it('warns that a shell preload names a file only a Page loads', async () => {
			write('src/pages/about.css', 'main { color: red; }');
			write('src/pages/about.html', '<head><link rel="stylesheet" href="./about.css"></head><main>About</main>');
			const shell = await loadShell(
				'<html><head><link rel="preload" as="style" href="../pages/about.css"></head><body><!-- eco:children --></body></html>',
			);
			const file = write('src/pages/index.html', '<main>Home</main>');

			const warnings = await devWarnings(() => renderPage(createRenderer(), file, shell));

			expect(warnings).toEqual([
				expect.stringContaining(
					'the preload for "../pages/about.css" names a file only src/pages/about.html loads, so it is left as written. A preload in the shell can name only a file the shell loads',
				),
			]);
		});

		it('warns that a Page preloads a module script only another Page loads', async () => {
			write('src/pages/counter.ts', "console.log('counter');");
			write('src/pages/other.html', '<script type="module" src="./counter.ts"></script>');
			const file = write('src/pages/index.html', '<head><link rel="modulepreload" href="./counter.ts"></head>');

			vi.mocked(findHtmlFilesLoading).mockClear();
			const renderer = createRenderer();

			const warnings = await devWarnings(async () => {
				await renderPage(renderer, file, builtInShell());
				await renderPage(renderer, file, builtInShell());
			});

			expect(warnings).toEqual([
				expect.stringContaining(
					'the preload for "./counter.ts" names a file only src/pages/other.html loads, so it is left as written. Load the file on this Page too',
				),
			]);
			expect(findHtmlFilesLoading).toHaveBeenCalledTimes(1);
		});
	});

	it('warns once per file revision about a relative url() left in processed <style> output', async () => {
		const source = "<style>main { background: url('bg.png'); } h1 { background: url(/root.png); }</style>";
		const file = write('src/pages/about.html', `${source}<main>About</main>`);
		const renderer = createRenderer();

		const warnings = await devWarnings(async () => {
			await renderPage(renderer, file, builtInShell());
			await renderPage(renderer, file, builtInShell());
			writeFileSync(file, `${source}<main>About us</main>`);
			await renderPage(renderer, file, builtInShell());
		});

		expect(warnings).toHaveLength(2);
		expect(warnings[0]).toContain('url(bg.png) in a processed <style>');
		expect(warnings[1]).toBe(warnings[0]);
	});

	it('keys the origin of an inline <style> when it loads the Page, not on each render', async () => {
		const file = write('src/pages/about.html', '<style>main { color: red; }</style><main>About</main>');
		const renderer = new HtmlPageRenderer({
			appConfig,
			assetResolver: AssetProcessingService.createWithDefaultProcessors(appConfig),
			resolvedIntegrationDependencies: [],
		});
		const Page = loadHtmlPageModule(appConfig, file).default as IntegrationRendererRenderOptions['Page'];
		const keyPath = vi.spyOn(requireAppRuntime(appConfig).sourceKeys, 'key');
		const render = async () =>
			String(
				await renderer.render({
					params: {},
					query: {},
					props: {},
					file,
					metadata: { title: 'Site', description: 'Site' },
					Page,
					resolvedDependencies: [],
					HtmlTemplate: builtInShell(),
				}),
			);

		const first = await render();
		const second = await render();

		expect(keyPath.mock.calls.filter(([filePath]) => filePath === `${file}.css`)).toEqual([]);
		expect(first).toMatch(/<style>main\s*\{\s*color:\s*red;?\s*\}\s*<\/style>/);
		expect(second).toBe(first);
	});

	describe('module scripts, built for real', () => {
		let renderer: HtmlPageRenderer;
		const X_BTN_DEFINE = /customElements\.define\(["']x-btn/;
		const scriptUrls = (html: string) =>
			[...html.matchAll(/<script type="module" src="([^"]+)"/g)].map((match) => match[1]!);
		const readOutput = (url: string) => readFileSync(path.join(appConfig.absolutePaths.distDir, url), 'utf8');
		const outputsMatching = (pattern: RegExp) => {
			const distDir = appConfig.absolutePaths.distDir;
			return readdirSync(distDir, { recursive: true, encoding: 'utf8' })
				.map((name) => path.fromNative(name))
				.filter((name) => name.endsWith('.js') && pattern.test(readFileSync(path.join(distDir, name), 'utf8')));
		};
		/** The URLs of `entryUrls` and every file they import statically, transitively. */
		const loadedUrls = (entryUrls: string[]) => {
			const loaded = new Set<string>();
			const visit = (url: string) => {
				if (loaded.has(url)) return;
				loaded.add(url);
				for (const [, specifier] of readOutput(url).matchAll(/(?:from|import)\s*["'](\.{1,2}\/[^"']+)["']/g)) {
					visit(new URL(specifier!, `http://x${url}`).pathname);
				}
			};
			entryUrls.forEach(visit);
			return [...loaded];
		};
		const render = async (file: string) => {
			const shell = existsSync(appConfig.absolutePaths.htmlTemplatePath)
				? loadHtmlPageModule(appConfig, appConfig.absolutePaths.htmlTemplatePath).default
				: getBuiltInHtmlShell();
			return String(await renderPage(renderer, file, shell as EcoComponent<HtmlTemplateProps>));
		};
		const setup = async () => {
			appConfig = await finalizeEcoPagesConfig({ rootDir });
			renderer = new HtmlPageRenderer({
				appConfig,
				assetResolver: AssetProcessingService.createWithDefaultProcessors(appConfig),
				resolvedIntegrationDependencies: [],
			});
		};

		beforeEach(() => {
			write('src/components/x-btn.ts', "customElements.define('x-btn', class XBtn extends HTMLElement {});");
		});

		it('emits a module two scripts of one Page import once, imported by both', async () => {
			write('src/pages/header.ts', "import '../components/x-btn.ts';\nconsole.log('header');");
			write('src/pages/footer.ts', "import '../components/x-btn.ts';\nconsole.log('footer');");
			const file = write(
				'src/pages/index.html',
				'<head><script type="module" src="./header.ts"></script></head><main>Home</main><script type="module" src="./footer.ts"></script>',
			);
			await setup();

			const entryUrls = scriptUrls(await render(file));

			const definers = outputsMatching(X_BTN_DEFINE);
			expect(entryUrls).toHaveLength(2);
			expect(definers).toHaveLength(1);
			for (const url of entryUrls) {
				expect(loadedUrls([url])).toContain(`/${definers[0]}`);
			}
		});

		it('emits a module a shell script and a Page script import once', async () => {
			write('src/includes/router.ts', "import '../components/x-btn.ts';\nconsole.log('router');");
			write(
				'src/includes/html.html',
				'<html><head><script type="module" src="./router.ts"></script></head><body><!-- eco:children --></body></html>',
			);
			write('src/pages/counter.ts', "import '../components/x-btn.ts';\nconsole.log('counter');");
			const file = write(
				'src/pages/index.html',
				'<main>Home</main><script type="module" src="./counter.ts"></script>',
			);
			await setup();

			const entryUrls = scriptUrls(await render(file));

			const definers = outputsMatching(X_BTN_DEFINE);
			expect(entryUrls).toHaveLength(2);
			expect(definers).toHaveLength(1);
			for (const url of entryUrls) {
				expect(loadedUrls([url])).toContain(`/${definers[0]}`);
			}
		});

		it('emits a package two scripts on different Pages import once, keeping each script URL', async () => {
			write('node_modules/tiny-pkg/package.json', '{ "name": "tiny-pkg", "type": "module", "main": "index.js" }');
			write('node_modules/tiny-pkg/index.js', "export const tiny = () => 'TINY_PKG_CODE';");
			write('src/components/store.ts', "import { tiny } from 'tiny-pkg';\nexport const items = [tiny()];");
			write('src/pages/widget.ts', "import { items } from '../components/store.ts';\nconsole.log(items);");
			write('src/pages/plain.ts', "import { tiny } from 'tiny-pkg';\nconsole.log(tiny());");
			const alone = write(
				'src/pages/alone.html',
				'<main>A</main><script type="module" src="./widget.ts"></script>',
			);
			const withPlain = write(
				'src/pages/with-plain.html',
				'<main>B</main><script type="module" src="./widget.ts"></script><script type="module" src="./plain.ts"></script>',
			);
			await setup();

			const [aloneWidget] = scriptUrls(await render(alone));
			const [withPlainWidget, plain] = scriptUrls(await render(withPlain));

			expect(withPlainWidget).toBe(aloneWidget);
			const packageFiles = outputsMatching(/TINY_PKG_CODE/);
			expect(packageFiles).toHaveLength(1);
			expect(loadedUrls([aloneWidget!])).toContain(`/${packageFiles[0]}`);
			expect(loadedUrls([plain!])).toContain(`/${packageFiles[0]}`);
		});

		it('loads no module that only another Page uses', async () => {
			write('src/components/shared.ts', "export const shared = 'SHARED_CODE';");
			write('src/components/dashboard-only.ts', "export const dashboardOnly = 'DASHBOARD_ONLY_CODE';");
			write('src/pages/home.ts', "import { shared } from '../components/shared.ts';\nconsole.log(shared);");
			write(
				'src/pages/dashboard.ts',
				"import { shared } from '../components/shared.ts';\nimport { dashboardOnly } from '../components/dashboard-only.ts';\nconsole.log(shared, dashboardOnly);",
			);
			write(
				'src/pages/dashboard-chart.ts',
				"import { dashboardOnly } from '../components/dashboard-only.ts';\nconsole.log('chart', dashboardOnly);",
			);
			const home = write(
				'src/pages/index.html',
				'<main>Home</main><script type="module" src="./home.ts"></script>',
			);
			write(
				'src/pages/dashboard.html',
				'<main>Dashboard</main><script type="module" src="./dashboard.ts"></script><script type="module" src="./dashboard-chart.ts"></script>',
			);
			await setup();

			const loaded = loadedUrls(scriptUrls(await render(home)))
				.map(readOutput)
				.join('\n');

			expect(loaded).toContain('SHARED_CODE');
			expect(loaded).not.toContain('DASHBOARD_ONLY_CODE');
		});

		it('rebuilds an edited script while HMR is off outside production', async () => {
			const script = write('src/pages/counter.ts', "console.log('FIRST_VERSION');");
			const file = write(
				'src/pages/index.html',
				'<main>Home</main><script type="module" src="./counter.ts"></script>',
			);
			await setup();
			const [first] = scriptUrls(await render(file));

			writeFileSync(script, "console.log('SECOND_VERSION_LONGER');");
			const [second] = scriptUrls(await render(file));

			expect(readOutput(first!)).toContain('FIRST_VERSION');
			expect(readOutput(second!)).toContain('SECOND_VERSION_LONGER');
		});

		it('builds again after a failed build once an imported module is fixed', async () => {
			write('src/components/broken.ts', 'export const broken = ;');
			write('src/pages/counter.ts', "import { broken } from '../components/broken.ts';\nconsole.log(broken);");
			const file = write(
				'src/pages/index.html',
				'<main>Home</main><script type="module" src="./counter.ts"></script>',
			);
			await setup();
			await expect(render(file)).rejects.toThrow('Could not build the HTML Page module scripts');
			await expect(render(file)).rejects.toThrow(/broken\.ts:\d+:\d+: /);

			write('src/components/broken.ts', "export const broken = 'FIXED';");
			const [url] = scriptUrls(await render(file));

			expect(loadedUrls([url!]).map(readOutput).join('\n')).toContain('FIXED');
		});

		it('builds a script created after another Page was built', async () => {
			write('src/pages/about.ts', "console.log('about');");
			const about = write(
				'src/pages/about.html',
				'<main>About</main><script type="module" src="./about.ts"></script>',
			);
			const file = write(
				'src/pages/index.html',
				'<main>Home</main><script type="module" src="./counter.ts"></script>',
			);
			await setup();
			await render(about);

			write('src/pages/counter.ts', "console.log('CREATED_LATER');");
			const [url] = scriptUrls(await render(file));

			expect(readOutput(url!)).toContain('CREATED_LATER');
		});

		it.each(['src/views/notes.html', 'src/pages/_notes.html'])(
			'builds the script of the view %s, loaded after a Page was built',
			async (file) => {
				write('src/pages/counter.ts', 'console.log(1);');
				const page = write('src/pages/index.html', '<script type="module" src="./counter.ts"></script>');
				write(path.join(path.dirname(file), 'notes.ts'), 'console.log(2);');
				const view = write(file, '<script type="module" src="./notes.ts"></script>');
				await setup();
				await render(page);

				const [url] = scriptUrls(await render(view));

				expect(readOutput(url!)).toContain('console.log(2)');
			},
		);

		it('keeps rendering a Page after a loaded view is broken or deleted', async () => {
			write('src/pages/counter.ts', 'console.log(1);');
			const page = write('src/pages/index.html', '<script type="module" src="./counter.ts"></script>');
			write('src/views/notes.ts', 'console.log(2);');
			const view = write('src/views/notes.html', '<script type="module" src="./notes.ts"></script>');
			await setup();
			await render(view);

			write('src/views/notes.html', '<head></head><head></head>');
			expect(scriptUrls(await render(page))).toHaveLength(1);

			rmSync(view);
			expect(scriptUrls(await render(page))).toHaveLength(1);
		});

		it('lists no HTML file when another Integration owns .html', async () => {
			write('src/pages/counter.ts', 'console.log(1);');
			const page = write('src/pages/index.html', '<script type="module" src="./counter.ts"></script>');
			await setup();
			expect(collectHtmlPageModuleScriptBuildInputs(appConfig, []).htmlFiles).toEqual([page]);

			Object.assign(appConfig, { integrations: [{ name: 'own-html', extensions: ['.html'] }] });

			expect(collectHtmlPageModuleScriptBuildInputs(appConfig, []).htmlFiles).toEqual([]);
		});

		it('renders a Page while another Page does not compile', async () => {
			write('src/pages/counter.ts', "console.log('counter');");
			write('src/pages/broken.html', '<head></head><head></head><main>Broken</main>');
			const file = write(
				'src/pages/index.html',
				'<main>Home</main><script type="module" src="./counter.ts"></script>',
			);
			await setup();

			const [url] = scriptUrls(await render(file));

			expect(readOutput(url!)).toContain('counter');
		});

		it('rejects a module script that imports a stylesheet, naming the HTML file and the stylesheet', async () => {
			write('src/pages/styles.css', 'main { color: red; }');
			write('src/pages/main.ts', "import './styles.css';\nconsole.log('main');");
			const file = write(
				'src/pages/index.html',
				'<main>Home</main><script type="module" src="./main.ts"></script>',
			);
			await setup();

			await expect(render(file)).rejects.toThrow(
				'src/pages/index.html: "./main.ts" imports src/pages/styles.css, which a module script cannot add to the Page. Load it with <link rel="stylesheet" href="./styles.css"> in src/pages/index.html instead.',
			);
		});

		it('renders another Page while one Page loads a script that imports a stylesheet', async () => {
			write('src/components/theme.css', 'main { color: red; }');
			write('src/components/theme.ts', "import './theme.css';\nexport const theme = 'dark';");
			write('src/pages/main.ts', "import { theme } from '../components/theme.ts';\nconsole.log(theme);");
			write('src/pages/counter.ts', "console.log('COUNTER_CODE');");
			const styled = write(
				'src/pages/styled.html',
				'<main>Styled</main><script type="module" src="./main.ts"></script>',
			);
			const file = write(
				'src/pages/index.html',
				'<main>Home</main><script type="module" src="./counter.ts"></script>',
			);
			await setup();

			await expect(render(styled)).rejects.toThrow(
				'imports src/components/theme.css through src/components/theme.ts',
			);
			const [url] = scriptUrls(await render(file));

			expect(readOutput(url!)).toContain('COUNTER_CODE');
		});

		it('rejects every Page that loads a script importing a stylesheet', async () => {
			write('src/pages/styles.css', 'main { color: red; }');
			write('src/pages/main.ts', "import './styles.css';");
			const first = write(
				'src/pages/first.html',
				'<main>1</main><script type="module" src="./main.ts"></script>',
			);
			const second = write(
				'src/pages/second.html',
				'<main>2</main><script type="module" src="./main.ts"></script>',
			);
			await setup();

			await expect(render(first)).rejects.toThrow(
				'src/pages/first.html: "./main.ts" imports src/pages/styles.css',
			);
			await expect(render(second)).rejects.toThrow(
				'src/pages/second.html: "./main.ts" imports src/pages/styles.css',
			);
		});

		it('builds a script once the stylesheet import of a module it imports is removed', async () => {
			write('src/components/theme.css', 'main { color: red; }');
			const theme = write('src/components/theme.ts', "import './theme.css';\nexport const theme = 'dark';");
			write('src/pages/main.ts', "import { theme } from '../components/theme.ts';\nconsole.log(theme);");
			const file = write(
				'src/pages/index.html',
				'<main>Home</main><script type="module" src="./main.ts"></script>',
			);
			await setup();
			await expect(render(file)).rejects.toThrow('imports src/components/theme.css');

			writeFileSync(theme, "export const theme = 'THEME_FIXED';");
			const [url] = scriptUrls(await render(file));

			expect(loadedUrls([url!]).map(readOutput).join('\n')).toContain('THEME_FIXED');
		});

		it('rejects a script that re-exports a stylesheet, and renders another Page', async () => {
			write('src/pages/styles.css', 'main { color: red; }');
			write('src/pages/main.ts', "export * from './styles.css';");
			write('src/pages/counter.ts', "console.log('COUNTER_CODE');");
			const styled = write(
				'src/pages/styled.html',
				'<main>S</main><script type="module" src="./main.ts"></script>',
			);
			const file = write(
				'src/pages/index.html',
				'<main>Home</main><script type="module" src="./counter.ts"></script>',
			);
			await setup();

			await expect(render(styled)).rejects.toThrow('"./main.ts" imports src/pages/styles.css');
			expect(readOutput(scriptUrls(await render(file))[0]!)).toContain('COUNTER_CODE');
		});

		it('points a modulepreload for a module script at the emitted file', async () => {
			write('src/pages/counter.ts', "import '../components/x-btn.ts';\nconsole.log('counter');");
			const file = write(
				'src/pages/index.html',
				'<head><link rel="modulepreload" href="./counter.ts"></head><main>Home</main><script type="module" src="./counter.ts"></script>',
			);
			await setup();

			const html = await render(file);

			const [scriptUrl] = scriptUrls(html);
			expect(scriptUrl).toMatch(/^\/assets\/pages\/counter-[^/]+\.js$/);
			expect(html).toContain(`<link rel="modulepreload" href="${scriptUrl}">`);
			expect(readOutput(scriptUrl!)).toContain('console.log("counter")');
		});

		it('emits a separate entry for module scripts whose paths differ only by extension', async () => {
			write('src/pages/a.ts', "console.log('from ts');");
			write('src/pages/a.js', "console.log('from js');");
			const file = write(
				'src/pages/index.html',
				'<main>Home</main><script type="module" src="./a.ts"></script><script type="module" src="./a.js"></script>',
			);
			await setup();

			const [tsUrl, jsUrl] = scriptUrls(await render(file));

			expect(readOutput(tsUrl!)).toContain('from ts');
			expect(readOutput(jsUrl!)).toContain('from js');
		});
	});

	describe('module scripts with HMR', () => {
		const renderWithHmr = (file: string) => {
			enableHmr();
			return renderPage(createRenderer(), file, getBuiltInHtmlShell() as EcoComponent<HtmlTemplateProps>).then(
				String,
			);
		};
		const page = (script: string) =>
			write('src/pages/index.html', `<main>Home</main><script type="module" src="./${script}"></script>`);

		it('rejects a module script that imports a stylesheet until the import is removed', async () => {
			write('src/pages/styles.css', 'main { color: red; }');
			const main = write('src/pages/main.ts', "import './styles.css';\nconsole.log('main');");
			const file = page('main.ts');

			await expect(renderWithHmr(file)).rejects.toThrow(
				'src/pages/index.html: "./main.ts" imports src/pages/styles.css',
			);
			writeFileSync(main, "console.log('main without the stylesheet');");

			expect(await renderWithHmr(file)).toContain('<script type="module" src="/assets/main.ts">');
		});

		it('points a modulepreload for a module script at its HMR URL', async () => {
			write('src/pages/main.ts', "console.log('main');");
			const file = write(
				'src/pages/index.html',
				'<head><link rel="modulepreload" href="./main.ts"></head><script type="module" src="./main.ts"></script>',
			);

			expect(await renderWithHmr(file)).toContain('<link rel="modulepreload" href="/assets/main.ts">');
		});

		it('renders a script that imports a stylesheet as a string', async () => {
			write('src/pages/styles.css', 'main { color: red; }');
			write(
				'src/pages/element.ts',
				"import styles from './styles.css';\nexport { default } from './styles.css';",
			);

			expect(await renderWithHmr(page('element.ts'))).toContain(
				'<script type="module" src="/assets/element.ts">',
			);
		});

		it('does not follow type-only imports', async () => {
			write('src/pages/styles.css', 'main { color: red; }');
			write('src/pages/types.ts', "import './styles.css';\nexport type Theme = 'dark';");
			write(
				'src/pages/main.ts',
				"import type { Theme } from './types.ts';\nimport { type Theme as T } from './types.ts';\nexport type { Theme as U } from './types.ts';\nconsole.log('main');",
			);

			expect(await renderWithHmr(page('main.ts'))).toContain('<script type="module" src="/assets/main.ts">');
		});

		it('allows a stylesheet import the component meta transform moves into Component Dependencies', async () => {
			appConfig.integrations.push({ name: 'test-string', extensions: ['.eco.ts'] } as never);
			write('src/components/card.css', '.card { color: red; }');
			write(
				'src/components/card.eco.ts',
				"import { eco } from '@ecopages/core';\nimport './card.css';\nexport const Card = eco.component({ render: () => '<div></div>' });",
			);
			write('src/pages/main.ts', "import { Card } from '../components/card.eco.ts';\nconsole.log(Card);");

			expect(await renderWithHmr(page('main.ts'))).toContain('<script type="module" src="/assets/main.ts">');
		});

		it('allows a package stylesheet import the component meta transform moves into Component Dependencies', async () => {
			appConfig.integrations.push({ name: 'test-string', extensions: ['.eco.ts'] } as never);
			write('node_modules/slider/package.json', '{ "name": "slider", "exports": { "./css": "./slider.css" } }');
			write('node_modules/slider/slider.css', '.slider {}');
			write(
				'src/components/card.eco.ts',
				"import { eco } from '@ecopages/core';\nimport 'slider/css';\nexport const Card = eco.component({ render: () => '<div></div>' });",
			);
			write('src/pages/main.ts', "import { Card } from '../components/card.eco.ts';\nconsole.log(Card);");

			expect(await renderWithHmr(page('main.ts'))).toContain('<script type="module" src="/assets/main.ts">');
		});

		it('rejects a stylesheet re-export from a component file, which the component meta transform keeps', async () => {
			appConfig.integrations.push({ name: 'test-string', extensions: ['.eco.ts'] } as never);
			write('src/components/card.css', '.card { color: red; }');
			write(
				'src/components/card.eco.ts',
				"import { eco } from '@ecopages/core';\nexport * from './card.css';\nexport const Card = eco.component({ render: () => '<div></div>' });",
			);
			write('src/pages/main.ts', "import { Card } from '../components/card.eco.ts';\nconsole.log(Card);");

			await expect(renderWithHmr(page('main.ts'))).rejects.toThrow('imports src/components/card.css');
		});

		it('rejects an empty named re-export of a stylesheet', async () => {
			write('src/pages/styles.css', 'main { color: red; }');
			write('src/pages/main.ts', "export {} from './styles.css';");

			await expect(renderWithHmr(page('main.ts'))).rejects.toThrow('"./main.ts" imports src/pages/styles.css');
		});

		it('rejects a package stylesheet, asking to copy it under the source directory', async () => {
			write(
				'node_modules/slider/package.json',
				'{ "name": "slider", "exports": { "./css": "./slider.css", "./raw.css": "./raw.css" } }',
			);
			write('node_modules/slider/slider.css', '.slider {}');
			write('src/pages/main.ts', "import 'slider/css';");
			write('src/pages/other.ts', "import 'unresolved-ui/style.css';");

			await expect(renderWithHmr(page('main.ts'))).rejects.toThrow(
				'"./main.ts" imports node_modules/slider/slider.css, which a module script cannot add to the Page. A <link> cannot point outside src, so copy the stylesheet under src and link it from src/pages/index.html instead.',
			);
			await expect(renderWithHmr(page('other.ts'))).rejects.toThrow(
				'"./other.ts" imports unresolved-ui/style.css, which a module script cannot add to the Page. A <link> cannot point outside src',
			);
		});
	});

	it('renders a built HTML Page at a sealed start by the keys it compiled, with no source deployed', async () => {
		write('src/pages/site.css', 'main { color: red; }');
		write('src/pages/counter.ts', 'console.log(1);');
		const file = write(
			'src/pages/index.html',
			'<head><link rel="stylesheet" href="./site.css"></head><main>Home</main><script type="module" src="./counter.ts"></script>',
		);
		const built = serializeHtmlPageModule(loadHtmlPageModule(appConfig, file), rootDir);
		rmSync(at('src'), { recursive: true });
		vi.stubEnv('NODE_ENV', 'production');
		onTestFinished(() => {
			vi.unstubAllEnvs();
		});
		appConfig = await finalizeEcoPagesConfig({ rootDir });
		restorePrebuiltHtmlPageModuleScriptUrls(appConfig, new Map([['src/pages/counter.ts', '/assets/counter.js']]));
		requireAppRuntime(appConfig).processedAssets.seal();
		const sealedService = {
			processDependencies: vi.fn(async (definitions: AssetDefinition[]) =>
				definitions.map((definition) => ({
					kind: definition.kind,
					srcUrl: definition.source === 'file' ? `/assets/${definition.sourceKey}` : undefined,
				})),
			),
		} as unknown as AssetResolver;
		const renderer = new HtmlPageRenderer({
			appConfig,
			assetResolver: sealedService,
			resolvedIntegrationDependencies: [],
		});

		const html = String(
			await renderer.render({
				params: {},
				query: {},
				props: {},
				file,
				metadata: { title: 'Site', description: 'Site' },
				Page: reviveHtmlPageModule(built, rootDir).default as IntegrationRendererRenderOptions['Page'],
				resolvedDependencies: [],
				HtmlTemplate: getBuiltInHtmlShell() as EcoComponent<HtmlTemplateProps>,
			}),
		);

		expect(html).toContain('href="/assets/src/pages/site.css"');
		expect(html).toContain('src="/assets/counter.js"');
	});

	it('names the HTML file and the reference when a local asset does not exist', async () => {
		const file = write(
			'src/pages/about.html',
			'<head><link rel="stylesheet" href="./missing.css"></head><main>About</main>',
		);

		await expect(
			renderPage(createRenderer(), file, getBuiltInHtmlShell() as EcoComponent<HtmlTemplateProps>),
		).rejects.toThrow(`${file}: "./missing.css" does not exist`);
	});
});
