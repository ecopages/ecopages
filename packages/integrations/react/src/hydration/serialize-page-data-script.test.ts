import { describe, expect, it } from 'vitest';
import {
	ECO_PAGE_DATA_ROUTER_KEY,
	ECO_PAGE_DATA_TIERS_KEY,
	createEcoPageDataManifest,
	escapePageDataJson,
	isEcoPageDataManifest,
	resolveEcoPageDataModuleUrl,
	resolveEcoPageDataProps,
	resolveEcoPageDataRouter,
	resolveEcoPageDataTiers,
	resolvePageDataDocumentPayload,
	serializePageDataManifestScript,
	serializePageDataScript,
} from './serialize-page-data-script.ts';

const envelope = { schemaVersion: 2, moduleUrl: '/p.js', props: { a: 1 } };

describe('serialize-page-data-script', () => {
	it('escapes less-than in serialized page data', () => {
		expect(escapePageDataJson({ title: '<script>alert(1)</script>' })).toBe(
			'{"title":"\\u003cscript>alert(1)\\u003c/script>"}',
		);
	});

	it('emits the canonical page data script tag', () => {
		expect(serializePageDataScript({ count: 1 })).toBe(
			'<script id="__ECO_PAGE_DATA__" type="application/json">{"count":1}</script>',
		);
	});

	it('emits a schemaVersion 2 envelope with the module identity and props', () => {
		expect(serializePageDataManifestScript({ moduleUrl: '/assets/pages/docs.js', props: { slug: 'intro' } })).toBe(
			'<script id="__ECO_PAGE_DATA__" type="application/json">{"schemaVersion":2,"moduleUrl":"/assets/pages/docs.js","props":{"slug":"intro"}}</script>',
		);
	});

	it('lifts the reserved tiers and router keys into the envelope', () => {
		const html = serializePageDataManifestScript({
			moduleUrl: '/assets/page.js',
			props: {
				id: '1',
				[ECO_PAGE_DATA_TIERS_KEY]: [{ user: 'Ada' }],
				[ECO_PAGE_DATA_ROUTER_KEY]: { debug: true },
			},
		});
		const payload = JSON.parse(/>(.*)<\/script>/s.exec(html)![1]!) as Record<string, unknown>;

		expect(payload.tiers).toEqual([{ user: 'Ada' }]);
		expect(payload.router).toEqual({ debug: true });
		expect(payload.props).toEqual({ id: '1' });
	});

	it('reads no page data from malformed, flat or older payloads', () => {
		for (const payload of [
			{ schemaVersion: 2, moduleUrl: '/x.js', props: null },
			{ schemaVersion: 1, moduleUrl: '/x.js', props: {} },
			{ slug: 'flat' },
			null,
		]) {
			expect(isEcoPageDataManifest(payload)).toBe(false);
			expect(resolveEcoPageDataProps(payload)).toEqual({});
			expect(resolveEcoPageDataModuleUrl(payload)).toBeNull();
			expect(resolveEcoPageDataTiers(payload)).toBeUndefined();
			expect(resolveEcoPageDataRouter(payload)).toBeUndefined();
		}
	});

	it('returns an envelope as it is, and flat props flat when no module is named', () => {
		expect(resolvePageDataDocumentPayload(envelope, { moduleUrl: '/other.js' })).toBe(envelope);
		expect(resolvePageDataDocumentPayload({ a: 1 })).toEqual({ a: 1 });
	});

	describe('layout tier props', () => {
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
			expect(resolveEcoPageDataTiers(payload)).toBeUndefined();
			expect(resolveEcoPageDataProps(payload)).toEqual({ a: 1 });
		});

		it('drops an invalid reserved tiers key when wrapping', () => {
			expect(
				resolvePageDataDocumentPayload({ a: 1, [ECO_PAGE_DATA_TIERS_KEY]: 'x' }, { moduleUrl: '/p.js' }),
			).toEqual(envelope);
		});

		it('keeps the reserved keys flat when no module is named', () => {
			expect(resolvePageDataDocumentPayload({ a: 1, [ECO_PAGE_DATA_TIERS_KEY]: [{ u: 1 }] })).toEqual({
				a: 1,
				[ECO_PAGE_DATA_TIERS_KEY]: [{ u: 1 }],
			});
		});
	});
});
