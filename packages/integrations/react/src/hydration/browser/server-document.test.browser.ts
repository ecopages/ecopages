import { clearPageState, getPageState, setPageState } from './page-runtime.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	cacheNavigationHtml,
	DEV_PAGE_REFETCH_HEADER,
	getCachedNavigationHtml,
	getEcoNavigationRuntime,
} from '@ecopages/core/client';
import { BUILD_ERROR_OVERLAY_ID } from '../../../../../core/src/hmr/client/build-error-overlay.ts';
import { resetBuildErrors } from '../../../../../core/src/hmr/client/build-error-presentation.ts';
import { getHmrUpdateBatch, recordHmrUpdateBatch } from '../../../../../core/src/hmr/client/hmr-update-batch.ts';
import { refetchServerRender } from './server-document.ts';

const FIRST_STYLESHEET = '/packages/core/src/router/client/navigation-head.fixture.css';
const SECOND_STYLESHEET = '/packages/core/src/router/client/navigation-head-order.fixture.css';

type MarkedDocument = { dataset: DOMStringMap };

function page(head: string): string {
	return `<!DOCTYPE html><html><head>${head}</head><body></body></html>`;
}

function htmlResponse(html: string): Response {
	return new Response(html, { headers: { 'content-type': 'text/html' } });
}

/** A classic script that counts its runs on the root element. */
function countingScript(name: string): string {
	const source = `document.documentElement.dataset.${name} = String(Number(document.documentElement.dataset.${name} ?? 0) + 1);`;
	return `<script src="data:text/javascript,${encodeURIComponent(source)}"></script>`;
}

