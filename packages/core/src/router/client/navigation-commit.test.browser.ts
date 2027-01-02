import { afterEach, describe, expect, it, vi } from 'vitest';
import { ECO_NAVIGATION_LIFECYCLE_EVENTS } from './navigation-lifecycle.ts';
import { commitNavigationPage } from './navigation-pipeline.ts';

function parseDocument(html: string): Document {
	return new DOMParser().parseFromString(html, 'text/html');
}

const NAMED_TRANSITION_BODY = '<body><main data-view-transition="main">Next page</main></body>';

/** Runs `step` where the browser captures the page, after a view transition starts and before its update callback. */
function duringCapture(step: () => void): void {
	vi.spyOn(document, 'startViewTransition').mockImplementation(((update: () => Promise<void>) => {
		const done = Promise.resolve().then(async () => {
			step();
			await update();
		});
		return { ready: done, finished: done, updateCallbackDone: done };
	}) as unknown as typeof document.startViewTransition);
}

afterEach(() => {
	vi.restoreAllMocks();
	document.head.replaceChildren();
	document.body.replaceChildren();
});

describe('commitNavigationPage', () => {
	it('keeps a stylesheet that becomes persisted before the swap', async () => {
		document.head.replaceChildren();
		const first = '/packages/core/src/router/client/navigation-head.fixture.css';
		const second = '/packages/core/src/router/client/navigation-head-order.fixture.css';
		for (const href of [first, second]) {
			const link = document.createElement('link');
			link.rel = 'stylesheet';
			link.href = href;
			const loaded = new Promise<void>((resolve) =>
				link.addEventListener('load', () => resolve(), { once: true }),
			);
			document.head.append(link);
			await loaded;
		}
		const original = document.head.querySelector('link')!;
		duringCapture(() => original.setAttribute('data-eco-persist', ''));
		const reload = vi.fn();
		const swap = vi.fn();
		const result = await commitNavigationPage({
			url: new URL('https://example.test/next'),
			direction: 'forward',
			newDocument: parseDocument(
				`<head><link rel="stylesheet" href="${second}"><link rel="stylesheet" href="${first}"></head>${NAMED_TRANSITION_BODY}`,
			),
			isStale: () => false,
			viewTransitionsEnabled: true,
			onReloadRequested: reload,
			swap,
		});
		expect(result).toBe('reload-requested');
		expect(reload).toHaveBeenCalledOnce();
		expect(swap).not.toHaveBeenCalled();
		expect(original.isConnected).toBe(true);
	});
	it.each([
		{ current: 'a1.1', next: 'a1.2', swaps: false },
		{ current: 'a1.1', next: 'b7.1', swaps: false },
		{ current: 'a1.2', next: 'a1.2', swaps: true },
		{ current: null, next: 'a1.2', swaps: false },
		{ current: 'a1.2', next: null, script: true, swaps: false },
		{ current: 'a1.2', next: null, script: false, swaps: true },
		{ current: null, next: null, swaps: true },
	])(
		'swaps a page of browser build $next in for one of $current only when they match or it runs no script ($script)',
		async ({ current, next, script, swaps }) => {
			if (current !== null) {
				const meta = document.createElement('meta');
				meta.name = 'eco-browser-build';
				meta.content = current;
				document.head.append(meta);
			}
			const reload = vi.fn();
			const swap = vi.fn();
			const pageLoaded = new Promise<void>((resolve) =>
				document.addEventListener(ECO_NAVIGATION_LIFECYCLE_EVENTS.PAGE_LOAD, () => resolve(), { once: true }),
			);
			const result = await commitNavigationPage({
				url: new URL('https://example.test/next'),
				direction: 'forward',
				newDocument: parseDocument(
					next === null
						? `<head>${script ? '<script type="module" src="/next.js"></script>' : ''}</head><body></body>`
						: `<head><meta name="eco-browser-build" content="${next}"></head><body></body>`,
				),
				isStale: () => false,
				viewTransitionsEnabled: false,
				onReloadRequested: reload,
				swap,
			});

			expect(result).toBe(swaps ? 'committed' : 'reload-requested');
			expect(swap).toHaveBeenCalledTimes(swaps ? 1 : 0);
			expect(reload).toHaveBeenCalledTimes(swaps ? 0 : 1);
			if (swaps) await pageLoaded;
		},
	);
	it('requests a document load for a link into another browser build before dispatching before-swap', async () => {
		document.head.innerHTML = '<meta name="eco-browser-build" content="first-build">';
		const reload = vi.fn();
		const beforeSwap = vi.fn();
		const swap = vi.fn();
		document.addEventListener(ECO_NAVIGATION_LIFECYCLE_EVENTS.BEFORE_SWAP, beforeSwap);

		try {
			const result = await commitNavigationPage({
				url: new URL('https://example.test/next'),
				direction: 'forward',
				newDocument: parseDocument('<head><meta name="eco-browser-build" content="second-build"></head>'),
				isStale: () => false,
				viewTransitionsEnabled: false,
				onReloadRequested: reload,
				swap,
			});

			expect(result).toBe('reload-requested');
			expect(reload).toHaveBeenCalledOnce();
			expect(beforeSwap).not.toHaveBeenCalled();
			expect(swap).not.toHaveBeenCalled();
		} finally {
			document.removeEventListener(ECO_NAVIGATION_LIFECYCLE_EVENTS.BEFORE_SWAP, beforeSwap);
		}
	});
	it('requests a full navigation if a staged stylesheet disappears before the swap', async () => {
		const reload = vi.fn();
		const swap = vi.fn();
		const history = vi.fn();
		duringCapture(() => document.head.querySelector('link')?.remove());
		const result = await commitNavigationPage({
			url: new URL('https://example.test/next'),
			direction: 'forward',
			newDocument: parseDocument(
				`<head><link rel="stylesheet" href="/packages/core/src/router/client/navigation-head.fixture.css"></head>${NAMED_TRANSITION_BODY}`,
			),
			isStale: () => false,
			viewTransitionsEnabled: true,
			beforeCommit: history,
			onReloadRequested: reload,
			swap,
		});
		expect(result).toBe('reload-requested');
		expect(reload).toHaveBeenCalledOnce();
		expect(history).not.toHaveBeenCalled();
		expect(swap).not.toHaveBeenCalled();
	});
	it('requests a full navigation before swapping when persisted stylesheets would change order', async () => {
		document.head.innerHTML =
			'<link rel="stylesheet" href="/a.css" data-eco-persist><link rel="stylesheet" href="/b.css">';
		const original = document.head.querySelector('link');
		const reload = vi.fn();
		const swap = vi.fn();
		const result = await commitNavigationPage({
			url: new URL('https://example.test/next'),
			direction: 'forward',
			newDocument: parseDocument(
				'<head><link rel="stylesheet" href="/b.css"><link rel="stylesheet" href="/a.css" data-eco-persist></head>',
			),
			isStale: () => false,
			viewTransitionsEnabled: false,
			onReloadRequested: reload,
			swap,
		});
		expect(result).toBe('reload-requested');
		expect(reload).toHaveBeenCalledOnce();
		expect(swap).not.toHaveBeenCalled();
		expect(document.head.querySelector('link')).toBe(original);
	});
	it('runs shared document work around the router-provided swap', async () => {
		document.head.innerHTML = '<title>Current</title>';
		document.body.innerHTML = '<main>Current page</main>';
		const beforeSwap = vi.fn();
		const afterSwap = vi.fn();
		const pageLoad = vi.fn();
		const order: string[] = [];
		document.addEventListener(ECO_NAVIGATION_LIFECYCLE_EVENTS.BEFORE_SWAP, beforeSwap);
		document.addEventListener(ECO_NAVIGATION_LIFECYCLE_EVENTS.AFTER_SWAP, afterSwap);
		document.addEventListener(ECO_NAVIGATION_LIFECYCLE_EVENTS.PAGE_LOAD, pageLoad);

		try {
			const result = await commitNavigationPage({
				url: new URL('https://example.test/next'),
				direction: 'forward',
				newDocument: parseDocument(
					'<html><head><title>Next</title><script id="next-script">window.__next_script_runs__=1</script></head><body><main>Next page</main></body></html>',
				),
				isStale: () => false,
				viewTransitionsEnabled: false,
				beforeCommit: () => {
					order.push('history');
				},
				releaseOutgoingPage: () => {
					order.push('release');
					expect(document.title).toBe('Current');
				},
				swap: () => {
					order.push('swap');
					document.body.innerHTML = '<main>Next page</main>';
				},
				onSwapped: () => {
					order.push('owner');
				},
				afterSwap: () => {
					order.push('scroll');
					expect(document.head.querySelector('#next-script')).not.toBeNull();
				},
				afterLifecycle: () => {
					order.push('after-lifecycle');
				},
			});

			expect(result).toBe('committed');
			expect(order).toEqual(['history', 'release', 'swap', 'owner', 'scroll', 'after-lifecycle']);
			expect(document.title).toBe('Next');
			expect(document.body.textContent).toContain('Next page');
			expect(beforeSwap).toHaveBeenCalledOnce();
			expect(afterSwap).toHaveBeenCalledOnce();
			await vi.waitFor(() => expect(pageLoad).toHaveBeenCalledOnce());
		} finally {
			document.removeEventListener(ECO_NAVIGATION_LIFECYCLE_EVENTS.BEFORE_SWAP, beforeSwap);
			document.removeEventListener(ECO_NAVIGATION_LIFECYCLE_EVENTS.AFTER_SWAP, afterSwap);
			document.removeEventListener(ECO_NAVIGATION_LIFECYCLE_EVENTS.PAGE_LOAD, pageLoad);
		}
	});

	it('puts back a stylesheet of the next page that the release of the outgoing page removes', async () => {
		const href = new URL('/shared.css', window.location.href).href;
		document.head.innerHTML = `<link rel="stylesheet" href="${href}">`;
		document.body.innerHTML = '<main>Current page</main>';
		const reload = vi.fn();

		const result = await commitNavigationPage({
			url: new URL('https://example.test/next'),
			direction: 'forward',
			newDocument: parseDocument(
				`<html><head><link rel="stylesheet" href="${href}"></head><body><main>Next page</main></body></html>`,
			),
			isStale: () => false,
			viewTransitionsEnabled: false,
			onReloadRequested: reload,
			releaseOutgoingPage: () => {
				document.head.querySelector('link')!.remove();
				document.body.replaceChildren();
			},
			swap: () => {
				document.body.innerHTML = '<main>Next page</main>';
			},
		});

		expect(result).toBe('committed');
		expect(reload).not.toHaveBeenCalled();
		expect(document.body.textContent).toBe('Next page');
		expect(document.head.querySelector<HTMLLinkElement>('link[rel="stylesheet"]')?.href).toBe(href);
	});
	it('does not release the outgoing page when the navigation goes stale while the browser captures it', async () => {
		let stale = false;
		duringCapture(() => {
			stale = true;
		});
		const releaseOutgoingPage = vi.fn();
		const swap = vi.fn();

		const result = await commitNavigationPage({
			url: new URL('https://example.test/next'),
			direction: 'forward',
			newDocument: parseDocument(NAMED_TRANSITION_BODY),
			isStale: () => stale,
			viewTransitionsEnabled: true,
			releaseOutgoingPage,
			swap,
		});

		expect(result).toBe('stale');
		expect(releaseOutgoingPage).not.toHaveBeenCalled();
		expect(swap).not.toHaveBeenCalled();
	});

	it('runs the body scripts that wait on a head script after the navigation completes', async () => {
		document.head.innerHTML = '<title>Current</title>';
		document.body.innerHTML = '<main>Current page</main>';
		let completed = false;
		const win = window as unknown as Record<string, unknown>;

		try {
			await commitNavigationPage({
				url: new URL('https://example.test/next'),
				direction: 'forward',
				newDocument: parseDocument(
					'<html><head><title>Next</title><script src="data:text/javascript,window.__head_first__=1"></script></head><body><main>Next page</main><script>window.__body_saw_head__=window.__head_first__</script></body></html>',
				),
				isStale: () => completed,
				viewTransitionsEnabled: false,
				swap: () => {
					document.body.innerHTML =
						'<main>Next page</main><script>window.__body_saw_head__=window.__head_first__</script>';
				},
			});
			completed = true;

			await vi.waitFor(() => expect(win.__body_saw_head__).toBe(1));
		} finally {
			delete win.__head_first__;
			delete win.__body_saw_head__;
		}
	});

	it('does not prepare or swap a page after a before-swap listener requests reload', async () => {
		document.title = 'Current';
		const reloadRequested = vi.fn();
		const swap = vi.fn();
		const handleBeforeSwap = (event: Event) => {
			(event as CustomEvent).detail.reload();
		};
		document.addEventListener(ECO_NAVIGATION_LIFECYCLE_EVENTS.BEFORE_SWAP, handleBeforeSwap);

		try {
			const result = await commitNavigationPage({
				url: new URL('https://example.test/reload'),
				direction: 'forward',
				newDocument: parseDocument('<html><head><title>Next</title></head><body></body></html>'),
				isStale: () => false,
				viewTransitionsEnabled: false,
				onReloadRequested: reloadRequested,
				swap,
			});

			expect(result).toBe('reload-requested');
			expect(reloadRequested).toHaveBeenCalledOnce();
			expect(swap).not.toHaveBeenCalled();
			expect(document.title).toBe('Current');
		} finally {
			document.removeEventListener(ECO_NAVIGATION_LIFECYCLE_EVENTS.BEFORE_SWAP, handleBeforeSwap);
		}
	});
});
