import { REVALIDATE_HEADER } from '../../page-cache/revalidate-header.ts';
import { FINISHED_HTML_HEADER } from '../../route-renderer/orchestration/streaming/finished-html-header.ts';
import { adoptDocumentNonce } from '../../client/document-nonce.ts';
import { isWithinBasePath } from '../../utils/base-path.ts';
import { isHtmlPageResponse } from './link-navigation-policy.ts';

export type FetchedNavigationPage = {
	requestedUrl: URL;
	finalUrl: URL;
	html: string;
	document: Document;
};

export type FetchNavigationPageOptions = {
	signal?: AbortSignal;
	bypassCache?: boolean;
	priority?: 'high' | 'low' | 'auto';
	/**
	 * Marks the fetch as a prefetch, ahead of a click that may never come.
	 *
	 * @remarks
	 * A navigation fetch that starts while the prefetch is still in flight waits for its response headers. When
	 * they allow reuse it waits for the body and reads the cache, so a hover and the click that follows make one
	 * request; when they forbid reuse, such as `no-store`, it requests the page itself at once, without waiting
	 * for the prefetch's body, so the click makes a second request. A `low` priority prefetch
	 * is background work, such as a link scrolled into view, and a navigation never waits for it: the request
	 * would keep its low priority. A prefetch a newer fetch of the same URL has overtaken stores nothing.
	 */
	prefetch?: boolean;
};

type CachedNavigationHtml = {
	html: string;
	/** `Date.now()` when the copy was fetched. */
	fetchedAt: number;
	/** Milliseconds the copy may be reused for, or `null` when the response set no limit. */
	maxAgeMs: number | null;
};

const navigationHtmlCache = new Map<string, CachedNavigationHtml>();
const finalUrlByRequest = new Map<string, string>();
/** A prefetch in flight: whether its response may be reused, known once its headers arrive, and its end. */
type PendingPrefetch = {
	/** `false` as soon as the headers forbid reuse; `true` once they allow it, or once the prefetch ends. */
	reusable: Promise<boolean>;
	settled: Promise<void>;
};

const pendingPrefetches = new Map<string, PendingPrefetch>();
const latestNetworkFetch = new Map<string, number>();
let networkFetchSequence = 0;

function getCacheKey(href: string | URL): string {
	const url = new URL(href, window.location.href);
	url.hash = '';
	return url.href;
}

/**
 * Returns the cached document for a URL, or `null` when none is held or the copy outlived its reuse time.
 *
 * @remarks
 * An expired copy is dropped with its redirect aliases, so the caller fetches the page again.
 */
export function getCachedNavigationHtml(href: string | URL): string | null {
	const key = getCacheKey(href);
	const entry = navigationHtmlCache.get(key);
	if (!entry) return null;
	if (entry.maxAgeMs !== null && Date.now() - entry.fetchedAt > entry.maxAgeMs) {
		invalidateNavigationHtml(key);
		return null;
	}
	return entry.html;
}

/**
 * Stores a fetched document under its requested and final URLs.
 *
 * @param options.maxAge - Seconds the copy may be reused for, counted from now; no limit when omitted
 */
export function cacheNavigationHtml(
	href: string | URL,
	html: string,
	finalHref: string | URL = href,
	options: { maxAge?: number } = {},
): void {
	const requestedKey = getCacheKey(href);
	const finalKey = getCacheKey(finalHref);
	const entry: CachedNavigationHtml = {
		html,
		fetchedAt: Date.now(),
		maxAgeMs: options.maxAge === undefined ? null : options.maxAge * 1000,
	};
	navigationHtmlCache.set(requestedKey, entry);
	navigationHtmlCache.set(finalKey, entry);
	finalUrlByRequest.set(requestedKey, finalKey);
	finalUrlByRequest.set(finalKey, finalKey);
}

/**
 * Drops the cached document for a URL, its redirect target, and every other
 * requested URL that redirected to the same target.
 *
 * @remarks
 * A prefetch of the URL still in flight is disowned: it stores nothing, and a navigation does not wait for it,
 * so the next navigation fetches a page newer than the invalidation.
 */
