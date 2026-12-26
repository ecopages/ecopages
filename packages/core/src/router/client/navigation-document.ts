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
	/**
	 * Seconds a page whose response forbids reuse, such as one with `cache: 'dynamic'`, may be shown again without a
	 * request. With none, such a page is not kept.
	 *
	 * @remarks
	 * It overrides `no-store`, so only an app that accepts a page this old may ask for it. The copy stays in the memory
	 * of the open document.
	 */
	keepDynamicFor?: number;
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
	/** Whether the response forbade reuse, so only a reader that passes `keepDynamicFor` gets the copy. */
	isDynamic: boolean;
};

/** How many pages are kept. The one used longest ago makes room for the next. */
const MAX_KEPT_PAGES = 50;

/** The kept pages by the URL each ended on, the one used longest ago first. */
const navigationHtmlCache = new Map<string, CachedNavigationHtml>();
/** The URL each requested URL of a kept page ended on. */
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
 *
 * @param options.dynamic - Also returns a page whose response forbade reuse, kept by
 * {@link FetchNavigationPageOptions.keepDynamicFor}.
 */
export function getCachedNavigationHtml(href: string | URL, options: { dynamic?: boolean } = {}): string | null {
	const key = getCacheKey(href);
	const finalKey = finalUrlByRequest.get(key) ?? key;
	const entry = navigationHtmlCache.get(finalKey);
	if (!entry) return null;
	if (entry.maxAgeMs !== null && Date.now() - entry.fetchedAt > entry.maxAgeMs) {
		invalidateNavigationHtml(key);
		return null;
	}
	if (entry.isDynamic && !options.dynamic) return null;
	navigationHtmlCache.delete(finalKey);
	navigationHtmlCache.set(finalKey, entry);
	return entry.html;
}

/**
 * Stores a fetched document under its requested and final URLs, and drops the one used longest ago when too many are
 * kept.
 *
 * @param options.maxAge - Seconds the copy may be reused for, counted from now; no limit when omitted
 * @param options.isDynamic - Whether the response forbade reuse, so only a caller that asks for such pages gets it
 */
export function cacheNavigationHtml(
	href: string | URL,
	html: string,
	finalHref: string | URL = href,
	options: { maxAge?: number; isDynamic?: boolean } = {},
): void {
	const requestedKey = getCacheKey(href);
	const finalKey = getCacheKey(finalHref);
	const entry: CachedNavigationHtml = {
		html,
		fetchedAt: Date.now(),
		maxAgeMs: options.maxAge === undefined ? null : options.maxAge * 1000,
		isDynamic: options.isDynamic === true,
	};
	navigationHtmlCache.delete(finalKey);
	navigationHtmlCache.set(finalKey, entry);
	finalUrlByRequest.set(requestedKey, finalKey);
	finalUrlByRequest.set(finalKey, finalKey);
	const [oldestKey] = navigationHtmlCache.keys();
	if (navigationHtmlCache.size > MAX_KEPT_PAGES && oldestKey !== undefined) dropPage(oldestKey);
}

/** Drops the kept page that ended on `finalKey`. Returns the requested URLs that led to it. */
function dropPage(finalKey: string): string[] {
	navigationHtmlCache.delete(finalKey);
	const requestKeys = [...finalUrlByRequest].flatMap(([requestKey, key]) => (key === finalKey ? [requestKey] : []));
	for (const requestKey of requestKeys) finalUrlByRequest.delete(requestKey);
	return requestKeys;
}

/**
 * Drops the cached document for a URL, its redirect target, and every other
 * requested URL that redirected to the same target.
 *
 * @remarks
 * A fetch of the URL still in flight is disowned: it stores nothing, and a navigation does not wait for a prefetch,
 * so the next navigation fetches a page newer than the invalidation.
 */
export function invalidateNavigationHtml(href: string | URL): void {
	const key = getCacheKey(href);
	const finalKey = finalUrlByRequest.get(key) ?? key;
	for (const urlKey of new Set([key, finalKey, ...dropPage(finalKey)])) {
		latestNetworkFetch.set(urlKey, ++networkFetchSequence);
		pendingPrefetches.delete(urlKey);
	}
}

