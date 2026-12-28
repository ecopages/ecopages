import { describe, expect, it, vi } from 'vitest';
import { createEcoNavigationRuntime, getEcoNavigationRuntime } from './navigation-coordinator.ts';

describe('getEcoNavigationRuntime', () => {
	it('returns a coordinator on a server whose DOM defines a window that takes no listeners', async () => {
		vi.stubGlobal('window', {});
		vi.resetModules();
		const { getEcoNavigationRuntime: getServerRuntime } = await import('./navigation-coordinator.ts');

		expect(getServerRuntime().getOwnerState().owner).toBe('none');
	});

	it('shares one coordinator across calls without adding a window property', () => {
		const browserWindow = new EventTarget();
		vi.stubGlobal('window', browserWindow);
		const properties = Object.getOwnPropertyNames(browserWindow);

		expect(getEcoNavigationRuntime()).toBe(getEcoNavigationRuntime());
		expect(Object.getOwnPropertyNames(browserWindow)).toEqual(properties);
		expect(getEcoNavigationRuntime.length).toBe(0);
	});
});

describe('navigation coordinator', () => {
	it('asks registered and later runtimes once to preserve reload state', () => {
		const runtime = createEcoNavigationRuntime();
		const early = vi.fn();
		const late = vi.fn();
		runtime.register({ owner: 'browser-router', enableReloadStatePreservation: early });

		runtime.enableReloadStatePreservation();
		runtime.enableReloadStatePreservation();
		runtime.register({ owner: 'react-router', enableReloadStatePreservation: late });

		expect(early).toHaveBeenCalledTimes(1);
		expect(late).toHaveBeenCalledTimes(1);
	});

	it('tracks explicit ownership claims', () => {
		const runtime = createEcoNavigationRuntime();

		runtime.claimOwnership('react-router');

		expect(runtime.getOwnerState()).toEqual({
			owner: 'react-router',
			canHandleSpaNavigation: false,
			persistAttribute: 'data-eco-persist',
		});
	});

	it('shares one navigation transaction sequence across runtimes', () => {
		const runtime = createEcoNavigationRuntime();

		const first = runtime.beginNavigationTransaction();
		expect(runtime.hasPendingNavigationTransaction()).toBe(true);
		expect(first.isCurrent()).toBe(true);
		expect(first.signal.aborted).toBe(false);

		const second = runtime.beginNavigationTransaction();

		expect(first.isCurrent()).toBe(false);
		expect(first.signal.aborted).toBe(true);
		expect(second.isCurrent()).toBe(true);
		expect(second.signal.aborted).toBe(false);
		second.complete();
		expect(runtime.hasPendingNavigationTransaction()).toBe(false);
	});

	it('cancels only the current navigation transaction', () => {
		const runtime = createEcoNavigationRuntime();

		const first = runtime.beginNavigationTransaction();
		const second = runtime.beginNavigationTransaction();

		first.cancel();
		expect(second.isCurrent()).toBe(true);
		expect(second.signal.aborted).toBe(false);

		second.cancel();
		expect(second.isCurrent()).toBe(false);
		expect(second.signal.aborted).toBe(true);
		expect(runtime.hasPendingNavigationTransaction()).toBe(false);
	});

	it('adopts ownership from the rendered document marker', () => {
		const runtime = createEcoNavigationRuntime();
		const documentLike = {
			documentElement: {
				getAttribute: vi.fn(() => 'custom-router'),
			},
		} as unknown as Document;

		expect(runtime.adoptDocumentOwner(documentLike, 'browser-router')).toBe('custom-router');
		expect(runtime.getOwnerState().owner).toBe('custom-router');
	});

	it('delegates navigation to another registered runtime when the source cannot handle it', async () => {
		const runtime = createEcoNavigationRuntime();
		const navigateSpy = vi.fn(async () => true);

		runtime.register({ owner: 'browser-router', navigate: navigateSpy });
		runtime.register({ owner: 'react-router', navigate: vi.fn(async () => true) });
		runtime.claimOwnership('react-router');

		const handled = await runtime.requestNavigation({
			href: '/docs',
			direction: 'forward',
			source: 'react-router',
		});

		expect(handled).toBe(true);
		expect(navigateSpy).toHaveBeenCalledWith({
			href: '/docs',
			direction: 'forward',
			source: 'react-router',
		});
	});

	it('delegates a fetched document handoff to the targeted runtime without forcing source cleanup first', async () => {
		const runtime = createEcoNavigationRuntime();
		const cleanupSpy = vi.fn(async () => undefined);
		const handoffSpy = vi.fn(async () => true);
		const documentLike = {
			documentElement: {
				getAttribute: vi.fn(() => null),
			},
		} as unknown as Document;

		runtime.register({ owner: 'react-router', cleanupBeforeHandoff: cleanupSpy });
		runtime.register({ owner: 'browser-router', handoffNavigation: handoffSpy });
		runtime.claimOwnership('react-router');

		const handled = await runtime.requestHandoff({
			href: '/docs',
			finalHref: '/docs',
			direction: 'forward',
			source: 'react-router',
			targetOwner: 'browser-router',
			document: documentLike,
		});

		expect(handled).toBe(true);
		expect(cleanupSpy).not.toHaveBeenCalled();
		expect(handoffSpy).toHaveBeenCalledWith({
			href: '/docs',
			finalHref: '/docs',
			direction: 'forward',
			source: 'react-router',
			targetOwner: 'browser-router',
			document: documentLike,
		});
	});

	it.each([
		['another owner', 'solid-router', true],
		['itself', 'browser-router', false],
	])('hands a document whose runtime is not on the page from %s to browser-router', async (_, source, expected) => {
		const runtime = createEcoNavigationRuntime();
		const handoffSpy = vi.fn(async () => true);
		runtime.register({ owner: 'browser-router', handoffNavigation: handoffSpy });

		const handled = await runtime.requestHandoff({
			href: '/docs',
			finalHref: '/docs',
			direction: 'forward',
			source,
			targetOwner: 'react-router',
			document: {} as Document,
		});

		expect(handled).toBe(expected);
		expect(handoffSpy).toHaveBeenCalledTimes(expected ? 1 : 0);
	});

	it('ignores stale handoff requests before cleaning up the active owner', async () => {
		const runtime = createEcoNavigationRuntime();
		const cleanupSpy = vi.fn(async () => undefined);
		const handoffSpy = vi.fn(async () => true);
		const documentLike = {
			documentElement: {
				getAttribute: vi.fn(() => null),
			},
		} as unknown as Document;

		runtime.register({ owner: 'react-router', cleanupBeforeHandoff: cleanupSpy });
		runtime.register({ owner: 'browser-router', handoffNavigation: handoffSpy });
		runtime.claimOwnership('react-router');

		const handled = await runtime.requestHandoff({
			href: '/docs',
			finalHref: '/docs',
			direction: 'forward',
			source: 'react-router',
			targetOwner: 'browser-router',
			document: documentLike,
			isStaleSourceNavigation: () => true,
		});

		expect(handled).toBe(true);
		expect(cleanupSpy).not.toHaveBeenCalled();
		expect(handoffSpy).not.toHaveBeenCalled();
		expect(runtime.getOwnerState().owner).toBe('react-router');
	});

	it('reloads the current owner through its registration', async () => {
		const runtime = createEcoNavigationRuntime();
		const reloadSpy = vi.fn(async () => undefined);

		runtime.register({ owner: 'react-router', reloadCurrentPage: reloadSpy });
		runtime.claimOwnership('react-router');

		const handled = await runtime.reloadCurrentPage({ clearCache: true, source: 'browser-router' });

		expect(handled).toBe(true);
		expect(reloadSpy).toHaveBeenCalledWith({ clearCache: true, source: 'browser-router' });
	});

	it('reloads the current owner even when the request source matches that owner', async () => {
		const runtime = createEcoNavigationRuntime();
		const reloadSpy = vi.fn(async () => undefined);

		runtime.register({ owner: 'react-router', reloadCurrentPage: reloadSpy });
		runtime.claimOwnership('react-router');

		const handled = await runtime.reloadCurrentPage({ clearCache: false, source: 'react-router' });

		expect(handled).toBe(true);
		expect(reloadSpy).toHaveBeenCalledWith({ clearCache: false, source: 'react-router' });
	});

	it('returns false when the active owner declines the reload', async () => {
		const runtime = createEcoNavigationRuntime();
		const reloadSpy = vi.fn(async () => false);

		runtime.register({ owner: 'browser-router', reloadCurrentPage: reloadSpy });
		runtime.claimOwnership('browser-router');

		const handled = await runtime.reloadCurrentPage({ clearCache: true });

		expect(handled).toBe(false);
		expect(reloadSpy).toHaveBeenCalledWith({ clearCache: true });
	});

	it('cleans up an explicit owner via its registration', () => {
		const runtime = createEcoNavigationRuntime();
		const cleanupSpy = vi.fn();

		runtime.register({ owner: 'react-router', cleanupBeforeHandoff: cleanupSpy });
		runtime.claimOwnership('react-router');

		runtime.cleanupOwner('react-router');

		expect(cleanupSpy).toHaveBeenCalledTimes(1);
		expect(runtime.getOwnerState().owner).toBe('none');
	});
});
