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
});
