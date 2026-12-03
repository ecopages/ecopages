import { afterAll, expect, it, vi } from 'vitest';
import { BUILD_ERROR_OVERLAY_ID } from './build-error-overlay.ts';

class FakeSocket {
	static readonly instances: FakeSocket[] = [];
	private readonly listeners = new Map<string, (event: { data?: string }) => unknown>();

	readonly url: string;

	constructor(url: string) {
		this.url = url;
		FakeSocket.instances.push(this);
	}

	addEventListener(type: string, listener: (event: { data?: string }) => unknown): void {
		this.listeners.set(type, listener);
	}

	receive(payload: object): void {
		this.listeners.get('message')?.({ data: JSON.stringify(payload) });
	}
}

afterAll(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

it('connects with the vendor graph version the page was rendered at', async () => {
	vi.spyOn(console, 'log').mockImplementation(() => undefined);
	vi.stubGlobal('WebSocket', FakeSocket);
	const meta = document.createElement('meta');
	meta.name = 'eco-vendor-graph';
	meta.content = 'a1b2.3';
	document.head.append(meta);
	await import('./hmr-runtime.ts');

	const url = new URL(FakeSocket.instances[0]!.url);
	expect(url.pathname).toBe('/_hmr');
	expect(url.searchParams.get('vendorGraph')).toBe('a1b2.3');
});

it('shows an HMR error in the page and removes it on the next update', async () => {
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	vi.spyOn(console, 'log').mockImplementation(() => undefined);
	vi.stubGlobal('WebSocket', FakeSocket);
	await import('./hmr-runtime.ts');
	const socket = FakeSocket.instances[0]!;

	socket.receive({ type: 'error', message: 'syntax error in widget.ts' });
	await vi.waitFor(() =>
		expect(document.getElementById(BUILD_ERROR_OVERLAY_ID)?.textContent).toContain('syntax error in widget.ts'),
	);

	socket.receive({ type: 'css-update', path: '/assets/missing.css' });
	await vi.waitFor(() => expect(document.getElementById(BUILD_ERROR_OVERLAY_ID)).toBeNull());
});

it('keeps an HMR error visible when it follows an update in the same batch', async () => {
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	vi.spyOn(console, 'log').mockImplementation(() => undefined);
	vi.stubGlobal('WebSocket', FakeSocket);
	await import('./hmr-runtime.ts');
	const socket = FakeSocket.instances[0]!;
	const handler = vi.fn(async () => undefined);
	(window as Window & { __ECO_PAGES__?: unknown }).__ECO_PAGES__ = {
		hmrHandlers: { '/@eco/dev/widget.js': handler },
	};

	socket.receive({ type: 'update', path: '/@eco/dev/widget.js', timestamp: 1 });
	socket.receive({ type: 'error', message: 'syntax error in other.ts' });

	await vi.waitFor(() => expect(handler).toHaveBeenCalled());
	await vi.waitFor(() =>
		expect(document.getElementById(BUILD_ERROR_OVERLAY_ID)?.textContent).toContain('syntax error in other.ts'),
	);

	socket.receive({ type: 'css-update', path: '/assets/missing.css' });
	await vi.waitFor(() => expect(document.getElementById(BUILD_ERROR_OVERLAY_ID)).toBeNull());
	delete (window as Window & { __ECO_PAGES__?: unknown }).__ECO_PAGES__;
});

it('refreshes only the stylesheet link at the href a css-update names', async () => {
	vi.spyOn(console, 'log').mockImplementation(() => undefined);
	vi.stubGlobal('WebSocket', FakeSocket);
	await import('./hmr-runtime.ts');
	const socket = FakeSocket.instances[0]!;
	const links = ['/assets/a/my style.css', '/assets/b/my style.css'].map((href) => {
		const link = document.createElement('link');
		link.rel = 'stylesheet';
		link.href = href;
		document.head.append(link);
		return link;
	});

	try {
		socket.receive({ type: 'css-update', path: '/assets/a/my style.css' });

		await vi.waitFor(() => expect(new URL(links[0]!.href).searchParams.has('t')).toBe(true));
		expect(links[1]!.getAttribute('href')).toBe('/assets/b/my style.css');
	} finally {
		for (const link of links) link.remove();
	}
});
