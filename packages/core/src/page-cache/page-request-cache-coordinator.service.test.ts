import { describe, expect, it, vi } from 'vitest';
import { createRequestPipelineMetricsState } from '../diagnostics/request-pipeline-metrics.ts';
import { MemoryCacheStore } from './memory-cache-store.js';
import { PageCacheService } from './page-cache-service.js';
import { PageRequestCacheCoordinator } from './page-request-cache-coordinator.service.ts';
import { REVALIDATE_HEADER } from './revalidate-header.ts';

describe('PageRequestCacheCoordinator', () => {
	it('should key entries by pathname and query only', () => {
		vi.stubEnv('NODE_ENV', 'development');
		const service = new PageRequestCacheCoordinator(null, 'static', createRequestPipelineMetricsState());
		expect(service.buildCacheKey({ pathname: '/blog' })).toBe('/blog');
		expect(service.buildCacheKey({ pathname: '/blog', query: { page: '2' } })).toBe('/blog?page=2');
		expect(service.buildCacheKey({ pathname: '/search', query: { tag: ['first', 'second'] } })).toBe(
			'/search?tag=first&tag=second',
		);
	});

	it('keys a Page by its pathname without the trailing slash, with or without its trailing slash', () => {
		const service = new PageRequestCacheCoordinator(null, 'static', createRequestPipelineMetricsState());
		expect(service.buildCacheKey({ pathname: '/blog/' })).toBe('/blog');
		expect(service.buildCacheKey({ pathname: '/blog/', query: { page: '2' } })).toBe('/blog?page=2');
		expect(service.buildCacheKey({ pathname: '/' })).toBe('/');
	});

	it('should bypass the cache service for dynamic pages', async () => {
		const cacheService = {
			getOrCreate: vi.fn(),
		} as unknown as PageCacheService;
		const renderFn = vi.fn(async () => ({
			html: '<html><body>dynamic</body></html>',
			strategy: 'dynamic' as const,
		}));
		const service = new PageRequestCacheCoordinator(cacheService, 'static', createRequestPipelineMetricsState());

		const response = await service.render({
			cacheKey: '/dynamic',
			bypassCache: true,
			renderFn,
		});

		expect(await response.text()).toBe('<html><body>dynamic</body></html>');
		expect(response.headers.get('X-Cache')).toBe('DISABLED');
		expect(cacheService.getOrCreate).not.toHaveBeenCalled();
		expect(renderFn).toHaveBeenCalledTimes(1);
	});

	it('gives each visitor who waits for one cached render a copy of the Response it threw', async () => {
		const service = new PageRequestCacheCoordinator(
			new PageCacheService({ store: new MemoryCacheStore() }),
			'static',
			createRequestPipelineMetricsState(),
		);
		const renderFn = vi.fn(async () => {
			throw new Response('Moved', { status: 307 });
		});
		const visit = () =>
			service.render({ cacheKey: '/moved', bypassCache: false, renderFn }).catch((error) => error);

		for (const response of (await Promise.all([visit(), visit()])) as Response[]) {
			expect(response.status).toBe(307);
			expect(await response.text()).toBe('Moved');
		}
		expect(renderFn).toHaveBeenCalledTimes(1);
	});

	it('should delegate cached rendering to the cache service', async () => {
		const cacheService = {
			getOrCreate: vi.fn(async () => ({
				html: '<html><body>cached</body></html>',
				strategy: { revalidate: 60 },
				status: 'hit',
			})),
		} as unknown as PageCacheService;
		const service = new PageRequestCacheCoordinator(cacheService, 'static', createRequestPipelineMetricsState());

		const response = await service.render({
			cacheKey: '/cached',
			bypassCache: false,
			renderFn: async () => ({
				html: '<html><body>fresh</body></html>',
				strategy: { revalidate: 60 },
			}),
		});

		expect(await response.text()).toBe('<html><body>cached</body></html>');
		expect(response.headers.get('X-Cache')).toBe('HIT');
		expect(response.headers.get('Cache-Control')).toBe('public, max-age=0, s-maxage=60, must-revalidate');
		expect(response.headers.get(REVALIDATE_HEADER)).toBe('60');
		expect(cacheService.getOrCreate).toHaveBeenCalledWith('/cached', expect.any(Function));
	});

	it('should normalize supported body types to strings', async () => {
		const service = new PageRequestCacheCoordinator(null, 'static', createRequestPipelineMetricsState());

		expect(await service.bodyToString('plain')).toBe('plain');
		expect(await service.bodyToString(Buffer.from('buffered'))).toBe('buffered');
		expect(await service.bodyToString(new Uint8Array([104, 101, 108, 108, 111]))).toBe('hello');
		expect(
			await service.bodyToString(
				new ReadableStream({
					start: (controller) => {
						controller.enqueue(new TextEncoder().encode('streamed'));
						controller.close();
					},
				}),
			),
		).toBe('streamed');
	});

	it('sends must-revalidate and an ETag for static HTML and answers 304 when If-None-Match matches', async () => {
		const cacheService = new PageCacheService({ store: new MemoryCacheStore() });
		const html = '<html><body>static</body></html>';
		const service = new PageRequestCacheCoordinator(cacheService, 'static', createRequestPipelineMetricsState());
		const renderFn = async () => ({ html, strategy: 'static' as const });

		const first = await service.render({
			cacheKey: '/static',
			bypassCache: false,
			renderFn,
		});

		expect(first.status).toBe(200);
		expect(first.headers.get('Cache-Control')).toBe('public, max-age=0, must-revalidate');
		expect(first.headers.get('Cache-Control')).not.toContain('immutable');
		expect(first.headers.has(REVALIDATE_HEADER)).toBe(false);
		const etag = first.headers.get('ETag');
		expect(etag).toMatch(/^"[a-f0-9]{16}"$/);
		expect(await first.text()).toBe(html);

		const notModified = await service.render({
			cacheKey: '/static',
			bypassCache: false,
			renderFn,
			ifNoneMatch: etag,
		});

		expect(notModified.status).toBe(304);
		expect(notModified.headers.get('ETag')).toBe(etag);
		expect(await notModified.text()).toBe('');
	});

	it('answers 304 to the ETag of a timed page until the page is invalidated', async () => {
		const cacheService = new PageCacheService({ store: new MemoryCacheStore() });
		const service = new PageRequestCacheCoordinator(cacheService, 'static', createRequestPipelineMetricsState());
		let html = '<html><body>nine posts</body></html>';
		const visit = (ifNoneMatch?: string | null) =>
			service.render({
				cacheKey: '/',
				bypassCache: false,
				renderFn: async () => ({ html, strategy: { revalidate: 60, tags: ['posts'] } }),
				ifNoneMatch,
			});
		const etag = (await visit()).headers.get('ETag');
		html = '<html><body>ten posts</body></html>';

		const notModified = await visit(etag);
		expect(notModified.status).toBe(304);
		expect(notModified.headers.get(REVALIDATE_HEADER)).toBe('60');
		await cacheService.invalidateByTags(['posts']);
		const updated = await visit(etag);

		expect(updated.status).toBe(200);
		expect(await updated.text()).toBe(html);
	});

	it('sends no revalidate time for a timed page whose cache is disabled', async () => {
		const service = new PageRequestCacheCoordinator(null, 'static', createRequestPipelineMetricsState());

		const response = await service.render({
			cacheKey: '/',
			bypassCache: false,
			renderFn: async () => ({ html: '<html></html>', strategy: { revalidate: 60 } }),
		});

		expect(response.headers.has(REVALIDATE_HEADER)).toBe(false);
	});

	it('passes a streamed body through without reading it', async () => {
		const coordinator = new PageRequestCacheCoordinator(null, 'static', createRequestPipelineMetricsState());
		let cancelled = false;
		const body = new ReadableStream<Uint8Array>({
			start: (controller) => controller.enqueue(new TextEncoder().encode('shell')),
			cancel: () => {
				cancelled = true;
			},
		});

		const response = await coordinator.render({
			cacheKey: '/report',
			bypassCache: true,
			renderFn: async () => ({ html: body, strategy: 'dynamic' }),
		});
		const reader = response.body!.getReader();

		expect(new TextDecoder().decode((await reader.read()).value)).toBe('shell');
		await reader.cancel();
		expect(cancelled).toBe(true);
		expect(response.headers.get('ETag')).toBeNull();
	});
});
