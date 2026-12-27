import { afterAll, expect, it, vi } from 'vitest';
import { getEcoNavigationRuntime, setActivePageModule } from '../../client.ts';
import { isHmrConnected } from '../../dev-client.ts';
import { BUILD_ERROR_OVERLAY_ID } from './build-error-overlay.ts';
import { registerHmrHandler } from './hmr-handler-registry.ts';
import { getHmrUpdateBatch } from './hmr-update-batch.ts';
import { ECO_HMR_HREF_ATTRIBUTE, ECO_HMR_INLINE_ATTRIBUTE } from '../../client/navigation-attributes.ts';
import { FakeSocket } from './fake-socket.test-helpers.ts';
import { recoverRefusedImport } from './refused-import.ts';
import { DEV_CONFIRM_EVENT, DEV_RECOVER_EVENT, DEV_RELOAD_EVENT } from '../dev-recovery-script.ts';
import { DEV_BUILD_URL_PARAM, DEV_BUILD_VERSION_URL } from '../dev-recovery-events.ts';

afterAll(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

it('connects with the vendor graph version the page was rendered at', async () => {
	vi.spyOn(console, 'log').mockImplementation(() => undefined);
	vi.stubGlobal('WebSocket', FakeSocket);
	const meta = document.createElement('meta');
	meta.name = 'eco-browser-build';
	meta.content = 'a1b2.3';
	document.head.append(meta);
	await import('./hmr-runtime.ts');

	const url = new URL(FakeSocket.instances[0]!.url);
	expect(url.pathname).toBe('/_hmr');
	expect(url.searchParams.get('browserBuild')).toBe('a1b2.3');
});

it('publishes the socket connection state without a window flag', async () => {
	vi.spyOn(console, 'log').mockImplementation(() => undefined);
	vi.stubGlobal('WebSocket', FakeSocket);
	await import('./hmr-runtime.ts');
	const socket = FakeSocket.instances[0]!;
	vi.useFakeTimers();
	try {
		expect(isHmrConnected()).toBe(false);
		socket.emit('open');
		expect(isHmrConnected()).toBe(true);
		expect(window).not.toHaveProperty('__ECO_HMR_CONNECTED__');
		socket.emit('close');
		expect(isHmrConnected()).toBe(false);
		expect(window).not.toHaveProperty('__ECO_HMR_CONNECTED__');
	} finally {
		vi.useRealTimers();
	}
});

it('lets the navigation owner take the Page module from the document it fetches, on a layout update and on an update of the active Page', async () => {
	vi.stubGlobal('WebSocket', FakeSocket);
	await import('./hmr-runtime.ts');
	const navigation = getEcoNavigationRuntime();
	const reloadCurrentPage = vi.fn(async () => true);
	const unregister = navigation.register({ owner: 'react-router', reloadCurrentPage });
	navigation.claimOwnership('react-router');
	setActivePageModule('/assets/__eco_dev__/page.js?v=3&g=a1b2.3');
	const socket = FakeSocket.instances[0]!;
	try {
		socket.receive({ type: 'layout-update' });
		await vi.waitFor(() => expect(reloadCurrentPage).toHaveBeenNthCalledWith(1, { clearCache: true }));
		socket.receive({
			type: 'update',
			path: '/assets/__eco_dev__/page.js',
			moduleUrl: '/assets/__eco_dev__/page.js?v=5',
			timestamp: 5,
		});
		await vi.waitFor(() => expect(reloadCurrentPage).toHaveBeenNthCalledWith(2, { clearCache: false }));
		socket.receive({ type: 'layout-update', documentChanged: true });
		await vi.waitFor(() =>
			expect(reloadCurrentPage).toHaveBeenNthCalledWith(3, { clearCache: true, documentChanged: true }),
		);
	} finally {
		setActivePageModule(undefined);
		unregister();
	}
});

it('imports the module URL the server issued with the vendor graph version of the document', async () => {
	vi.spyOn(console, 'log').mockImplementation(() => undefined);
	vi.stubGlobal('WebSocket', FakeSocket);
	await import('./hmr-runtime.ts');
	const socket = FakeSocket.instances[0]!;
	const handler = vi.fn(async () => undefined);
	const unregister = registerHmrHandler('/assets/__eco_dev__/widget.js?v=1&g=a1b2.3', handler);

	socket.receive({
		type: 'update',
		path: '/assets/__eco_dev__/widget.js',
		moduleUrl: '/assets/__eco_dev__/widget.js?v=9&eco-variant=react-boundary',
		timestamp: 5,
	});

	await vi.waitFor(() =>
		expect(handler).toHaveBeenCalledWith('/assets/__eco_dev__/widget.js?v=9&eco-variant=react-boundary&g=a1b2.3'),
	);
	unregister();
});

async function connectWithBuild(held: string, served: string) {
	vi.spyOn(console, 'log').mockImplementation(() => undefined);
	vi.stubGlobal('WebSocket', FakeSocket);
	const meta = document.createElement('meta');
	meta.name = 'eco-browser-build';
	meta.content = held;
	document.head.append(meta);
	const fetchBuild = vi.fn(async () => new Response(`${served}\n`));
	vi.stubGlobal('fetch', fetchBuild);
	const confirmed = vi.fn();
	window.addEventListener(DEV_CONFIRM_EVENT, confirmed);
	await import('./hmr-runtime.ts');
	FakeSocket.instances[0]!.emit('open');
	await vi.waitFor(() => expect(fetchBuild).toHaveBeenCalled());
	await new Promise((resolve) => setTimeout(resolve, 20));
	window.removeEventListener(DEV_CONFIRM_EVENT, confirmed);
	return confirmed;
}

it('tells the recovery script the version of the document is confirmed once the server names it', async () => {
	const confirmed = await connectWithBuild('a1b2.3', 'a1b2.3');

	expect(confirmed).toHaveBeenCalledTimes(1);
});

it('does not confirm the version of the document while the server holds another one', async () => {
	const confirmed = await connectWithBuild('a1b2.3', 'a1b2.4');

	expect(confirmed).not.toHaveBeenCalled();
});

it('asks the recovery script, which counts the reload, when a hot update cannot be applied and no navigation owner reloads the page', async () => {
	vi.spyOn(console, 'log').mockImplementation(() => undefined);
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	vi.stubGlobal('WebSocket', FakeSocket);
	const recover = vi.fn();
	window.addEventListener(DEV_RECOVER_EVENT, recover);
	await import('./hmr-runtime.ts');

	FakeSocket.instances[0]!.receive({ type: 'layout-update', path: '/src/layouts/base.tsx' });

	await vi.waitFor(() => expect(recover).toHaveBeenCalledTimes(1));
	window.removeEventListener(DEV_RECOVER_EVENT, recover);
});

it('reloads without counting it when the document around the page changed and no navigation owner takes it', async () => {
	vi.spyOn(console, 'log').mockImplementation(() => undefined);
	vi.stubGlobal('WebSocket', FakeSocket);
	const reload = vi.fn();
	const recover = vi.fn();
	window.addEventListener(DEV_RELOAD_EVENT, reload);
	window.addEventListener(DEV_RECOVER_EVENT, recover);
	await import('./hmr-runtime.ts');

	FakeSocket.instances[0]!.receive({
		type: 'layout-update',
		path: '/src/includes/html.tsx',
		documentChanged: true,
	});

	await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
	expect(recover).not.toHaveBeenCalled();
	window.removeEventListener(DEV_RELOAD_EVENT, reload);
	window.removeEventListener(DEV_RECOVER_EVENT, recover);
});

it.each(['outdated-build', 'missed-change'])(
	'asks the recovery script, which counts the reload, when the server gives %s as the reason',
	async (reason) => {
		vi.stubGlobal('WebSocket', FakeSocket);
		const recover = vi.fn();
		window.addEventListener(DEV_RECOVER_EVENT, recover);
		await import('./hmr-runtime.ts');

		FakeSocket.instances[0]!.receive({ type: 'reload', reason });

		await vi.waitFor(() => expect(recover).toHaveBeenCalledTimes(1));
		window.removeEventListener(DEV_RECOVER_EVENT, recover);
	},
);

it('asks the recovery script, which waits for the dev server to answer, for a reload the server asks for on purpose', async () => {
	vi.stubGlobal('WebSocket', FakeSocket);
	const reload = vi.fn();
	const recover = vi.fn();
	window.addEventListener(DEV_RELOAD_EVENT, reload);
	window.addEventListener(DEV_RECOVER_EVENT, recover);
	await import('./hmr-runtime.ts');

	FakeSocket.instances[0]!.receive({ type: 'reload' });

	await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
	expect(recover).not.toHaveBeenCalled();
	window.removeEventListener(DEV_RELOAD_EVENT, reload);
	window.removeEventListener(DEV_RECOVER_EVENT, recover);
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
	const unregister = registerHmrHandler('/@eco/dev/widget.js', handler);

	socket.receive({ type: 'update', path: '/@eco/dev/widget.js', timestamp: 1 });
	socket.receive({ type: 'error', message: 'syntax error in other.ts' });

	await vi.waitFor(() => expect(handler).toHaveBeenCalled());
	await vi.waitFor(() =>
		expect(document.getElementById(BUILD_ERROR_OVERLAY_ID)?.textContent).toContain('syntax error in other.ts'),
	);

	socket.receive({ type: 'css-update', path: '/assets/missing.css' });
	await vi.waitFor(() => expect(document.getElementById(BUILD_ERROR_OVERLAY_ID)).toBeNull());
	unregister();
});

it('keeps every error until an event of another kind, and errors-changed only clears them', async () => {
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	vi.spyOn(console, 'log').mockImplementation(() => undefined);
	vi.stubGlobal('WebSocket', FakeSocket);
	await import('./hmr-runtime.ts');
	const socket = FakeSocket.instances[0]!;
	const shown = () => document.getElementById(BUILD_ERROR_OVERLAY_ID)?.textContent ?? '';

	socket.receive({ type: 'error', message: 'first error in a.ts', batch: 11 });
	socket.receive({ type: 'error', message: 'error in b.ts', batch: 11 });
	await vi.waitFor(() => expect(shown()).toContain('error in b.ts'));

	socket.receive({ type: 'error', message: 'error in c.ts', batch: 12 });
	await vi.waitFor(() => expect(shown()).toContain('error in c.ts'));
	expect(shown()).toContain('first error in a.ts');

	socket.receive({ type: 'errors-changed', batch: 12 });
	socket.receive({ type: 'error', message: 'second error in a.ts', batch: 12 });
	await vi.waitFor(() => expect(shown()).toContain('second error in a.ts'));
	expect(shown()).not.toContain('first error in a.ts');
	expect(shown()).not.toContain('error in b.ts');

	socket.receive({ type: 'errors-changed' });
	await vi.waitFor(() => expect(document.getElementById(BUILD_ERROR_OVERLAY_ID)).toBeNull());
});

it('forgets the errors it shows when it reconnects, since the server sends those that still stand', async () => {
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	vi.spyOn(console, 'log').mockImplementation(() => undefined);
	vi.stubGlobal('WebSocket', FakeSocket);
	await import('./hmr-runtime.ts');
	const socket = FakeSocket.instances[0]!;
	const shown = () => document.getElementById(BUILD_ERROR_OVERLAY_ID)?.textContent ?? '';
	vi.useFakeTimers();
	try {
		socket.emit('open');
		socket.receive({ type: 'error', message: 'fixed while away' });
		socket.receive({ type: 'error', message: 'still broken' });
		expect(shown()).toContain('fixed while away');

		socket.emit('close');
		socket.emit('open');
		socket.receive({ type: 'error', message: 'still broken' });

		expect(shown()).toContain('still broken');
		expect(shown()).not.toContain('fixed while away');
		socket.receive({ type: 'errors-changed' });
	} finally {
		vi.useRealTimers();
	}
});

it('applies the fallback events of an update the module declines', async () => {
	vi.spyOn(console, 'log').mockImplementation(() => undefined);
	vi.stubGlobal('WebSocket', FakeSocket);
	await import('./hmr-runtime.ts');
	const socket = FakeSocket.instances[0]!;
	const pageHandler = vi.fn(async () => undefined);
	const unregisterComponent = registerHmrHandler('/@eco/dev/clicker.js', () => false);
	const unregisterPage = registerHmrHandler('/assets/__eco_dev__/page.js', pageHandler);

	try {
		socket.receive({
			type: 'update',
			path: '/@eco/dev/clicker.js',
			timestamp: 2,
			fallback: [{ type: 'update', path: '/assets/__eco_dev__/page.js', timestamp: 2 }],
		});

		await vi.waitFor(() => expect(pageHandler).toHaveBeenCalledWith('/assets/__eco_dev__/page.js?t=2&g=a1b2.3'));
	} finally {
		unregisterComponent();
		unregisterPage();
	}
});

it('keeps an error sent while an update waits for its handler when the fallback of that update runs', async () => {
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	vi.spyOn(console, 'log').mockImplementation(() => undefined);
	vi.stubGlobal('WebSocket', FakeSocket);
	await import('./hmr-runtime.ts');
	const socket = FakeSocket.instances[0]!;
	const shown = () => document.getElementById(BUILD_ERROR_OVERLAY_ID)?.textContent ?? '';
	const declining = Promise.withResolvers<boolean>();
	const pageHandler = vi.fn(async () => undefined);
	const unregisterComponent = registerHmrHandler('/@eco/dev/slow.js', () => declining.promise);
	const unregisterPage = registerHmrHandler('/assets/__eco_dev__/page.js', pageHandler);
	const batch = getHmrUpdateBatch() + 1;

	try {
		socket.receive({
			type: 'update',
			path: '/@eco/dev/slow.js',
			timestamp: 2,
			batch,
			fallback: [{ type: 'update', path: '/assets/__eco_dev__/page.js', timestamp: 2 }],
		});
		socket.receive({ type: 'error', message: 'error in broken.ts', batch });
		await vi.waitFor(() => expect(shown()).toContain('error in broken.ts'));
		declining.resolve(false);

		await vi.waitFor(() => expect(pageHandler).toHaveBeenCalled());
		expect(shown()).toContain('error in broken.ts');
	} finally {
		unregisterComponent();
		unregisterPage();
		socket.receive({ type: 'css-update', path: '/assets/missing.css' });
	}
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

it('marks a stylesheet it refreshes with the href the server rendered, however often it refreshes it', async () => {
	vi.spyOn(console, 'log').mockImplementation(() => undefined);
	vi.stubGlobal('WebSocket', FakeSocket);
	await import('./hmr-runtime.ts');
	const socket = FakeSocket.instances[0]!;
	const href = '/packages/core/src/router/client/navigation-head.fixture.css';
	const link = document.createElement('link');
	link.rel = 'stylesheet';
	link.setAttribute('href', href);
	document.head.append(link);

	try {
		socket.receive({ type: 'css-update', path: href });
		socket.receive({ type: 'css-update', path: href });

		expect(new URL(link.href).searchParams.has('t')).toBe(true);
		expect(link.getAttribute(ECO_HMR_HREF_ATTRIBUTE)).toBe(href);
	} finally {
		link.remove();
	}
});

it('replaces an inline stylesheet by a link to its source once that has loaded, with one link for two edits', async () => {
	vi.spyOn(console, 'log').mockImplementation(() => undefined);
	vi.stubGlobal('WebSocket', FakeSocket);
	await import('./hmr-runtime.ts');
	const socket = FakeSocket.instances[0]!;
	const href = '/packages/core/src/router/client/navigation-head.fixture.css';
	const style = document.createElement('style');
	style.setAttribute(ECO_HMR_HREF_ATTRIBUTE, href);
	style.setAttribute('media', 'all');
	style.setAttribute('nonce', 'abc');
	const other = document.createElement('style');
	other.setAttribute(ECO_HMR_HREF_ATTRIBUTE, '/assets/other.css');
	document.head.append(style, other);
	const links = () => document.querySelectorAll<HTMLLinkElement>(`link[${ECO_HMR_HREF_ATTRIBUTE}="${href}"]`);

	try {
		socket.receive({ type: 'css-update', path: href });
		socket.receive({ type: 'css-update', path: href });

		expect(style.isConnected).toBe(true);
		expect(links()).toHaveLength(1);
		const [link] = links();
		expect(style.nextElementSibling).toBe(link);
		expect(link).toMatchObject({ rel: 'stylesheet', media: 'all', nonce: 'abc' });
		await vi.waitFor(() => expect(style.isConnected).toBe(false));
		expect(link!.sheet).not.toBeNull();
		expect(link!.hasAttribute(ECO_HMR_INLINE_ATTRIBUTE)).toBe(true);
		expect(other.isConnected).toBe(true);
	} finally {
		for (const element of [style, other, ...links()]) element.remove();
	}
});

it('records the batch of an update before it runs the update', async () => {
	vi.spyOn(console, 'log').mockImplementation(() => undefined);
	vi.stubGlobal('WebSocket', FakeSocket);
	await import('./hmr-runtime.ts');
	const socket = FakeSocket.instances[0]!;
	const batchesSeen: number[] = [];
	const unregister = registerHmrHandler('/@eco/dev/batched.js', () => {
		batchesSeen.push(getHmrUpdateBatch());
	});

	try {
		socket.receive({ type: 'update', path: '/@eco/dev/batched.js', timestamp: 3, batch: 41 });
		socket.receive({ type: 'update', path: '/@eco/dev/batched.js', timestamp: 4, batch: 42 });

		await vi.waitFor(() => expect(batchesSeen).toHaveLength(2));
		expect(getHmrUpdateBatch()).toBe(42);
	} finally {
		unregister();
	}
});

it('asks the page to reload through the recovery script when the server says a versioned import that failed is outdated', async () => {
	const recover = vi.fn();
	window.addEventListener(DEV_RECOVER_EVENT, recover);
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => new Response('Outdated Module Version', { status: 409 })),
	);

	expect(await recoverRefusedImport('/assets/__eco_dev__/page.js?v=3&g=a1b2.3')).toBe(true);

	expect(recover).toHaveBeenCalledTimes(1);
	window.removeEventListener(DEV_RECOVER_EVENT, recover);
});

it('leaves a failed import alone when its URL is current or names no graph version, and never requests the module again', async () => {
	const recover = vi.fn();
	window.addEventListener(DEV_RECOVER_EVENT, recover);
	const fetchAnswer = vi.fn(async (_url: string) => new Response('a1b2.3', { status: 200 }));
	vi.stubGlobal('fetch', fetchAnswer);

	expect(await recoverRefusedImport('/assets/__eco_dev__/page.js?v=3&g=a1b2.3')).toBe(false);
	expect(await recoverRefusedImport('/assets/page.js')).toBe(false);

	expect(fetchAnswer).toHaveBeenCalledTimes(1);
	const asked = new URL(fetchAnswer.mock.calls[0]![0], location.href);
	expect(asked.pathname).toBe(DEV_BUILD_VERSION_URL);
	expect(asked.searchParams.get(DEV_BUILD_URL_PARAM)).toBe(
		new URL('/assets/__eco_dev__/page.js?v=3&g=a1b2.3', location.href).href,
	);
	expect(recover).not.toHaveBeenCalled();
	window.removeEventListener(DEV_RECOVER_EVENT, recover);
});
