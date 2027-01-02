import { describe, expect, it } from 'vitest';
import { createPagePackage, type ProcessedAsset } from '../assets/asset-processing-service/index.js';
import { buildIslandHostAttributes } from '../islands/island-host.ts';
import {
	applyAttributesToRootElement,
	HtmlTransformerService,
	type PageAssetInjection,
} from './html-transformer.service.ts';

type InjectionScenario = {
	label: string;
	html: string;
	dependencies: ProcessedAsset[];
	expected: string;
};

const INJECTION_SCENARIOS: InjectionScenario[] = [
	{
		label: 'places head and body dependencies before the closing tags',
		html: '<html><head><title>Matrix</title></head><body><main>Page content</main></body></html>',
		dependencies: [
			{
				kind: 'stylesheet',
				inline: false,
				position: 'head',
				srcUrl: '/matrix.css',
				attributes: { media: 'screen' },
			},
			{
				kind: 'script',
				inline: true,
				content: 'window.matrix = true;',
				position: 'head',
				srcUrl: '/matrix-inline.js',
				attributes: { id: 'matrix-inline' },
			},
			{
				kind: 'script',
				inline: false,
				position: 'body',
				srcUrl: '/matrix-body.js',
				attributes: { defer: 'true' },
			},
		],
		expected:
			'<html><head><title>Matrix</title><link rel="stylesheet" href="/matrix.css" media="screen"><script id="matrix-inline">window.matrix = true;</script></head><body><main>Page content</main><script src="/matrix-body.js" defer="true"></script></body></html>',
	},
	{
		label: 'skips scripts excluded from html',
		html: '<html><head></head><body><section>Visible</section></body></html>',
		dependencies: [
			{ kind: 'script', inline: false, position: 'body', srcUrl: '/excluded.js', excludeFromHtml: true },
			{ kind: 'script', inline: false, position: 'body', srcUrl: '/included.js' },
		],
		expected:
			'<html><head></head><body><section>Visible</section><script src="/included.js"></script></body></html>',
	},
	{
		label: 'defaults scripts to the body and keeps stylesheets in the head',
		html: '<html><head></head><body><div><span>Nested</span></div></body></html>',
		dependencies: [
			{
				kind: 'stylesheet',
				inline: true,
				position: 'head',
				content: '.nested{color:red;}',
				srcUrl: '/nested.css',
				attributes: { 'data-test': 'inline-style' },
			},
			{ kind: 'script', inline: true, content: 'const x = 1;', srcUrl: '/inline.js' } as ProcessedAsset,
		],
		expected:
			'<html><head><style data-test="inline-style">.nested{color:red;}</style></head><body><div><span>Nested</span></div><script>const x = 1;</script></body></html>',
	},
	{
		label: 'ignores head and body tags inside scripts and comments',
		html: '<html><head><script>document.write("</head><body>")</script></head><body><!-- </body> --><main>M</main></body></html>',
		dependencies: [
			{ kind: 'stylesheet', inline: false, position: 'head', srcUrl: '/a.css' },
			{ kind: 'script', inline: false, position: 'body', srcUrl: '/b.js' },
		],
		expected:
			'<html><head><script>document.write("</head><body>")</script><link rel="stylesheet" href="/a.css"></head><body><!-- </body> --><main>M</main><script src="/b.js"></script></body></html>',
	},
];

async function injectPageAssets(html: string, input: PageAssetInjection): Promise<string> {
	return new HtmlTransformerService().transform(html, input);
}

