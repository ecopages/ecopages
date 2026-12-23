import { fetchNavigationPage } from '@ecopages/core/client';
import type { EcoNavigationEvent } from '@ecopages/core/client';
import type { NavigationCommit } from './navigation-commit.ts';

export type PerformNavigationAttemptInput = {
	url: URL;
	direction: EcoNavigationEvent['direction'];
	bypassPrefetchCache?: boolean;
	allowFullDocumentFallback?: boolean;
	reload?: boolean;
	navigationCommit: NavigationCommit;
	reloadDocument: (url: string) => void;
	isStaleNavigation: () => boolean;
	isSupersededNavigation: () => boolean;
	signal: AbortSignal;
};

/**
 * Fetches the target page and commits it.
 *
 * @remarks
 * The shared navigation cache outlives the router, so a router without a prefetch manager must set
 * `bypassPrefetchCache`. Otherwise the first fetched copy of a page is served for the rest of the session, or until its `max-age`.
 *
 * An answer that is no page to swap in, such as the 403 of a guard, is no failure of the navigation: the browser loads
 * that URL itself and shows what the server answers. A request that fails rejects.
 */
export async function runPerformNavigationAttempt(input: PerformNavigationAttemptInput): Promise<boolean> {
	const page = await fetchNavigationPage(input.url, {
		signal: input.signal,
		bypassCache: input.bypassPrefetchCache,
	});
	if (input.isStaleNavigation()) {
		return false;
	}
	const allowFullDocumentFallback = input.allowFullDocumentFallback ?? true;
	if (!page) {
		if (allowFullDocumentFallback) input.reloadDocument(input.url.href);
		return false;
	}

	return await input.navigationCommit.commit(page.finalUrl, input.direction, page.document, {
		isStaleNavigation: input.isStaleNavigation,
		isSupersededNavigation: input.isSupersededNavigation,
		allowFullDocumentFallback,
		reload: input.reload,
	});
}

export function shouldIgnorePerformNavigationError(error: unknown, isStaleNavigation: () => boolean): boolean {
	if (isStaleNavigation()) {
		return true;
	}

	return error instanceof Error && error.name === 'AbortError';
}