type PageReuse = {
	/** Whether the page may be shown again without asking the server. */
	reusable: boolean;
	/** Seconds the page may be reused for, or `undefined` when nothing sets a limit. */
	maxAge?: number;
	/** Whether the response forbids what `reusable` allows. */
	isDynamic?: boolean;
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
 * none of it left may not be reused. `s-maxage` is for shared caches and is ignored.
 *
 * @param keepDynamicFor - See {@link FetchNavigationPageOptions.keepDynamicFor}
 */
function readPageReuse(headers: Headers, keepDynamicFor = 0): PageReuse {
	let forbidsReuse = false;
	let maxAge = 0;
	for (const directive of (headers.get('Cache-Control') ?? '').toLowerCase().split(',')) {
		const name = directive.trim();
		if (name === 'no-store' || name === 'no-cache') forbidsReuse = true;
		const match = /^max-age\s*=\s*"?(\d+)"?$/.exec(name);
		if (match) maxAge = Number(match[1]);
	}
	if (forbidsReuse) return { reusable: keepDynamicFor > 0, maxAge: keepDynamicFor, isDynamic: true };

	const reuseTime = maxAge > 0 ? maxAge : Number.parseInt(headers.get(REVALIDATE_HEADER) ?? '', 10);
	if (Number.isNaN(reuseTime)) return { reusable: true };

	const age = Number.parseInt(headers.get('Age') ?? '', 10);
	const remaining = reuseTime - (Number.isFinite(age) && age > 0 ? age : 0);
	return { reusable: remaining > 0, maxAge: remaining };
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

/** Whether a request for `requestedUrl` that ended on `finalUrl` got the page it asked for, at most with another trailing slash. */
function isRequestedPage(requestedUrl: URL, finalUrl: URL): boolean {
	const pathOf = ({ pathname }: URL) => pathname.replace(/\/$/, '');
	return pathOf(requestedUrl) === pathOf(finalUrl) && requestedUrl.search === finalUrl.search;
}

/**
 * Keeps a fetched document for later navigations as its `Cache-Control` allows.
 *
 * @remarks
 * A page that forbids reuse, prefetched or not, stays out of the cache and any copy held for its URLs is dropped.
 *
 * A redirect to another page, such as from an account to the sign-in page, is an answer to this one request, and a
 * script cannot read whether it may be reused. So the page is kept under its own URL only, and the next navigation to
 * the requested one asks again.
 */
function storeFetchedHtml(
	requestedUrl: URL,
	html: string,
	finalUrl: URL,
	{ reusable, maxAge, isDynamic }: PageReuse,
): void {
	if (reusable) {
		const isSamePage = isRequestedPage(requestedUrl, finalUrl);
		if (!isSamePage) invalidateNavigationHtml(requestedUrl);
		cacheNavigationHtml(isSamePage ? requestedUrl : finalUrl, html, finalUrl, { maxAge, isDynamic });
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
 * and returned but not cached, unless `keepDynamicFor` is given, and any copy held for its URLs is dropped, so the
 * next navigation to that URL fetches it again, a `prefetch` included. So does one to a URL that redirected to
 * another page. A copy older than the reuse time of its response counts as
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

/** Returns the kept copy a navigation may use without a request. */
function readKeptPage(requestedUrl: URL, keepDynamicFor = 0): { html: string; finalUrl: URL } | null {
	const html = getCachedNavigationHtml(requestedUrl, { dynamic: keepDynamicFor > 0 });
	if (html === null) return null;
	return { html, finalUrl: new URL(finalUrlByRequest.get(getCacheKey(requestedUrl)) ?? requestedUrl) };
}

/**
 * Reports whether a fetch that started as number `sequence` has been overtaken: a later fetch or an
 * invalidation of its requested URL, or a later fetch of the URL it redirected to, makes its response older.
 */
function isOvertaken(requestKey: string, finalKey: string, sequence: number): boolean {
	return latestNetworkFetch.get(requestKey) !== sequence || (latestNetworkFetch.get(finalKey) ?? 0) > sequence;
}

/**
 * Records that the fetch numbered `sequence` has finished and, unless it has been overtaken, stores its document.
 *
 * @remarks
 * A navigation fetch marks the URL it ended on as fetched at its sequence, so a prefetch that started earlier
 * and reaches the same page through another URL cannot store its older copy over it.
 */
function settleFetchedHtml(
	requestedUrl: URL,
	html: string,
	finalUrl: URL,
	reuse: PageReuse,
	prefetch: boolean,
	sequence: number,
): void {
	const requestKey = getCacheKey(requestedUrl);
	const finalKey = getCacheKey(finalUrl);
	const overtaken = isOvertaken(requestKey, finalKey, sequence);
	if (!prefetch) {
		latestNetworkFetch.set(finalKey, Math.max(latestNetworkFetch.get(finalKey) ?? 0, sequence));
	}
	if (!overtaken) storeFetchedHtml(requestedUrl, html, finalUrl, reuse);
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
 * Requests the page at `requestedUrl` and keeps it as its response allows.
 *
 * @param onHeaders - Told, as soon as the response headers arrive, whether the next navigation may use the response,
 * so one waiting for this prefetch can request a page that forbids reuse without waiting for its body.
 */
async function requestPage(
	requestedUrl: URL,
	options: FetchNavigationPageOptions,
	onHeaders?: (reusable: boolean) => void,
): Promise<{ html: string; finalUrl: URL } | null> {
	const sequence = ++networkFetchSequence;
	latestNetworkFetch.set(getCacheKey(requestedUrl), sequence);
	const requestUrl = new URL(requestedUrl);
	requestUrl.hash = '';
	const fetchOptions: RequestInit & { priority?: 'high' | 'low' | 'auto' } = {
		signal: options.signal,
		cache: 'no-store',
		headers: { Accept: 'text/html', [FINISHED_HTML_HEADER]: '1' },
	};
	if (options.priority) fetchOptions.priority = options.priority;
	const response = await fetch(requestUrl.href, fetchOptions);
	const reuse = readPageReuse(response.headers, options.keepDynamicFor);
	const finalUrl = new URL(response.url || requestUrl.href, requestUrl);
	const answersNext = reuse.reusable && isRequestedPage(requestUrl, finalUrl);
	onHeaders?.(response.ok && isHtmlPageResponse(response) && answersNext);

	const html = await readNavigationHtml(response, finalUrl);
	if (html === null) return null;
	settleFetchedHtml(requestedUrl, html, finalUrl, reuse, options.prefetch === true, sequence);
	return { html, finalUrl };
}

/** Returns the kept copy of a page, or requests it. `onHeaders` is that of {@link requestPage}. */
async function loadNavigationPage(
	requestedUrl: URL,
	options: FetchNavigationPageOptions,
	onHeaders?: (reusable: boolean) => void,
): Promise<FetchedNavigationPage | null> {
	const kept = options.bypassCache ? null : readKeptPage(requestedUrl, options.keepDynamicFor);
	const page = kept ?? (await requestPage(requestedUrl, options, onHeaders));
	if (!page) return null;

	const { html, finalUrl } = page;
	if (requestedUrl.hash) finalUrl.hash = requestedUrl.hash;
	return {
		requestedUrl,
		finalUrl,
		html,
		document: parseNavigationDocument(html, finalUrl),
	};
}

/**
 * Drops every kept page, for a change on the server that may show on any of them.
 *
 * @remarks
 * A page still being fetched may have been rendered before the change, so it is shown but not kept.
 */
export function clearNavigationHtmlCache(): void {
	navigationHtmlCache.clear();
	finalUrlByRequest.clear();
	latestNetworkFetch.clear();
	pendingPrefetches.clear();
}
