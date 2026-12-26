import { getPageCacheHeaders, type PageCacheService } from './page-cache-service.ts';
import type { CacheStrategy, RenderResult } from './cache.types.ts';
import {
	getRequestPipelineMetricsHeaderName,
	isRequestPipelineMetricsEnabled,
	serializeRequestPipelineMetricsHeader,
} from '../diagnostics/request-pipeline-metrics.ts';
import { contentHash } from '../utils/content-hash.ts';
import type { RequestPipelineMetricsState } from '../diagnostics/request-pipeline-metrics.ts';
import type { PageQuery } from '../types/contracts.ts';
import { normalizePathname } from '../utils/path-pattern.ts';

/** A render whose body is still being produced; only a request that bypasses the cache can get one. */
export type StreamedRenderResult = Omit<RenderResult, 'html'> & { html: ReadableStream };

type CacheStatus = 'hit' | 'miss' | 'stale' | 'expired' | 'disabled';

/** The search string of a request's parsed query, `?a=1&b=2`, or `''` when it has none. */
export function formatPageQuery(query: PageQuery | undefined): string {
	if (!query || Object.keys(query).length === 0) return '';
	const searchParams = new URLSearchParams();
	for (const [name, value] of Object.entries(query)) {
		for (const entry of Array.isArray(value) ? value : [value]) {
			searchParams.append(name, entry);
		}
	}
	return `?${searchParams.toString()}`;
}

/**
 * Coordinates request-time page caching concerns around one render invocation.
 *
 * This service keeps `FileSystemResponseMatcher` from owning low-level cache
 * policy mechanics such as cache key construction, `dynamic` bypass behavior,
 * body normalization for cache storage, and final cache header generation.
 */
export class PageRequestCacheCoordinator {
	private cacheService: PageCacheService | null;
	private defaultCacheStrategy: CacheStrategy;
	private readonly requestPipelineMetrics: RequestPipelineMetricsState;

	constructor(
		cacheService: PageCacheService | null,
		defaultCacheStrategy: CacheStrategy,
		requestPipelineMetrics: RequestPipelineMetricsState,
	) {
		this.cacheService = cacheService;
		this.defaultCacheStrategy = defaultCacheStrategy;
		this.requestPipelineMetrics = requestPipelineMetrics;
	}

	/**
	 * Builds the cache key used for page lookups.
	 *
	 * Query parameters are part of the key so two requests that hit the same
	 * pathname but differ by search params do not share the same rendered entry.
	 * The pathname loses its trailing slash, so a Page has one key and
	 * `invalidateByPaths()` finds it from either spelling.
	 *
	 * @param input Pathname plus optional query record.
	 * @returns Stable cache key for the request.
	 */
	buildCacheKey(input: { pathname: string; query?: PageQuery }): string {
		return `${normalizePathname(input.pathname)}${formatPageQuery(input.query)}`;
	}

	/**
	 * Resolves a render request through the configured cache policy.
	 *
	 * Pages using `dynamic` rendering, or applications without a cache service,
	 * bypass cache lookup entirely and still receive the same response header
	 * contract as cached pages.
	 *
	 * @throws What the render threw. Visitors who wait for one cached render share it, so each gets a copy of a `Response`.
	 *
	 * @param options Cache coordination inputs for one page request.
	 * @returns HTTP response with cache headers applied.
	 */
	async render(options: {
		cacheKey: string;
		bypassCache: boolean;
		renderFn: () => Promise<RenderResult | StreamedRenderResult>;
		ifNoneMatch?: string | null;
	}): Promise<Response> {
		if (!this.cacheService || options.bypassCache) {
			const { html, strategy } = await options.renderFn();
			return this.createCachedResponse(html, strategy, 'disabled', options.ifNoneMatch);
		}

		const result = await this.cacheService
			.getOrCreate(options.cacheKey, async () => {
				const rendered = await options.renderFn();
				return { ...rendered, html: await this.bodyToString(rendered.html) };
			})
			.catch((error: unknown) => {
				throw error instanceof Response ? error.clone() : error;
			});

		return this.createCachedResponse(result.html, result.strategy, result.status, options.ifNoneMatch);
	}

	/**
	 * Exposes the underlying cache service for invalidation and adapter plumbing.
	 *
	 * @returns Configured cache service or `null` when caching is disabled.
	 */
	getCacheService(): PageCacheService | null {
		return this.cacheService;
	}

	/**
	 * Returns the default render strategy used when a page does not declare one.
	 *
	 * @returns Application-level fallback cache strategy.
	 */
	getDefaultCacheStrategy(): CacheStrategy {
		return this.defaultCacheStrategy;
	}

	/**
	 * Normalizes various route render body shapes into a cacheable string.
	 *
	 * Page rendering may produce strings, buffers, byte arrays, or streams. The
	 * matcher needs a single representation before passing HTML through the cache
	 * layer, so this method centralizes the conversion rules.
	 *
	 * @param body Render output body in any supported form.
	 * @returns HTML string representation.
	 */
	async bodyToString(body: unknown): Promise<string> {
		if (typeof body === 'string') {
			return body;
		}
		if (Buffer.isBuffer(body)) {
			return body.toString('utf-8');
		}
		if (body instanceof ReadableStream) {
			return new Response(body).text();
		}
		if (body instanceof Uint8Array) {
			return new TextDecoder().decode(body);
		}
		return String(body);
	}

	/**
	 * Creates the final HTML response with the current cache semantics encoded in
	 * response headers.
	 *
	 * @param html Rendered page HTML.
	 * @param strategy Effective cache strategy for the response.
	 * @param cacheStatus Status used for `X-Cache` and `Cache-Control` generation.
	 * @param ifNoneMatch Incoming `If-None-Match` value for the revalidation of static and timed HTML.
	 * @returns HTTP response ready to send to the client.
	 */
	private createCachedResponse(
		html: string | ReadableStream,
		strategy: CacheStrategy,
		cacheStatus: CacheStatus,
		ifNoneMatch?: string | null,
	): Response {
		const headers: Record<string, string> = {
			'Content-Type': 'text/html',
			...getPageCacheHeaders(cacheStatus === 'disabled' ? 'disabled' : strategy),
			'X-Cache': cacheStatus.toUpperCase(),
		};

		if (isRequestPipelineMetricsEnabled()) {
			headers[getRequestPipelineMetricsHeaderName()] = serializeRequestPipelineMetricsHeader(
				this.requestPipelineMetrics,
			);
		}

		if (typeof html === 'string' && strategy !== 'dynamic' && cacheStatus !== 'disabled') {
			const etag = `"${contentHash(html, 16)}"`;
			headers.ETag = etag;
			if (ifNoneMatchSatisfied(ifNoneMatch, etag)) {
				return new Response(null, { status: 304, headers });
			}
		}

		return new Response(html, { headers });
	}
}

function ifNoneMatchSatisfied(ifNoneMatch: string | null | undefined, etag: string): boolean {
	if (!ifNoneMatch) {
		return false;
	}

	return ifNoneMatch.split(',').some((value) => {
		const candidate = value.trim();
		return candidate === etag || candidate === `W/${etag}`;
	});
}