export function invalidateNavigationHtml(href: string | URL): void {
	const key = getCacheKey(href);
	const finalKey = finalUrlByRequest.get(key) ?? key;
	for (const [requestKey, mappedFinalKey] of finalUrlByRequest) {
		if (mappedFinalKey === finalKey) {
			navigationHtmlCache.delete(requestKey);
			finalUrlByRequest.delete(requestKey);
			latestNetworkFetch.set(requestKey, ++networkFetchSequence);
			pendingPrefetches.delete(requestKey);
		}
	}
	navigationHtmlCache.delete(key);
	navigationHtmlCache.delete(finalKey);
	for (const urlKey of new Set([key, finalKey])) {
		latestNetworkFetch.set(urlKey, ++networkFetchSequence);
		pendingPrefetches.delete(urlKey);
	}
}

type NavigationCacheControl = {
	/** Whether the body may not be served again without asking the server. */
	forbidsReuse: boolean;
	/** Seconds the body may be reused for, or `undefined` when the response sets no limit. */
	maxAge: number | undefined;
	/** Whether a shared cache's `Age` had already used up `maxAge` when the body arrived. */
	staleOnArrival: boolean;
};

/**
 * Reads what a response's `Cache-Control`, `Age` and {@link REVALIDATE_HEADER} let the navigation cache do with its body.
 *
 * @remarks
 * `no-store` and an unqualified `no-cache` forbid reuse. The navigation cache never revalidates, so a
 * response that must be revalidated on every use cannot come from it. `max-age=0` and `must-revalidate`
 * alone do not: a static page is sent that way and is meant to be reused for the session, so only a positive
 * `max-age`, or else the page's `revalidate` time in {@link REVALIDATE_HEADER}, limits reuse. A qualified
 * `no-cache="field"` only covers the named header fields and leaves the body reusable. A shared cache in front of the
 * server reports the time it already held the body in `Age`, which counts against that time; a body that arrives with
 * none of it left is stale on arrival. `s-maxage` is for shared caches and is ignored.
 */
function readCacheControl(headers: Headers): NavigationCacheControl {
	let forbidsReuse = false;
	let maxAge = 0;
	for (const directive of (headers.get('Cache-Control') ?? '').toLowerCase().split(',')) {
		const name = directive.trim();
		if (name === 'no-store' || name === 'no-cache') forbidsReuse = true;
		const match = /^max-age\s*=\s*"?(\d+)"?$/.exec(name);
		if (match) maxAge = Number(match[1]);
	}
	const reuseTime = maxAge > 0 ? maxAge : Number.parseInt(headers.get(REVALIDATE_HEADER) ?? '', 10);
	if (Number.isNaN(reuseTime)) return { forbidsReuse, maxAge: undefined, staleOnArrival: false };

	const age = Number.parseInt(headers.get('Age') ?? '', 10);
	const remaining = reuseTime - (Number.isFinite(age) && age > 0 ? age : 0);
	return { forbidsReuse, maxAge: remaining, staleOnArrival: remaining <= 0 };
}

/**
 * Parses a fetched document with an absolute base URL for relative assets.
 *
 * @remarks
 * An incoming page's own `<base>` wins. A temporary base is only added when
 * the page has none so asset and module URLs resolve against the final URL.
 */
export function parseNavigationDocument(html: string, finalUrl: URL): Document {
	const doc = new DOMParser().parseFromString(html, 'text/html');
	const base = doc.querySelector<HTMLBaseElement>('base[href]');

	if (base) {
		base.href = new URL(base.getAttribute('href') ?? '', finalUrl).href;
	} else {
		const injectedBase = doc.createElement('base');
		injectedBase.href = finalUrl.href;
		injectedBase.setAttribute('data-eco-injected', '');
		doc.head.prepend(injectedBase);
	}

	return doc;
}

/**
 * Keeps a fetched document for later navigations as its `Cache-Control` allows.
 *
 * @remarks
 * A page that forbids reuse, prefetched or not, stays out of the cache and any copy held for its URLs is dropped.
 */
function storeFetchedHtml(requestedUrl: URL, html: string, finalUrl: URL, headers: Headers): void {
	const { forbidsReuse, maxAge, staleOnArrival } = readCacheControl(headers);
	if (!forbidsReuse && !staleOnArrival) {
		cacheNavigationHtml(requestedUrl, html, finalUrl, { maxAge });
		return;
	}

	invalidateNavigationHtml(requestedUrl);
	invalidateNavigationHtml(finalUrl);
}

