import { describe, expect, it } from 'vitest';
import {
	createEcoPageDataManifest,
	isEcoPageDataManifest,
	parseEcoPageData,
	serializePageDataScript,
} from './serialize-page-data-script.ts';

const envelope = { schemaVersion: 2, moduleUrl: '/p.js', props: { a: 1 } };

describe('serialize-page-data-script', () => {
	it('emits the envelope as JSON that no value can close', () => {
		const manifest = createEcoPageDataManifest({ moduleUrl: '/p.js', props: { title: '</script><b>' } });

		expect(serializePageDataScript(manifest)).toBe(
			'<script id="__ECO_PAGE_DATA__" type="application/json">{"schemaVersion":2,"moduleUrl":"/p.js","props":{"title":"\\u003c/script>\\u003cb>"}}</script>',
		);
	});

	it('parses an envelope into its module, props, tiers and router options', () => {
		const payload = { ...envelope, tiers: [{ user: 'Ada' }], router: { debug: true } };

		expect(parseEcoPageData(payload)).toEqual(payload);
	});

	it('reads no page data from malformed, flat or older payloads', () => {
		for (const payload of [
			{ schemaVersion: 2, moduleUrl: '/x.js', props: null },
			{ schemaVersion: 1, moduleUrl: '/x.js', props: {} },
			{ slug: 'flat' },
			null,
		]) {
			expect(isEcoPageDataManifest(payload)).toBe(false);
			expect(parseEcoPageData(payload)).toBeNull();
		}
	});

	it('carries tiers and router options on the envelope only when given', () => {
		expect(createEcoPageDataManifest({ moduleUrl: '/p.js', props: {} })).toEqual({
			schemaVersion: 2,
			moduleUrl: '/p.js',
			props: {},
		});
		expect(
			createEcoPageDataManifest({ moduleUrl: '/p.js', props: {}, tiers: [{ user: 'Ada' }], router: {} }),
		).toMatchObject({ tiers: [{ user: 'Ada' }], router: {} });
	});

	it.each([
		['a string', 'x'],
		['an object', {}],
		['an entry that is an array', [[]]],
		['a null entry', [null]],
		['a scalar entry', [1]],
	])('ignores tiers that are %s without rejecting the envelope', (_name, tiers) => {
		const payload = { ...envelope, tiers };
		expect(isEcoPageDataManifest(payload)).toBe(true);
		expect(parseEcoPageData(payload)).toEqual({ ...envelope, props: { a: 1 } });
	});
});
