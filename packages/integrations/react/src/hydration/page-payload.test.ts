import type { ProcessedAsset } from '@ecopages/core/integration';
import { describe, expect, it } from 'vitest';
import { PagePayloadService } from './page-payload.ts';

const script = (overrides: Partial<ProcessedAsset>): ProcessedAsset => ({ kind: 'script', ...overrides });

describe('PagePayloadService', () => {
	const readPayload = (html: string) => JSON.parse(/>(.*)<\/script>/s.exec(html)![1]!) as Record<string, unknown>;

	it('puts the props, Params and Query in the envelope props, and tiers and router options beside them', () => {
		const html = new PagePayloadService().buildPageDataScript({
			moduleUrl: '/assets/page.js',
			pageProps: { slug: 'intro' },
			params: { id: '1' },
			query: {},
			layoutTiers: [{ user: 'Ada' }],
			routerOptions: { debug: true },
		});

		expect(readPayload(html)).toEqual({
			schemaVersion: 2,
			moduleUrl: '/assets/page.js',
			props: { slug: 'intro', params: { id: '1' }, query: {} },
			tiers: [{ user: 'Ada' }],
			router: { debug: true },
		});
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
