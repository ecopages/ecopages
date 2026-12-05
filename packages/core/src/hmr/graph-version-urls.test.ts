import { describe, expect, it } from 'vitest';
import { stampGraphVersionUrls as stampDocument } from './graph-version-urls.ts';

const isVendorEntry = (pathname: string) => pathname === '/assets/vendors/react.1a2b3c4d.js';
const isRetiredEntry = (pathname: string) =>
	pathname === '/assets/vendors/moved.00000000.js' || pathname === '/assets/vendors/gone.js';

const stampWith = (
	html: string,
	version: string,
	isVendorOutput: (pathname: string) => boolean,
	moduleUrl?: (url: string) => string | undefined,
) => stampDocument(html, version, { isVendorOutput, isRetiredVendorOutput: isRetiredEntry, moduleUrl });

const stampGraphVersionUrls = (...args: Parameters<typeof stampWith>) => stampWith(...args).html;

describe('stampGraphVersionUrls', () => {
	it('names the version on the dev module and vendor entry URLs a script or link loads, and on no other URL', () => {
		const html =
			'<script src="/assets/__eco_dev__/pages/index.js?v=abc" type="module"></script>' +
			'<script src="/assets/vendors/react.1a2b3c4d.js"></script>' +
			'<link rel="modulepreload" href="/assets/__eco_dev__/lazy.js">' +
			'<a href="/assets/__eco_dev__/docs.js" data-src="/assets/__eco_dev__/x.js" title="/assets/__eco_dev__/y.js">a</a>' +
			`<script type="application/json">{"module":"/assets/__eco_dev__/components/card.js"}</script>`;

		expect(stampGraphVersionUrls(html, 'p.2', isVendorEntry)).toBe(
			'<script src="/assets/__eco_dev__/pages/index.js?v=abc&g=p.2" type="module"></script>' +
				'<script src="/assets/vendors/react.1a2b3c4d.js?g=p.2"></script>' +
				'<link rel="modulepreload" href="/assets/__eco_dev__/lazy.js?g=p.2">' +
				'<a href="/assets/__eco_dev__/docs.js" data-src="/assets/__eco_dev__/x.js" title="/assets/__eco_dev__/y.js">a</a>' +
				`<script type="application/json">{"module":"/assets/__eco_dev__/components/card.js"}</script>`,
		);
	});

	it('replaces a version an earlier render wrote, so the whole document names one', () => {
		const html =
			'<script src="/assets/__eco_dev__/a.js?g=p.0&v=abc"></script><script src="/assets/vendors/react.1a2b3c4d.js?g=p.1"></script>';

		expect(stampGraphVersionUrls(html, 'p.2', isVendorEntry)).toBe(
			'<script src="/assets/__eco_dev__/a.js?v=abc&g=p.2"></script><script src="/assets/vendors/react.1a2b3c4d.js?g=p.2"></script>',
		);
	});

	it('keeps the escaped separators of an attribute', () => {
		expect(
			stampGraphVersionUrls(
				'<script src="/assets/__eco_dev__/a.js?v=abc&amp;g=p.0"></script>',
				'p.2',
				isVendorEntry,
			),
		).toBe('<script src="/assets/__eco_dev__/a.js?v=abc&amp;g=p.2"></script>');
	});

	it('replaces the version of a URL that mixes both separators, and names a URL of any extension', () => {
		expect(
			stampGraphVersionUrls(
				'<link href="/assets/__eco_dev__/a.css?v=abc&g=p.0&amp;x=1"><link href="/assets/__eco_dev__/b.mjs?g=p.0">',
				'p.2',
				isVendorEntry,
			),
		).toBe(
			'<link href="/assets/__eco_dev__/a.css?v=abc&amp;x=1&amp;g=p.2"><link href="/assets/__eco_dev__/b.mjs?g=p.2">',
		);
	});

	it('leaves a vendor chunk, which is named by its content, and other URLs as they are', () => {
		const html =
			'<link href="/assets/vendors/react-CMznjYsa.js"><link href="/assets/pages/index.css"><a href="https://x.dev/assets/__eco_dev__/a.js">';

		expect(stampGraphVersionUrls(html, 'p.2', isVendorEntry)).toBe(html);
	});

	it('replaces the version of a dev module with the one its importers name now, keeping the escaping of an attribute', () => {
		const current = (url: string) =>
			url.startsWith('/assets/__eco_dev__/pages/index.js')
				? '/assets/__eco_dev__/pages/index.js?v=9&eco-variant=x'
				: undefined;
		const html =
			'<script src="/assets/__eco_dev__/pages/index.js?v=2&amp;g=p.0"></script>' +
			'<script id="__ECO_PAGE_DATA__" type="application/json">{"moduleUrl":"/assets/__eco_dev__/pages/index.js?v=2"}</script>' +
			'<script src="/assets/__eco_dev__/other.js?v=2"></script>';

		expect(stampGraphVersionUrls(html, 'p.2', isVendorEntry, current)).toBe(
			'<script src="/assets/__eco_dev__/pages/index.js?v=9&amp;eco-variant=x&amp;g=p.2"></script>' +
				'<script id="__ECO_PAGE_DATA__" type="application/json">{"moduleUrl":"/assets/__eco_dev__/pages/index.js?v=9&eco-variant=x&g=p.2"}</script>' +
				'<script src="/assets/__eco_dev__/other.js?v=2&g=p.2"></script>',
		);
	});

	it('asks for the URL of a module with the unescaped query of the attribute', () => {
		const asked: string[] = [];

		stampGraphVersionUrls(
			'<script src="/assets/__eco_dev__/a.js?v=1&amp;eco-variant=x"></script>',
			'p.2',
			isVendorEntry,
			(url) => void asked.push(url),
		);

		expect(asked).toEqual(['/assets/__eco_dev__/a.js?v=1&eco-variant=x']);
	});

	it('replaces a module URL of an attribute and the top-level moduleUrl of the Page data, and nothing a paragraph quotes', () => {
		const current = () => '/assets/__eco_dev__/pages/index.js?v=9';
		const html =
			'<p>Import "/assets/__eco_dev__/pages/index.js?v=2" in a script.</p>' +
			'<!-- <script src="/assets/__eco_dev__/pages/index.js?v=2"></script> -->' +
			'<script src="/assets/__eco_dev__/pages/index.js?v=2"></script>' +
			'<script id="__ECO_PAGE_DATA__" type="application/json">{"schemaVersion":2,"moduleUrl":"/assets/__eco_dev__/pages/index.js?v=2","props":{"moduleUrl":"/assets/__eco_dev__/pages/index.js?v=2"}}</script>';

		expect(stampGraphVersionUrls(html, 'p.2', isVendorEntry, current)).toBe(
			'<p>Import "/assets/__eco_dev__/pages/index.js?v=2" in a script.</p>' +
				'<!-- <script src="/assets/__eco_dev__/pages/index.js?v=2"></script> -->' +
				'<script src="/assets/__eco_dev__/pages/index.js?v=9&g=p.2"></script>' +
				'<script id="__ECO_PAGE_DATA__" type="application/json">{"schemaVersion":2,"moduleUrl":"/assets/__eco_dev__/pages/index.js?v=9&g=p.2","props":{"moduleUrl":"/assets/__eco_dev__/pages/index.js?v=2"}}</script>',
		);
	});

	it('stamps the import sites of an inline script, and no other string of it, nor the text of a style, a title or a comment', () => {
		const html =
			'<script type="module">import "/assets/__eco_dev__/first.js?v=1"; const note = "/assets/__eco_dev__/note.js"; await import("/assets/__eco_dev__/lazy.js?v=1");</script>' +
			'<style>.a { background: url("/assets/__eco_dev__/a.png"); } /* "/assets/__eco_dev__/b.js" */</style>' +
			'<title>"/assets/__eco_dev__/c.js"</title>';

		expect(stampGraphVersionUrls(html, 'p.2', isVendorEntry)).toBe(
			'<script type="module">import "/assets/__eco_dev__/first.js?v=1&g=p.2"; const note = "/assets/__eco_dev__/note.js"; await import("/assets/__eco_dev__/lazy.js?v=1&g=p.2");</script>' +
				'<style>.a { background: url("/assets/__eco_dev__/a.png"); } /* "/assets/__eco_dev__/b.js" */</style>' +
				'<title>"/assets/__eco_dev__/c.js"</title>',
		);
	});

	it('stamps the entries of an import map and not its keys, and leaves a script that does not parse alone', () => {
		const current = () => '/assets/__eco_dev__/page.js?v=9';
		const html =
			'<script type="importmap">{"imports":{"/assets/__eco_dev__/page.js":"/assets/__eco_dev__/page.js?v=2","react":"/assets/vendors/react.1a2b3c4d.js"}}</script>' +
			'<script type="module">import "/assets/__eco_dev__/x.js" +;</script>';

		expect(stampGraphVersionUrls(html, 'p.2', isVendorEntry, current)).toBe(
			'<script type="importmap">{"imports":{"/assets/__eco_dev__/page.js":"/assets/__eco_dev__/page.js?v=9&g=p.2","react":"/assets/vendors/react.1a2b3c4d.js?g=p.2"}}</script>' +
				'<script type="module">import "/assets/__eco_dev__/x.js" +;</script>',
		);
	});

	it('does not read a script of data, such as JSON or a template, for module URLs', () => {
		const html =
			'<script type="application/json">{"a":"/assets/__eco_dev__/a.js"}</script><script type="text/template">import "/assets/__eco_dev__/b.js";</script>';

		expect(stampGraphVersionUrls(html, 'p.2', isVendorEntry)).toBe(html);
	});

	it('does not take a key of the Page data that sits in a string or a nested object for the envelope key', () => {
		const current = () => '/assets/__eco_dev__/pages/index.js?v=9';
		const html =
			'<script id="__ECO_PAGE_DATA__" type="application/json">{"props":{"note":""moduleUrl":"/assets/__eco_dev__/x.js"","nested":{"moduleUrl":"/assets/__eco_dev__/y.js"}},"moduleUrl":"/assets/__eco_dev__/pages/index.js?v=2"}</script>';

		const stamped = stampGraphVersionUrls(html, 'p.2', isVendorEntry, current);

		expect(stamped).toContain('"nested":{"moduleUrl":"/assets/__eco_dev__/y.js"}');
		expect(stamped).toContain('"moduleUrl":"/assets/__eco_dev__/pages/index.js?v=9&g=p.2"}');
	});

	it('reports a vendor file that a script or link loads and no build holds, and not a path in other markup', () => {
		const html =
			'<script src="/assets/vendors/react.1a2b3c4d.js"></script>' +
			'<script type="module" src="/assets/vendors/moved.00000000.js?g=p.1"></script>' +
			'<link rel="modulepreload" href="/assets/vendors/gone.js">' +
			'<a href="/assets/vendors/page.html">a</a>';

		expect(stampWith(html, 'p.2', isVendorEntry).retiredVendorUrls).toEqual([
			'/assets/vendors/moved.00000000.js',
			'/assets/vendors/gone.js',
		]);
	});

	it('does not report a vendor file the server never served, such as a script bundled in the dist output', () => {
		const html = '<script type="module" src="/assets/vendors/install-hydrator-D4OP_J2O.js"></script>';

		const stamped = stampWith(html, 'p.2', isVendorEntry);

		expect(stamped.retiredVendorUrls).toEqual([]);
		expect(stamped.html).toBe(html);
	});
});