/**
 * Fetches, validates, caches, and parses an HTML document for client navigation.
 *
 * @remarks
 * Every request carries {@link FINISHED_HTML_HEADER}, so a streamed Page arrives as one finished document: the router
 * reads the whole response before a swap and runs no reveal script.
 *
 * The requested fragment is restored after redirects because fragments are not
 * sent in HTTP requests. Cached HTML is shared by browser-router prefetch and
 * both navigation runtimes. A response with `Cache-Control: no-store` or an unqualified `no-cache` is parsed
 * and returned but not cached, and any copy held for its URLs is dropped, so the next navigation to that URL
 * fetches it again, a `prefetch` included. A copy older than the reuse time of its response counts as
 * missing, so a page sent with `{ revalidate: N }` is fetched again once N seconds have passed. A navigation
 * fetch that finds a prefetch of its URL still in flight waits for it first, unless the prefetch has `low`
 * priority, and one that bypasses the cache does not wait. It returns `null`, a full navigation for the caller, for a
 * failed or non-HTML response, for one whose final URL, after redirects, is on another origin or outside the app's
 * `basePath`, which another app may own, and for a page whose CSP nonce the live document cannot take over. When it
 * can, the page's tags get the live document's, whose policy stays in force ({@link adoptDocumentNonce}).
 */
export async function fetchNavigationPage(
	href: string | URL,
	options: FetchNavigationPageOptions = {},
): Promise<FetchedNavigationPage | null> {
	const requestedUrl = new URL(href, window.location.href);
	const requestCacheKey = getCacheKey(requestedUrl);

	if (options.prefetch && options.priority === 'low') {
		return loadNavigationPage(requestedUrl, options);
	}

	if (options.prefetch) {
		let resolveReusable: (reusable: boolean) => void = () => {};
		const reusable = new Promise<boolean>((resolve) => {
			resolveReusable = resolve;
		});
		const load = loadNavigationPage(requestedUrl, options, resolveReusable);
		const settled = load.then(
			() => undefined,
			() => undefined,
		);
		void settled.then(() => resolveReusable(true));
		const pending: PendingPrefetch = { reusable, settled };
		pendingPrefetches.set(requestCacheKey, pending);
		try {
			return await load;
		} finally {
			if (pendingPrefetches.get(requestCacheKey) === pending) pendingPrefetches.delete(requestCacheKey);
		}
	}

	const pending = options.bypassCache ? undefined : pendingPrefetches.get(requestCacheKey);
	if (pending && (await waitUnlessAborted(pending.reusable, options.signal))) {
		await waitUnlessAborted(pending.settled, options.signal);
	}
	return loadNavigationPage(requestedUrl, options);
}

/** Waits for `pending`, and rejects as soon as `signal` aborts, so a cancelled navigation does not hold up the next. */
async function waitUnlessAborted<T>(pending: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
	if (!signal) {
		return await pending;
	}
	signal.throwIfAborted();
	let onAbort: (() => void) | undefined;
	const aborted = new Promise<never>((_, reject) => {
		onAbort = () => reject(signal.reason);
		signal.addEventListener('abort', onAbort, { once: true });
	});
	try {
		const value = await Promise.race([pending, aborted]);
		signal.throwIfAborted();
		return value;
	} finally {
		if (onAbort) signal.removeEventListener('abort', onAbort);
	}
}

/** Returns the cached copy a navigation may use without a request. */
function readReusableHtml(requestedUrl: URL, key: string): { html: string; finalHref: string | undefined } | null {
	const html = getCachedNavigationHtml(requestedUrl);
	return html === null ? null : { html, finalHref: finalUrlByRequest.get(key) };
}

/**
 * Reports whether a fetch that started as number `sequence` has been overtaken: a later fetch or an
 * invalidation of its requested URL, or a later fetch of the URL it redirected to, makes its response older.
 */
function isOvertaken(requestKey: string, finalKey: string, sequence: number): boolean {
	return latestNetworkFetch.get(requestKey) !== sequence || (latestNetworkFetch.get(finalKey) ?? 0) > sequence;
}