function stylesheetPaths(): string[] {
	return [...document.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map(
		(link) => new URL(link.href).pathname,
	);
}

/** Receives a new batch of HMR events, as the HMR client records one before it runs its updates. */
function receiveBatch(): void {
	recordHmrUpdateBatch(getHmrUpdateBatch() + 1);
}

beforeEach(() => {
	receiveBatch();
});

afterEach(() => {
	document.head.replaceChildren();
	delete document.documentElement.dataset.kept;
	delete document.documentElement.dataset.added;
	resetBuildErrors();
	vi.restoreAllMocks();
});

describe('refetchServerRender', () => {
	it('refetches the open page past the HTTP cache, the page cache and the navigation cache', async () => {
		cacheNavigationHtml(window.location.href, page('<title>Stale</title>'));
		const fetchPage = vi.spyOn(window, 'fetch').mockResolvedValue(htmlResponse(page('<title>Fresh</title>')));

		await expect(refetchServerRender()).resolves.toMatchObject({ status: 'applied' });

		const [url, init] = fetchPage.mock.calls[0]!;
		expect(url).toBe(window.location.href);
		expect(init?.cache).toBe('no-store');
		expect(new Headers(init?.headers).has(DEV_PAGE_REFETCH_HEADER)).toBe(true);
		expect(getCachedNavigationHtml(window.location.href)).toBeNull();
		expect(document.title).toBe('Fresh');
	});

	it('refetches once for the updates of one batch, however late they ask', async () => {
		const fetchPage = vi.spyOn(window, 'fetch').mockImplementation(async () => htmlResponse(page('')));

		const together = await Promise.all([refetchServerRender(), refetchServerRender()]);
		const later = await refetchServerRender();

		expect(fetchPage).toHaveBeenCalledOnce();
		expect(together[1]).toEqual(together[0]);
		expect(later).toEqual(together[0]);
	});

	it('aborts the refetch of a batch a newer batch supersedes, and never applies its older response', async () => {
		const responses: Array<{ signal: AbortSignal; respond: (html: string) => void }> = [];
		vi.spyOn(window, 'fetch').mockImplementation(
			(_url, init) =>
				new Promise<Response>((resolve) => {
					responses.push({ signal: init!.signal!, respond: (html) => resolve(htmlResponse(html)) });
				}),
		);

		const older = refetchServerRender();
		await vi.waitFor(() => expect(responses).toHaveLength(1));
		receiveBatch();
		const newer = refetchServerRender();
		await vi.waitFor(() => expect(responses).toHaveLength(2));
		expect(responses[0]!.signal.aborted).toBe(true);

		responses[1]!.respond(page(`<link rel="stylesheet" href="${SECOND_STYLESHEET}">`));
		await newer;
		responses[0]!.respond(page(`<link rel="stylesheet" href="${FIRST_STYLESHEET}">`));
		const [olderOutcome, newerOutcome] = await Promise.all([older, newer]);

		expect(olderOutcome).toEqual(newerOutcome);
		expect(stylesheetPaths()).toEqual([SECOND_STYLESHEET]);
	});

	it('keeps the page and shows the error when the refetch fails, and the next batch tries again', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => undefined);
		document.title = 'Before the edit';
		const fetchPage = vi
			.spyOn(window, 'fetch')
			.mockResolvedValueOnce(
				new Response(
					`<!DOCTYPE html><body><style>p{color:red}</style><script>track()</script><p>render failed ${'x'.repeat(2000)} end</p></body>`,
					{
						status: 500,
					},
				),
			)
			.mockResolvedValueOnce(htmlResponse(page('<title>After the fix</title>')));

		await expect(refetchServerRender()).resolves.toEqual({ status: 'failed' });
		expect(document.title).toBe('Before the edit');
		expect(document.getElementById(BUILD_ERROR_OVERLAY_ID)?.textContent).toMatch(/500 .*: render failed x+/);
		expect(document.getElementById(BUILD_ERROR_OVERLAY_ID)?.textContent).not.toContain('x end');
		await expect(refetchServerRender()).resolves.toEqual({ status: 'failed' });

		receiveBatch();
		await expect(refetchServerRender()).resolves.toMatchObject({ status: 'applied' });
		expect(fetchPage).toHaveBeenCalledTimes(2);
		expect(document.title).toBe('After the fix');
	});

	it('runs a script the head of the server render gains, once, and not one the page already has', async () => {
		const root = document.documentElement as unknown as MarkedDocument;
		vi.spyOn(window, 'fetch')
			.mockResolvedValueOnce(htmlResponse(page(countingScript('kept'))))
			.mockResolvedValueOnce(htmlResponse(page(`${countingScript('kept')}${countingScript('added')}`)));

		await refetchServerRender();
		await vi.waitFor(() => expect(root.dataset.kept).toBe('1'));
		receiveBatch();
		await refetchServerRender();

		await vi.waitFor(() => expect(root.dataset.added).toBe('1'));
		expect(root.dataset.kept).toBe('1');
	});

	it('publishes the refetched document as the server HTML of the page, for its Foreign Subtrees', async () => {
		setPageState({ module: '/page.js', props: {} });
		vi.spyOn(window, 'fetch').mockResolvedValue(htmlResponse(page('<title>Published</title>')));

		try {
			const outcome = await refetchServerRender();

			expect(outcome).toMatchObject({ status: 'applied' });
			expect(getPageState()?.document?.title).toBe('Published');
		} finally {
			clearPageState();
		}
	});

	it('drops a response whose page the visitor left, or is leaving, while it refetched', async () => {
		const initialUrl = `${window.location.pathname}${window.location.search}`;
		const responses: Array<(html: string) => void> = [];
		vi.spyOn(window, 'fetch').mockImplementation(
			() => new Promise<Response>((resolve) => responses.push((html) => resolve(htmlResponse(html)))),
		);
		document.title = 'Before';

		try {
			const left = refetchServerRender();
			await vi.waitFor(() => expect(responses).toHaveLength(1));
			window.history.pushState(null, '', '/somewhere-else');
			responses[0]!(page('<title>Old page</title>'));
			await expect(left).resolves.toEqual({ status: 'skipped' });
			expect(document.title).toBe('Before');

			window.history.replaceState(null, '', initialUrl);
			receiveBatch();
			const navigation = getEcoNavigationRuntime();
			const leaving = refetchServerRender();
			await vi.waitFor(() => expect(responses).toHaveLength(2));
			const transaction = navigation.beginNavigationTransaction();
			responses[1]!(page('<title>Old page</title>'));
			await expect(leaving).resolves.toEqual({ status: 'skipped' });
			expect(document.title).toBe('Before');
			transaction.complete?.();
			navigation.cancelCurrentNavigationTransaction();
		} finally {
			window.history.replaceState(null, '', initialUrl);
		}
	});

	it('keeps a head element the navigation owner persists under its own attribute', async () => {
		const navigation = getEcoNavigationRuntime();
		const unregister = navigation.register({ owner: 'browser-router', persistAttribute: 'data-keep' });
		navigation.claimOwnership('browser-router');
		document.head.innerHTML = '<meta name="kept" content="1" data-keep>';
		vi.spyOn(window, 'fetch').mockResolvedValue(htmlResponse(page('<title>Next</title>')));

		try {
			await expect(refetchServerRender()).resolves.toMatchObject({ status: 'applied' });
			expect(document.head.querySelector('meta[name="kept"]')).not.toBeNull();
		} finally {
			navigation.releaseOwnership('browser-router');
			unregister();
		}
	});

	it('changes nothing and answers reload when the head cannot change in place', async () => {
		document.head.innerHTML = `<link rel="stylesheet" href="${FIRST_STYLESHEET}" data-eco-persist><link rel="stylesheet" href="${SECOND_STYLESHEET}">`;
		const before = document.head.innerHTML;
		vi.spyOn(window, 'fetch').mockResolvedValue(
			htmlResponse(
				page(
					`<link rel="stylesheet" href="${SECOND_STYLESHEET}"><link rel="stylesheet" href="${FIRST_STYLESHEET}">`,
				),
			),
		);

		await expect(refetchServerRender()).resolves.toEqual({ status: 'reload' });
		expect(document.head.innerHTML).toBe(before);
	});
});