describe('HtmlTransformerService', () => {
	it.each(INJECTION_SCENARIOS)('$label', async ({ html, dependencies, expected }) => {
		expect(await injectPageAssets(html, { pagePackage: createPagePackage(dependencies) })).toBe(expected);
	});

	it.each([
		['<demo-host data-needs-runtime=""></demo-host>', true],
		['<demo-host DATA-NEEDS-RUNTIME></demo-host>', true],
		['<demo-host title="data-needs-runtime"></demo-host>', false],
		['<!-- <demo-host data-needs-runtime> --><script>"<demo-host data-needs-runtime>"</script>', false],
	])(
		'injects a conditional script and its preload according to element attributes in %s',
		async (markup, expected) => {
			const pagePackage = createPagePackage([
				{
					kind: 'script',
					position: 'head',
					srcUrl: '/runtime.js',
					requiredElementAttribute: 'data-needs-runtime',
				},
				{
					kind: 'script',
					srcUrl: '/runtime-dependency.js',
					excludeFromHtml: true,
					preload: true,
					requiredElementAttribute: 'data-needs-runtime',
				},
				{ kind: 'script', srcUrl: '/page.js' },
			]);
			const html = await injectPageAssets(`<html><head></head><body>${markup}</body></html>`, { pagePackage });

			expect(html.includes('<script src="/runtime.js"></script>')).toBe(expected);
			expect(html.includes('<link rel="modulepreload" href="/runtime-dependency.js">')).toBe(expected);
			expect(html).toContain('<script src="/page.js"></script>');
		},
	);

	describe('the preload of a module that elements name by its URL', () => {
		const island = (name: string, preloadImports: string[]) =>
			({
				kind: 'script',
				srcUrl: `/${name}.js`,
				excludeFromHtml: true,
				preload: true,
				preloadImports,
				requiredElementAttribute: 'data-module',
				requiredElementNamesUrl: true,
			}) as ProcessedAsset;
		const pagePackage = createPagePackage([
			{ kind: 'script', srcUrl: '/page.js', excludeFromHtml: true, preload: true },
			island('a', ['/react.js', '/only-a.js']),
			island('b&c', ['/react.js', '/shared.js']),
			island('d', ['/shared.js', '/react.js']),
		]);
		const readPreloads = async (body: string, options: { hasLateContent?: boolean; nonce?: string } = {}) => {
			const html = await injectPageAssets(`<html><head></head><body>${body}</body></html>`, {
				pagePackage,
				...options,
			});
			return [...html.matchAll(/<link rel="modulepreload" href="([^"]+)"/g)].map(([, href]) => href);
		};

		it('is written in the declared order for the named modules, with the chunks they import', async () => {
			expect(await readPreloads('<i data-module="/d.js"></i><i data-module="/b&amp;c.js"></i>')).toEqual([
				'/page.js',
				'/b&amp;c.js',
				'/react.js',
				'/shared.js',
				'/d.js',
			]);
		});

		it('is left out for a document that names none', async () => {
			expect(await readPreloads('<i data-module="/other.js" title="/a.js"></i>')).toEqual(['/page.js']);
		});

		it('is written for every module when later content can name them', async () => {
			expect(await readPreloads('', { hasLateContent: true })).toEqual(
				expect.arrayContaining(['/a.js', '/b&amp;c.js', '/d.js']),
			);
		});
	});

	it('injects html contributions into explicit document slots in array order', async () => {
		const html = await injectPageAssets(
			'<html><head><title>Base</title></head><body><main>Page</main></body></html>',
			{
				contributions: [
					{ placement: 'head-prepend', html: '<meta name="first">' },
					{ placement: 'head-prepend', html: '<meta name="second">' },
					{ placement: 'head-append', html: '<script>window.headAppend = true;</script>' },
					{ placement: 'body-prepend', html: '<div id="body-prepend"></div>' },
					{ placement: 'body-append', html: '<div id="body-append"></div>' },
				],
			},
		);

		expect(html).toBe(
			'<html><head><meta name="first"><meta name="second"><title>Base</title><script>window.headAppend = true;</script></head><body><div id="body-prepend"></div><main>Page</main><div id="body-append"></div></body></html>',
		);
	});

	it('escapes asset URLs and declared attribute values', async () => {
		const pagePackage = createPagePackage([
			{
				kind: 'script',
				inline: false,
				position: 'head',
				srcUrl: '/assets/app.js?value="x"&mode=<fast>',
				attributes: { 'data-config': '{"enabled":true}&' },
			} as ProcessedAsset,
			{
				kind: 'stylesheet',
				inline: false,
				position: 'head',
				srcUrl: '/assets/app.css?theme="dark"&mode=<fast>',
				attributes: { media: 'screen & print' },
			} as ProcessedAsset,
		]);

		expect(await injectPageAssets('<html><head></head><body></body></html>', { pagePackage })).toBe(
			'<html><head><script src="/assets/app.js?value=&quot;x&quot;&amp;mode=&lt;fast&gt;" data-config="{&quot;enabled&quot;:true}&amp;"></script><link rel="stylesheet" href="/assets/app.css?theme=&quot;dark&quot;&amp;mode=&lt;fast&gt;" media="screen &amp; print"></head><body></body></html>',
		);
	});

	it('writes the rel a stylesheet declares once, and none on an inline one', () => {
		const stylesheet = (asset: object) => ({ kind: 'stylesheet', position: 'head', ...asset }) as ProcessedAsset;
		const html = new HtmlTransformerService().transform('<html><head></head></html>', {
			pagePackage: createPagePackage([
				stylesheet({ inline: false, srcUrl: '/a.css', attributes: { rel: 'stylesheet' } }),
				stylesheet({
					inline: false,
					srcUrl: '/b.css',
					attributes: { rel: 'alternate stylesheet', title: 'B' },
				}),
				stylesheet({ inline: true, content: 'a{}', attributes: { rel: 'stylesheet' } }),
			]),
		});
		expect(html).toBe(
			'<html><head><link rel="stylesheet" href="/a.css"><link rel="alternate stylesheet" href="/b.css" title="B"><style>a{}</style></head></html>',
		);
	});

	it('skips head injection when the document has no head element', async () => {
		expect(
			await injectPageAssets('<body><main>M</main></body>', {
				pagePackage: createPagePackage([
					{ kind: 'stylesheet', inline: false, position: 'head', srcUrl: '/a.css' },
					{ kind: 'script', inline: false, position: 'body', srcUrl: '/b.js' },
				]),
			}),
		).toBe('<body><main>M</main><script src="/b.js"></script></body>');
	});

	it('should apply attributes to the html element', () => {
		const transformer = new HtmlTransformerService();
		const result = transformer.applyAttributesToHtmlElement(
			'<!DOCTYPE html><html lang="en"><body>Hello</body></html>',
			{
				'data-eco-document-owner': 'react-router',
			},
		);

		expect(result).toContain('<html lang="en" data-eco-document-owner="react-router">');
	});

	it('should apply attributes to the root element after leading whitespace', () => {
		const result = applyAttributesToRootElement('   <aside>Content</aside>', { 'aria-live': 'polite' });

		expect(result).toBe('   <aside aria-live="polite">Content</aside>');
	});

	it('leaves a lone Foreign Subtree token as it is, since it is no element yet', () => {
		const token = '__kitajs_foreign_subtree__root__1__';

		expect(applyAttributesToRootElement(token, { 'data-a': '1' })).toBe(token);
	});

	it('leaves markup with two root elements as it is', () => {
		expect(applyAttributesToRootElement('<p>a</p><p>b</p>', { 'data-a': '1' })).toBe('<p>a</p><p>b</p>');
	});

	it('replaces an attribute the target already has instead of duplicating it', () => {
		expect(
			applyAttributesToRootElement('<div data-eco-component-id="old">x</div>', {
				'data-eco-component-id': 'new',
			}),
		).toBe('<div data-eco-component-id="new">x</div>');
	});

	it('stamps nothing when text or a comment precedes the fragment root', () => {
		const litRender = '<!--lit-part AbC=--><lit-counter count="0"></lit-counter><!--/lit-part-->';

		expect(applyAttributesToRootElement(litRender, { 'data-a': '1' })).toBe(litRender);
		expect(applyAttributesToRootElement('text <span>x</span>', { 'data-a': '1' })).toBe('text <span>x</span>');
	});

	it('ignores tags in comments and scripts and quoted > when stamping', () => {
		const transformer = new HtmlTransformerService();

		expect(
			transformer.applyAttributesToHtmlElement('<!-- <html> --><script>"<html>"</script><html data-a="x>y">', {
				lang: 'en',
			}),
		).toBe('<!-- <html> --><script>"<html>"</script><html data-a="x>y" lang="en">');
	});

	it('escapes quotes in stamped values, keeps empty values and skips empty names', () => {
		expect(applyAttributesToRootElement('<div>x</div>', { title: 'a "b"', 'data-empty': '', '': 'v' })).toBe(
			'<div title="a &quot;b&quot;" data-empty="">x</div>',
		);
		expect(applyAttributesToRootElement('<div>x</div>', { '': 'v' })).toBe('<div>x</div>');
	});

	it('stamps the data-eco-island presence marker on a Foreign Subtree Island Host', () => {
		expect(
			applyAttributesToRootElement(
				'<lit-x>a</lit-x>',
				buildIslandHostAttributes({ integrationName: 'lit', componentInstanceId: 'c1' }),
			),
		).toBe('<lit-x data-eco-island="" data-eco-component-id="c1" data-eco-island-integration="lit">a</lit-x>');
	});

	it('injects the page package html assets', async () => {
		const html = await injectPageAssets('<html><head></head><body></body></html>', {
			pagePackage: {
				assets: [
					{
						kind: 'script',
						srcUrl: '/ignored.js',
						position: 'body',
					},
				],
				htmlAssets: [
					{
						kind: 'script',
						srcUrl: '/chosen.js',
						position: 'body',
					},
				],
				inlineAssets: [],
				separateAssets: [],
				dynamicChunks: [],
			},
		});

		expect(html).toContain('<script src="/chosen.js"></script>');
		expect(html).not.toContain('/ignored.js');
	});

	it('injects page browser entry assets while keeping chunk assets out of initial html', async () => {
		const routeStylesheet = {
			kind: 'stylesheet',
			srcUrl: '/route.css',
			position: 'head',
		} as ProcessedAsset;
		const entryScript = {
			kind: 'script',
			srcUrl: '/page-entry.js',
			position: 'head',
			packageRole: 'page-script',
		} as ProcessedAsset;
		const chunkScript = {
			kind: 'script',
			srcUrl: '/page-chunk.js',
			position: 'body',
			packageRole: 'dynamic-chunk',
		} as ProcessedAsset;

		const html = await injectPageAssets('<html><head></head><body></body></html>', {
			pagePackage: {
				assets: [routeStylesheet, entryScript, chunkScript],
				pageBrowserGraph: {
					entryAssets: [entryScript],
					chunkAssets: [chunkScript],
				},
				htmlAssets: [routeStylesheet, entryScript, chunkScript],
				pageScript: entryScript,
				inlineAssets: [],
				separateAssets: [],
				dynamicChunks: [chunkScript],
			},
		});
		expect(html).toContain('<link rel="stylesheet" href="/route.css">');
		expect(html).toContain('<script src="/page-entry.js"></script>');
		expect(html).not.toContain('/page-chunk.js');
	});

	it('keeps a script that a page shares with its islands ahead of the scripts of the islands', async () => {
		const script = (srcUrl: string) =>
			({ kind: 'script', inline: false, srcUrl, position: 'head' }) as ProcessedAsset;
		const pagePackage = createPagePackage([script('/setup.js'), script('/islands.js')], {
			pageBrowserGraph: { entryAssets: [script('/setup.js'), script('/page.js')], chunkAssets: [] },
		});

		const html = await injectPageAssets('<html><head></head><body></body></html>', { pagePackage });

		expect([...html.matchAll(/src="([^"]+)"/g)].map(([, src]) => src)).toEqual([
			'/setup.js',
			'/islands.js',
			'/page.js',
		]);
	});

	it('writes the browser graph of a page in its own order, with a stylesheet it shares with the shell', async () => {
		const stylesheet = (srcUrl: string) => ({ kind: 'stylesheet', inline: false, srcUrl }) as ProcessedAsset;
		const pageScript = { kind: 'script', inline: false, srcUrl: '/page.js', position: 'head' } as ProcessedAsset;
		const pagePackage = createPagePackage([stylesheet('/page.css'), stylesheet('/global.css')], {
			pageBrowserGraph: {
				entryAssets: [stylesheet('/page.css'), stylesheet('/layout.css'), pageScript],
				chunkAssets: [],
			},
		});

		const html = await injectPageAssets('<html><head></head><body></body></html>', { pagePackage });

		expect([...html.matchAll(/(?:href|src)="([^"]+)"/g)].map(([, url]) => url)).toEqual([
			'/global.css',
			'/page.css',
			'/layout.css',
			'/page.js',
		]);
	});

	it('writes an authored classic script into the head, ahead of the body it must run before', () => {
		const themeScript = {
			kind: 'script',
			inline: true,
			content: "document.documentElement.dataset.theme = 'dark';",
			position: 'head',
		} as ProcessedAsset;
		const stylesheet = {
			kind: 'stylesheet',
			inline: false,
			srcUrl: '/site.css',
			position: 'head',
		} as ProcessedAsset;
		const pagePackage = createPagePackage([themeScript, stylesheet]);

		const html = new HtmlTransformerService().transform(
			'<html><head><meta charset="utf-8"></head><body><main>Page</main></body></html>',
			{ pagePackage },
		);

		const script = "<script>document.documentElement.dataset.theme = 'dark';</script>";
		expect(html).toContain(script);
		expect(html.indexOf(script)).toBeLessThan(html.indexOf('<body>'));
		expect(html).not.toContain('type="module"');
	});

	it('preloads a module excluded from the document, and the static chunks recorded for it, ahead of the scripts', () => {
		const pageModule = {
			kind: 'script',
			inline: false,
			srcUrl: '/assets/page-a1.js',
			position: 'head',
			excludeFromHtml: true,
			preload: true,
			preloadImports: ['/assets/chunk-b2.js'],
		} as ProcessedAsset;
		const bootstrap = {
			kind: 'script',
			inline: false,
			srcUrl: '/assets/boot.js',
			position: 'head',
		} as ProcessedAsset;
		const unlisted = {
			kind: 'script',
			inline: false,
			srcUrl: '/assets/other.js',
			position: 'head',
			excludeFromHtml: true,
		} as ProcessedAsset;

		const html = new HtmlTransformerService().transform('<html><head></head><body></body></html>', {
			pagePackage: createPagePackage([bootstrap, pageModule, unlisted]),
		});

		expect(html).toBe(
			'<html><head><link rel="modulepreload" href="/assets/page-a1.js"><link rel="modulepreload" href="/assets/chunk-b2.js"><script src="/assets/boot.js"></script></head><body></body></html>',
		);
	});
});