/**
 * Records that the fetch numbered `sequence` has finished and, unless a prefetch has been overtaken, stores its
 * document.
 *
 * @remarks
 * A navigation fetch marks the URL it ended on as fetched at its sequence, so a prefetch that started earlier
 * and reaches the same page through another URL cannot store its older copy over it.
 */
function settleFetchedHtml(
	requestedUrl: URL,
	html: string,
	finalUrl: URL,
	headers: Headers,
	prefetch: boolean,
	sequence: number,
): void {
	const requestKey = getCacheKey(requestedUrl);
	const finalKey = getCacheKey(finalUrl);
	if (prefetch) {
		if (isOvertaken(requestKey, finalKey, sequence)) return;
	} else {
		latestNetworkFetch.set(finalKey, Math.max(latestNetworkFetch.get(finalKey) ?? 0, sequence));
	}
	storeFetchedHtml(requestedUrl, html, finalUrl, headers);
}

/** Whether a navigation response, judged by its status and headers alone, may be reused from the cache. */
function isReusableResponse(response: Response): boolean {
	if (!response.ok || !isHtmlPageResponse(response)) return false;
	const { forbidsReuse, staleOnArrival } = readCacheControl(response.headers);
	return !forbidsReuse && !staleOnArrival;
}

/**
 * Returns the HTML of a response the router can show in the live document, or `null` for one that needs its own.
 *
 * @remarks
 * A redirect can end on another site, which the browser lets a script read when that site allows it. Its scripts would
 * run as part of this one, with the live document's CSP nonce, so it always loads as a document.
 */
async function readNavigationHtml(response: Response, finalUrl: URL): Promise<string | null> {
	const isOwnPage = finalUrl.origin === location.origin && isWithinBasePath(finalUrl.pathname);
	if (!response.ok || !isHtmlPageResponse(response) || !isOwnPage) {
		return null;
	}
	return adoptDocumentNonce(await response.text(), response.headers);
}

/**
 * @param onHeaders - Told, as soon as the response headers arrive, whether the response may be reused, so a
 * navigation waiting for this prefetch can request a page that forbids reuse without waiting for its body.
 */
async function loadNavigationPage(
	requestedUrl: URL,
	options: FetchNavigationPageOptions,
	onHeaders?: (reusable: boolean) => void,
): Promise<FetchedNavigationPage | null> {
	const requestCacheKey = getCacheKey(requestedUrl);
	const reusable = options.bypassCache ? null : readReusableHtml(requestedUrl, requestCacheKey);
	let html = reusable?.html ?? null;
	const cachedFinalHref = reusable?.finalHref;
	let finalUrl = new URL(cachedFinalHref ?? requestedUrl.href);
	if (requestedUrl.hash) {
		finalUrl.hash = requestedUrl.hash;
	}

	if (html === null) {
		const sequence = ++networkFetchSequence;
		latestNetworkFetch.set(requestCacheKey, sequence);
		const requestUrl = new URL(requestedUrl);
		requestUrl.hash = '';
		const fetchOptions: RequestInit & { priority?: 'high' | 'low' | 'auto' } = {
			signal: options.signal,
			cache: 'no-store',
			headers: { Accept: 'text/html', [FINISHED_HTML_HEADER]: '1' },
		};
		if (options.priority) fetchOptions.priority = options.priority;
		const response = await fetch(requestUrl.href, fetchOptions);
		onHeaders?.(isReusableResponse(response));

		finalUrl = new URL(response.url || requestUrl.href, requestUrl);
		html = await readNavigationHtml(response, finalUrl);
		if (html === null) {
			return null;
		}
		if (requestedUrl.hash) {
			finalUrl.hash = requestedUrl.hash;
		}
		settleFetchedHtml(requestedUrl, html, finalUrl, response.headers, options.prefetch === true, sequence);
	}

	return {
		requestedUrl,
		finalUrl,
		html,
		document: parseNavigationDocument(html, finalUrl),
	};
}

/** Clears cached navigation HTML and redirect mappings. */
export function clearNavigationHtmlCache(): void {
	navigationHtmlCache.clear();
	finalUrlByRequest.clear();
	latestNetworkFetch.clear();
}
