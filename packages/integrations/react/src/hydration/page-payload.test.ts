import type { ProcessedAsset } from '@ecopages/core/integration';
import { describe, expect, it } from 'vitest';
import { ECO_PAGE_DATA_ROUTER_KEY, ECO_PAGE_DATA_TIERS_KEY } from './page-data-manifest.ts';
import { PagePayloadService } from './page-payload.ts';

const script = (overrides: Partial<ProcessedAsset>): ProcessedAsset => ({ kind: 'script', ...overrides });

describe('PagePayloadService', () => {
	it('emits a schemaVersion 2 envelope with flat page props when moduleUrl is provided', () => {
		const service = new PagePayloadService();
		const html = service.buildPageDataScript({ slug: 'intro', params: {} }, '/assets/page.js');

		expect(html).toBe(
			'<script id="__ECO_PAGE_DATA__" type="application/json">{"schemaVersion":2,"moduleUrl":"/assets/page.js","props":{"slug":"intro","params":{}}}</script>',
		);
	});

	it('emits flat props when no module is named, which no bootstrap reads', () => {
		const service = new PagePayloadService();
		expect(service.buildPageDataScript({ slug: 'flat' })).toBe(
			'<script id="__ECO_PAGE_DATA__" type="application/json">{"slug":"flat"}</script>',
		);
	});

	it('puts the layout tiers and router options in the envelope, not in the page props', () => {
		const service = new PagePayloadService();
		const pageProps = service.buildSerializedPageProps({
			pageProps: { slug: 'intro' },
			params: {},
			query: {},
			layoutTiers: [{ user: 'Ada' }],
			routerOptions: { debug: true },
		});

		const html = service.buildPageDataScript(pageProps, '/assets/page.js');
		const payload = JSON.parse(/>(.*)<\/script>/s.exec(html)![1]!) as Record<string, unknown>;

		expect(payload.tiers).toEqual([{ user: 'Ada' }]);
		expect(payload.router).toEqual({ debug: true });
		expect(payload.props).toEqual({ slug: 'intro', params: {}, query: {} });
		expect(html).not.toContain(ECO_PAGE_DATA_TIERS_KEY);
		expect(html).not.toContain(ECO_PAGE_DATA_ROUTER_KEY);
	});

	it('omits the router key when the adapter has no options', () => {
		const pageProps = new PagePayloadService().buildSerializedPageProps({ params: {}, query: {} });

		expect(pageProps).not.toHaveProperty(ECO_PAGE_DATA_ROUTER_KEY);
	});

	describe('resolvePageModuleUrl', () => {
		const service = new PagePayloadService();

		it('reads the URL of the Page module asset, whatever the bootstrap is', () => {
			const pagePackage = {
				assets: [
					script({ srcUrl: '/assets/boot.js', packageRole: 'keep-separate' }),
					script({ srcUrl: '/assets/island.js', packageRole: 'keep-separate', excludeFromHtml: true }),
					script({ srcUrl: '/assets/page-1.js', packageRole: 'page-module', excludeFromHtml: true }),
				],
			} as never;

			expect(service.resolvePageModuleUrl(pagePackage)).toBe('/assets/page-1.js');
		});

		it('finds none without a Page module asset', () => {
			expect(service.resolvePageModuleUrl(undefined)).toBeUndefined();
			expect(
				service.resolvePageModuleUrl({ assets: [script({ srcUrl: '/assets/boot.js' })] } as never),
			).toBeUndefined();
		});
	});
});