describe('HtmlTransformerService with a CSP nonce', () => {
	it('sets it, escaped, on every tag it writes', () => {
		const assets: ProcessedAsset[] = [
			{ kind: 'script', inline: true, content: 'head()', position: 'head', attributes: { id: 'boot' } },
			{ kind: 'script', inline: true, content: 'body()' },
			{ kind: 'script', inline: false, srcUrl: '/external.js' },
			{ kind: 'stylesheet', inline: true, content: 'a{}' },
			{ kind: 'stylesheet', inline: false, srcUrl: '/page.css' },
			{ kind: 'script', inline: false, srcUrl: '/module.js', excludeFromHtml: true, preload: true },
		];

		const html = new HtmlTransformerService().transform('<html><head></head><body></body></html>', {
			pagePackage: createPagePackage(assets),
			nonce: 'a"<b',
		});

		expect(html).toBe(
			'<html><head><link rel="modulepreload" href="/module.js" nonce="a&quot;&lt;b"><script id="boot" nonce="a&quot;&lt;b">head()</script><style nonce="a&quot;&lt;b">a{}</style><link rel="stylesheet" href="/page.css" nonce="a&quot;&lt;b"></head><body><script nonce="a&quot;&lt;b">body()</script><script src="/external.js" nonce="a&quot;&lt;b"></script></body></html>',
		);
	});
});

describe('HtmlTransformerService packaging a partial', () => {
	it('names an asset whose URL holds a dollar sign in the manifest', () => {
		const transformer = new HtmlTransformerService();
		const partial = transformer.buildPartialData(
			'<p>content</p>',
			[{ kind: 'stylesheet', inline: false, srcUrl: '/assets/$$id.css' }],
			undefined,
		);

		expect(transformer.formatPartialHtml(partial)).toBe(
			'<template data-eco-assets="{&quot;styles&quot;:[&quot;/assets/$$id.css&quot;],&quot;scripts&quot;:[]}"><link rel="stylesheet" href="/assets/$$id.css"></template><p>content</p>',
		);
	});
});
