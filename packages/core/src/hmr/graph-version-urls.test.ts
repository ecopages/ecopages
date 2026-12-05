import { describe, expect, it } from 'vitest';
import { stampGraphVersionUrls } from './graph-version-urls.ts';

const isVendorEntry = (pathname: string) => pathname === '/assets/vendors/react.1a2b3c4d.js';

describe('stampGraphVersionUrls', () => {
	it('names the version on every dev module and vendor entry URL of a document', () => {
		const html =
			'<script src="/assets/__eco_dev__/pages/index.js?v=abc" type="module"></script>' +
			'<script src="/assets/vendors/react.1a2b3c4d.js"></script>' +
			`<script type="application/json">{"module":"/assets/__eco_dev__/components/card.js"}</script>`;

		expect(stampGraphVersionUrls(html, 'p.2', isVendorEntry)).toBe(
			'<script src="/assets/__eco_dev__/pages/index.js?v=abc&g=p.2" type="module"></script>' +
				'<script src="/assets/vendors/react.1a2b3c4d.js?g=p.2"></script>' +
				`<script type="application/json">{"module":"/assets/__eco_dev__/components/card.js?g=p.2"}</script>`,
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
			'{"moduleUrl":"/assets/__eco_dev__/pages/index.js?v=2"}' +
			'<script src="/assets/__eco_dev__/other.js?v=2"></script>';

		expect(stampGraphVersionUrls(html, 'p.2', isVendorEntry, current)).toBe(
			'<script src="/assets/__eco_dev__/pages/index.js?v=9&amp;eco-variant=x&amp;g=p.2"></script>' +
				'{"moduleUrl":"/assets/__eco_dev__/pages/index.js?v=9&eco-variant=x&g=p.2"}' +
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

	it('rewrites a module URL of an attribute or of the page data, and stamps one that sits in prose', () => {
		const current = () => '/assets/__eco_dev__/pages/index.js?v=9';
		const html =
			'<p>Import "/assets/__eco_dev__/pages/index.js?v=2" in a script.</p>' +
			'<script src="/assets/__eco_dev__/pages/index.js?v=2"></script>' +
			'{"moduleUrl":"/assets/__eco_dev__/pages/index.js?v=2"}';

		expect(stampGraphVersionUrls(html, 'p.2', isVendorEntry, current)).toBe(
			'<p>Import "/assets/__eco_dev__/pages/index.js?v=2&g=p.2" in a script.</p>' +
				'<script src="/assets/__eco_dev__/pages/index.js?v=9&g=p.2"></script>' +
				'{"moduleUrl":"/assets/__eco_dev__/pages/index.js?v=9&g=p.2"}',
		);
	});
});
