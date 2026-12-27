import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { getEcoNavigationRuntime, getRegisteredRerunScript } from '@ecopages/core/client';
import { readHydrationDuration, recoverRefusedImport, registerHmrHandler } from '@ecopages/core/dev-client';
import { getActivePageModule } from '../../../../core/src/client/active-page-module.ts';
import { startGlobalInjector, stopGlobalInjector } from '../../../../core/src/client/global-injector-runtime.ts';
import { resetEcoNavigationRuntime } from '../../../../core/src/router/client/navigation-coordinator.ts';
import { getHmrUpdateBatch, recordHmrUpdateBatch } from '../../../../core/src/hmr/client/hmr-update-batch.ts';
import {
	Component,
	createElement,
	lazy,
	Suspense,
	useEffect,
	useLayoutEffect,
	use,
	useState,
	type ComponentType,
	type ElementType,
	type ReactNode,
} from 'react';
import { hydrateRoot } from 'react-dom/client';
import {
	hydrateIslandHosts,
	type IslandHydrationRuntime,
	type IslandReactRuntime,
} from './browser/island-hydration.ts';
import { createIslandHmr, updateIslandHosts } from './browser/island-hydration-hmr.ts';
import { reportReplacedLazyTriggers } from './browser/lazy-trigger-notice.ts';
import {
	bootPage,
	enablePageHmr,
	startPageHydration,
	type PageHydrateRootOptions,
	type PageHydrationOptions,
} from './browser/page-hydration.ts';
import { cleanupPageRoot, getPageRoot, getPageState, setPageRoot } from './browser/page-runtime.ts';
import type { PageData } from './page-data-reader.ts';
import { handlePageHmr } from './browser/page-hydration-hmr.ts';
import { clearPageRootFailure, hasFailedPageRoot, markPageRootFailed } from './browser/page-root-failure.ts';
import {
	getHmrHandlers,
	recordUnhandledUpdate,
	recordUpdate,
} from '../../../../core/src/hmr/client/hmr-handler-registry.ts';
import { DEV_RECOVER_EVENT } from '../../../../core/src/hmr/dev-recovery-events.ts';

/** Turns on hot updates as `@ecopages/react/page-hmr-setup` does, and returns the function that turns them off. */
function enableDevelopmentPageHmr(): () => void {
	const disable = enablePageHmr({
		handleUpdate: handlePageHmr,
		registerHandler: registerHmrHandler,
		recoverRefusedImport,
		markRootFailed: markPageRootFailed,
		clearRootFailure: clearPageRootFailure,
		reportReplacedLazyTriggers,
	});
	return () => {
		disable();
		clearPageRootFailure();
	};
}

/** The handler a Page or island registered last for `moduleUrl`. */
function hmrHandler(moduleUrl: string) {
	return getHmrHandlers(moduleUrl).at(-1);
}

type TestHydrationRuntime = {
	hydrateCalls: Array<{
		containerTag: string;
		hasRecoverableErrorHandler: boolean;
		hasUncaughtErrorHandler: boolean;
		tree: unknown;
	}>;
	renderCalls: unknown[];
	unmountCount: number;
};

type TestWindow = Window &
	typeof globalThis & {
		__ECO_REACT_HYDRATION_TEST__?: TestHydrationRuntime;
	};

/**
 * Resolves after the browser has run every task queued before the call.
 *
 * @remarks
 * For asserting that something did not happen. A message-channel round trip runs after all pending
 * promise reactions without a timer, so it cannot be mistaken for waiting out a delay.
 */
function flushTasks(): Promise<void> {
	return new Promise((resolve) => {
		const channel = new MessageChannel();
		channel.port1.onmessage = () => resolve();
		channel.port2.postMessage(null);
	});
}

/** Replaces the document's page data script; without a `moduleUrl` the payload is flat, which is no page data. */
function writePageData(moduleUrl: string | undefined, props: Record<string, unknown>, router?: unknown): void {
	document.getElementById('__ECO_PAGE_DATA__')?.remove();
	const script = document.createElement('script');
	script.id = '__ECO_PAGE_DATA__';
	script.type = 'application/json';
	script.textContent = JSON.stringify(
		moduleUrl ? { schemaVersion: 2, moduleUrl, props, ...(router !== undefined && { router }) } : props,
	);
	document.head.append(script);
}

function createPageOptions(
	testWindow: TestWindow,
	router: boolean,
	pageRoot?: { render: (tree: unknown) => void; unmount: () => void },
): PageHydrationOptions {
	const runtime = testWindow.__ECO_REACT_HYDRATION_TEST__!;
	const Page = () => null;
	const reactRuntime = {
		hydrateRoot: (target: HTMLElement, tree: ReactNode, options?: PageHydrateRootOptions) => {
			runtime.hydrateCalls.push({
				containerTag: target.tagName,
				hasRecoverableErrorHandler: typeof options?.onRecoverableError === 'function',
				hasUncaughtErrorHandler: typeof options?.onUncaughtError === 'function',
				tree,
			});
			return (
				pageRoot ?? {
					render: (nextTree: ReactNode) => runtime.renderCalls.push(nextTree),
					unmount: () => {
						runtime.unmountCount += 1;
					},
				}
			);
		},
	};

	return {
		pageModuleUrl: '/assets/page.js',
		Page,
		runtime: reactRuntime,
		createTree: (Component, data) => createElement(Component as ElementType, data.props),
		hasRouter: router,
		isMdx: false,
		hmr: { importPath: '/assets/page.js' },
	};
}

describe('React page lifecycle', () => {
	/**
	 * @remarks
	 * A direct HMR update fetches the server render of the page and applies its head; the server render here is the
	 * live document, so an update changes no head element and runs no script of the test runner again. Each test
	 * applies the updates of its own batch of HMR events, so each refetches the page.
	 */
	beforeEach(() => {
		onTestFinished(enableDevelopmentPageHmr());
		recordHmrUpdateBatch(getHmrUpdateBatch() + 1);
		vi.spyOn(globalThis, 'fetch').mockImplementation(
			async () => new Response(document.documentElement.outerHTML, { headers: { 'Content-Type': 'text/html' } }),
		);
	});

	afterEach(() => {
		cleanupPageRoot();
		document.body.innerHTML = '';
		document.getElementById('__ECO_PAGE_DATA__')?.remove();
		vi.restoreAllMocks();
		resetEcoNavigationRuntime();
		delete (window as TestWindow).__ECO_REACT_HYDRATION_TEST__;
	});

	it('hydrates a React Page in the task that starts it, marks its root, and removes the marker on cleanup', async () => {
		document.body.innerHTML = '<main>Server Page</main>';
		expect(document.body.hasAttribute('data-eco-hydrated')).toBe(false);

		startPageHydration({
			pageModuleUrl: '/assets/page.js',
			Page: () => createElement('main', null, 'Server Page'),
			runtime: { hydrateRoot },
			createTree: (Page) => createElement(Page as ElementType),
			hasRouter: true,
			isMdx: false,
			hmr: { importPath: '/assets/page.js' },
		});
		await null;

		expect(document.body.hasAttribute('data-eco-hydrated')).toBe(true);
		getEcoNavigationRuntime().cleanupOwner('react-router');
		expect(document.body.hasAttribute('data-eco-hydrated')).toBe(false);
		expect(Object.getOwnPropertyNames(window)).not.toContain('__ECO_PAGES__');
	});

	it('registers router ownership and cleanup without a previously initialized coordinator', async () => {
		const testWindow = window as TestWindow;
		const testState: TestHydrationRuntime = {
			hydrateCalls: [],
			renderCalls: [],
			unmountCount: 0,
		};
		testWindow.__ECO_REACT_HYDRATION_TEST__ = testState;
		document.body.innerHTML = '<script data-eco-script-id="ecopages-react-page"></script>';
		const now = vi.spyOn(performance, 'now').mockReturnValueOnce(10).mockReturnValueOnce(22.6);

		startPageHydration(createPageOptions(testWindow, true));
		await null;
		now.mockRestore();

		expect(testState.hydrateCalls).toHaveLength(1);
		expect(testState.hydrateCalls[0].containerTag).toBe('BODY');
		expect(testState.hydrateCalls[0].hasRecoverableErrorHandler).toBe(true);
		expect(testState.hydrateCalls[0].hasUncaughtErrorHandler).toBe(true);
		expect(getActivePageModule()).toBe('/assets/page.js');
		expect(readHydrationDuration()).toBe(13);
		expect(window).not.toHaveProperty('__ECO_DEV_HYDRATION_STARTED__');
		expect(window).not.toHaveProperty('__ECO_DEV_HYDRATION_MS__');
		const navigation = getEcoNavigationRuntime();
		expect(navigation.getOwnerState().owner).toBe('react-router');

		navigation.cleanupOwner('react-router');

		expect(testState.unmountCount).toBe(1);
		expect(navigation.getOwnerState().owner).toBe('none');
		expect(getPageState()).toBeUndefined();
		expect(getActivePageModule()).toBeUndefined();
		expect(getPageRoot()).toBeNull();
	});

	it('reuses an existing router-owned page root on rerun', async () => {
		const testWindow = window as TestWindow;
		testWindow.__ECO_REACT_HYDRATION_TEST__ = {
			hydrateCalls: [],
			renderCalls: [],
			unmountCount: 0,
		};
		const existingRoot = {
			render: (tree: unknown) => testWindow.__ECO_REACT_HYDRATION_TEST__?.renderCalls.push(tree),
			unmount: () => {
				testWindow.__ECO_REACT_HYDRATION_TEST__!.unmountCount += 1;
			},
		};
		const navigation = getEcoNavigationRuntime();
		navigation.register({ owner: 'react-router', navigate: async () => true });
		navigation.claimOwnership('react-router');
		setPageRoot(existingRoot);
		document.body.innerHTML = '<script data-eco-script-id="ecopages-react-page"></script>';

		startPageHydration(createPageOptions(testWindow, true, existingRoot));
		await flushTasks();

		expect(testWindow.__ECO_REACT_HYDRATION_TEST__?.hydrateCalls).toHaveLength(0);
		expect(testWindow.__ECO_REACT_HYDRATION_TEST__?.renderCalls).toHaveLength(0);
		expect(getPageRoot()).toBe(existingRoot);
		expect(navigation.getOwnerState().canHandleSpaNavigation).toBe(true);
	});

	it('re-renders instead of hydrating again when the page script reruns', async () => {
		const testWindow = window as TestWindow;
		testWindow.__ECO_REACT_HYDRATION_TEST__ = {
			hydrateCalls: [],
			renderCalls: [],
			unmountCount: 0,
		};
		document.body.innerHTML = '<script data-eco-script-id="ecopages-react-page"></script>';
		const options = createPageOptions(testWindow, false);
		options.hmr = { importPath: '/assets/page.js' };

		startPageHydration(options);
		await null;
		startPageHydration(options);

		expect(testWindow.__ECO_REACT_HYDRATION_TEST__?.hydrateCalls).toHaveLength(1);
		expect(testWindow.__ECO_REACT_HYDRATION_TEST__?.renderCalls).toHaveLength(1);
	});

	it('hydrates once when the page script runs twice in one task', async () => {
		document.body.innerHTML = '<main>second</main>';
		const hydrateOnce = vi.fn(hydrateRoot);
		const start = (text: string) => {
			const Page = () => createElement('main', null, text);
			const options = createRealPageHydrationOptions(Page);
			startPageHydration({ ...options, runtime: { hydrateRoot: hydrateOnce } });
		};

		start('first');
		start('second');
		await null;

		expect(hydrateOnce).toHaveBeenCalledOnce();
		expect(document.body.textContent).toBe('second');
	});

	it('hydrates an element with a lazy trigger that the script injector watches with no mismatch', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const map = document.createElement('script');
		map.type = 'ecopages/global-injector-map';
		map.textContent = JSON.stringify({ t: { 'on:interaction': { value: 'click', scripts: ['/lazy.js'] } } });
		document.head.append(map);
		document.body.innerHTML = '<button data-eco-trigger="t">go</button>';
		const button = document.querySelector('button')!;
		startGlobalInjector();
		onTestFinished(() => {
			stopGlobalInjector();
			map.remove();
		});
		expect(button.hasAttribute('data-eco-bound')).toBe(true);

		startPageHydration(createRealPageHydrationOptions(() => createElement('button', null, 'go')));

		await vi.waitFor(() => expect(document.body.hasAttribute('data-eco-hydrated')).toBe(true));
		await vi.waitFor(() => expect(button.hasAttribute('data-eco-bound')).toBe(true));
		expect(button.isConnected).toBe(true);
		expect(error).not.toHaveBeenCalled();
	});

	it('ignores an HMR update that settles after navigation cleanup', async () => {
		const testWindow = window as TestWindow;
		testWindow.__ECO_REACT_HYDRATION_TEST__ = {
			hydrateCalls: [],
			renderCalls: [],
			unmountCount: 0,
		};
		document.body.innerHTML = '<script data-eco-script-id="ecopages-react-page"></script>';
		const options = createPageOptions(testWindow, false);
		options.hmr = { importPath: '/assets/page.js' };
		startPageHydration(options);
		await null;
		expect(testWindow.__ECO_REACT_HYDRATION_TEST__?.hydrateCalls).toHaveLength(1);

		const source = [
			'export default function UpdatedPage() {}',
			"document.documentElement.setAttribute('data-hmr-import-started', '')",
			"await new Promise((resolve) => document.addEventListener('eco-test-hmr-release', resolve, { once: true }))",
		].join('\n');
		const pageHmr = hmrHandler('/assets/page.js');
		expect(pageHmr).toBeDefined();
		const update = pageHmr?.(`data:text/javascript;charset=utf-8,${encodeURIComponent(source)}`);
		await vi.waitFor(() => expect(document.documentElement.hasAttribute('data-hmr-import-started')).toBe(true), {
			interval: 1,
		});

		cleanupPageRoot();
		const replacementRoot = {
			render: (tree: unknown) => testWindow.__ECO_REACT_HYDRATION_TEST__?.renderCalls.push(tree),
			unmount: () => undefined,
		};
		setPageRoot(replacementRoot);
		document.dispatchEvent(new Event('eco-test-hmr-release'));
		await update;
		await pageHmr?.('data:text/javascript,export default function RemovedPage() {}');

		expect(testWindow.__ECO_REACT_HYDRATION_TEST__?.renderCalls).toHaveLength(0);
		expect(testWindow.__ECO_REACT_HYDRATION_TEST__?.unmountCount).toBe(1);
		setPageRoot(null);
		document.documentElement.removeAttribute('data-hmr-import-started');
	});

	it('restores HMR handler with updated generation on page reactivation after cleanup', async () => {
		const testWindow = window as TestWindow;
		testWindow.__ECO_REACT_HYDRATION_TEST__ = {
			hydrateCalls: [],
			renderCalls: [],
			unmountCount: 0,
		};
		document.body.innerHTML = '<script data-eco-script-id="ecopages-react-page"></script>';
		const options = createPageOptions(testWindow, false);
		options.hmr = { importPath: '/assets/page.js' };

		startPageHydration(options);
		await null;
		expect(testWindow.__ECO_REACT_HYDRATION_TEST__?.hydrateCalls).toHaveLength(1);

		const initialHmr = hmrHandler('/assets/page.js');
		expect(initialHmr).toBeDefined();

		cleanupPageRoot();
		expect(testWindow.__ECO_REACT_HYDRATION_TEST__?.unmountCount).toBe(1);

		await initialHmr?.('data:text/javascript,export default function IgnoredPage() {}');
		expect(testWindow.__ECO_REACT_HYDRATION_TEST__?.renderCalls).toHaveLength(0);

		startPageHydration(options);
		await null;
		expect(testWindow.__ECO_REACT_HYDRATION_TEST__?.hydrateCalls).toHaveLength(2);

		const restoredHmr = hmrHandler('/assets/page.js');
		expect(restoredHmr).toBeDefined();

		await restoredHmr?.('data:text/javascript,export default function UpdatedPage() {}');
		expect(testWindow.__ECO_REACT_HYDRATION_TEST__?.renderCalls).toHaveLength(1);
	});

	it('renders the replacement Page when an HMR update arrives', async () => {
		const testWindow = window as TestWindow;
		testWindow.__ECO_REACT_HYDRATION_TEST__ = {
			hydrateCalls: [],
			renderCalls: [],
			unmountCount: 0,
		};
		document.body.innerHTML = '<script data-eco-script-id="ecopages-react-page"></script>';
		writePageData('/assets/page.js', { title: 'Hello React' });
		const options = createPageOptions(testWindow, false);
		const initialPage = options.Page;
		options.hmr = { importPath: '/assets/page.js' };
		startPageHydration(options);

		await hmrHandler('/assets/page.js')!(
			`data:text/javascript,${encodeURIComponent('export default function ReadyPage() {}')}`,
		);

		expect(options.Page).not.toBe(initialPage);
		expect(testWindow.__ECO_REACT_HYDRATION_TEST__!.renderCalls).toEqual([
			expect.objectContaining({
				props: expect.objectContaining({
					children: expect.objectContaining({ type: options.Page, props: { title: 'Hello React' } }),
				}),
			}),
		]);
	});
});

describe('React Page bootstrap', () => {
	afterEach(() => {
		cleanupPageRoot();
		document.body.innerHTML = '';
		document.head.querySelectorAll('#__ECO_PAGE_DATA__').forEach((node) => node.remove());
		delete (window as TestWindow).__ECO_REACT_HYDRATION_TEST__;
		vi.restoreAllMocks();
	});

	const pageModule = (marker: string, withConfig = false) =>
		`data:text/javascript,${encodeURIComponent(
			`export default function ${marker}() {}; ${withConfig ? "export const config = { layouts: ['layout'] };" : ''}`,
		)}`;

	function createBootstrapOptions(testWindow: TestWindow) {
		const runtime = testWindow.__ECO_REACT_HYDRATION_TEST__!;
		const createTree = vi.fn((Page: unknown, data: PageData) => createElement(Page as ElementType, data.props));
		return {
			createTree,
			options: {
				runtime: {
					hydrateRoot: (target: HTMLElement, tree: ReactNode) => {
						runtime.hydrateCalls.push({
							containerTag: target.tagName,
							hasRecoverableErrorHandler: true,
							hasUncaughtErrorHandler: true,
							tree,
						});
						return {
							render: (nextTree: ReactNode) => runtime.renderCalls.push(nextTree),
							unmount: () => {
								runtime.unmountCount += 1;
							},
						};
					},
				},
				createTree,
			},
		};
	}

	function setUp(): TestWindow {
		const testWindow = window as TestWindow;
		testWindow.__ECO_REACT_HYDRATION_TEST__ = {
			hydrateCalls: [],
			renderCalls: [],
			unmountCount: 0,
		};
		document.body.innerHTML = '<script data-eco-script-id="ecopages-react-page"></script>';
		return testWindow;
	}

	it('imports the Page module the page data names and hydrates it with the data it reads', async () => {
		onTestFinished(enableDevelopmentPageHmr());
		const testWindow = setUp();
		const url = pageModule('IntroPage');
		writePageData(url, { slug: 'intro' }, { debug: true });
		const { options, createTree } = createBootstrapOptions(testWindow);

		bootPage(options);
		await vi.waitFor(() => expect(testWindow.__ECO_REACT_HYDRATION_TEST__?.hydrateCalls).toHaveLength(1), {
			interval: 1,
		});

		expect(createTree).toHaveBeenCalledWith(
			expect.objectContaining({ name: 'IntroPage' }),
			expect.objectContaining({ moduleUrl: url, props: { slug: 'intro' }, router: { debug: true } }),
		);
		expect(getActivePageModule()).toBe(url);
		expect(hmrHandler(url)).toBeTypeOf('function');
	});

	it('imports the next Page when a navigation reruns the one bootstrap tag', async () => {
		const testWindow = setUp();
		writePageData(pageModule('FirstPage'), { slug: 'first' });
		const { options, createTree } = createBootstrapOptions(testWindow);
		bootPage(options);
		await vi.waitFor(() => expect(testWindow.__ECO_REACT_HYDRATION_TEST__?.hydrateCalls).toHaveLength(1), {
			interval: 1,
		});

		writePageData(pageModule('SecondPage'), { slug: 'second' });
		getRegisteredRerunScript('ecopages-react-page')?.();
		await vi.waitFor(() => expect(testWindow.__ECO_REACT_HYDRATION_TEST__?.renderCalls).toHaveLength(1), {
			interval: 1,
		});

		expect(createTree).toHaveBeenLastCalledWith(
			expect.objectContaining({ name: 'SecondPage' }),
			expect.objectContaining({ props: { slug: 'second' } }),
		);
		expect(testWindow.__ECO_REACT_HYDRATION_TEST__?.hydrateCalls).toHaveLength(1);
	});

	it('does not start a Page whose module arrives after a navigation left it', async () => {
		const testWindow = setUp();
		const url = pageModule('LeftPage');
		writePageData(url, {});
		const { options, createTree } = createBootstrapOptions(testWindow);
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});

		bootPage(options);
		document.getElementById('__ECO_PAGE_DATA__')?.remove();
		document.body.innerHTML = '<h1>Next Page</h1>';
		await import(/* @vite-ignore */ url);
		await flushTasks();

		expect(createTree).not.toHaveBeenCalled();
		expect(testWindow.__ECO_REACT_HYDRATION_TEST__?.hydrateCalls).toHaveLength(0);
		expect(document.body.innerHTML).toBe('<h1>Next Page</h1>');
		expect(getActivePageModule()).toBeUndefined();
		expect(error).not.toHaveBeenCalled();
	});

	it('leaves the Page the visitor is on alone when the module of the one they left is refused', async () => {
		const testWindow = setUp();
		onTestFinished(enableDevelopmentPageHmr());
		const { options } = createBootstrapOptions(testWindow);
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const fetching = vi.spyOn(window, 'fetch').mockResolvedValue(new Response('', { status: 409 }));
		const recover = vi.fn((event: Event) => event.stopImmediatePropagation());
		window.addEventListener('eco:dev-recover', recover, { capture: true });
		onTestFinished(() => window.removeEventListener('eco:dev-recover', recover, { capture: true }));

		const leftUrl = '/refused-page-left.js?g=outdated';
		writePageData(leftUrl, {});
		bootPage(options);
		document.getElementById('__ECO_PAGE_DATA__')?.remove();
		await expect(import(/* @vite-ignore */ leftUrl)).rejects.toThrow();
		await flushTasks();
		expect(recover).not.toHaveBeenCalled();
		expect(fetching).not.toHaveBeenCalled();
		expect(error).not.toHaveBeenCalled();

		writePageData('/refused-page.js?g=outdated', {});
		bootPage(options);
		await vi.waitFor(() => expect(recover).toHaveBeenCalledOnce(), { interval: 1 });
	});

	it('starts only the last of two Pages when a navigation comes before the first module', async () => {
		const testWindow = setUp();
		const firstUrl = pageModule('OvertakenPage');
		writePageData(firstUrl, { slug: 'first' });
		const { options, createTree } = createBootstrapOptions(testWindow);

		bootPage(options);
		writePageData(pageModule('CurrentPage'), { slug: 'current' });
		getRegisteredRerunScript('ecopages-react-page')?.();
		await import(/* @vite-ignore */ firstUrl);
		await vi.waitFor(() => expect(getActivePageModule()).toBe(pageModule('CurrentPage')), { interval: 1 });
		await flushTasks();

		expect(createTree.mock.calls.map(([Page]) => (Page as { name: string }).name)).toEqual(['CurrentPage']);
		expect(testWindow.__ECO_REACT_HYDRATION_TEST__?.hydrateCalls).toHaveLength(1);
	});

	it('attaches the config an MDX module exports to its component', async () => {
		const testWindow = setUp();
		writePageData(pageModule('MdxPage', true), {});
		const { options, createTree } = createBootstrapOptions(testWindow);

		bootPage(options);
		await vi.waitFor(() => expect(createTree).toHaveBeenCalled(), { interval: 1 });

		const [Page] = createTree.mock.calls[0] ?? [];
		expect((Page as { config?: unknown }).config).toEqual({ layouts: ['layout'] });
	});

	it('reports a document that names no Page module and hydrates nothing', async () => {
		const testWindow = setUp();
		writePageData(undefined, { slug: 'flat' });
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { options } = createBootstrapOptions(testWindow);

		bootPage(options);
		await vi.waitFor(() => expect(error).toHaveBeenCalled(), { interval: 1 });

		expect(String(error.mock.calls[0]?.[1])).toContain('names no Page module');
		expect(testWindow.__ECO_REACT_HYDRATION_TEST__?.hydrateCalls).toHaveLength(0);
	});

	it('says nothing when the visitor left for a page without React before the bootstrap ran, and hydrates the next Page', async () => {
		const testWindow = setUp();
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { options, createTree } = createBootstrapOptions(testWindow);

		bootPage(options);
		await flushTasks();
		expect(error).not.toHaveBeenCalled();
		expect(createTree).not.toHaveBeenCalled();

		writePageData(pageModule('NextPage'), {});
		getRegisteredRerunScript('ecopages-react-page')?.();
		await vi.waitFor(() => expect(createTree).toHaveBeenCalledOnce(), { interval: 1 });
		expect(error).not.toHaveBeenCalled();
	});

	it('reports page data that is not JSON as a parse error with its cause, and hydrates nothing', async () => {
		const testWindow = setUp();
		const script = document.createElement('script');
		script.id = '__ECO_PAGE_DATA__';
		script.type = 'application/json';
		script.textContent = '{not json';
		document.head.append(script);
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { options } = createBootstrapOptions(testWindow);

		bootPage(options);
		await vi.waitFor(() => expect(error).toHaveBeenCalled(), { interval: 1 });

		expect(error.mock.calls[0]?.[1]).toMatchObject({
			message: expect.stringContaining('not valid JSON'),
			cause: expect.any(SyntaxError),
		});
		expect(testWindow.__ECO_REACT_HYDRATION_TEST__?.hydrateCalls).toHaveLength(0);
	});

	it('does nothing without its bootstrap tag in the document', async () => {
		const testWindow = setUp();
		document.body.innerHTML = '';
		writePageData(pageModule('Unused'), {});
		const { options, createTree } = createBootstrapOptions(testWindow);

		bootPage(options);
		await flushTasks();

		expect(createTree).not.toHaveBeenCalled();
		expect(document.body.hasAttribute('data-eco-hydrated')).toBe(false);
	});
});

class EntryErrorBoundary extends Component<{ children?: ReactNode }, { error?: unknown }> {
	override state: { error?: unknown } = {};

	static getDerivedStateFromError(error: unknown) {
		return { error };
	}

	override render(): ReactNode {
		if (this.state.error) {
			return createElement('p', { 'data-testid': 'entry-error' }, 'entry failed');
		}
		return this.props.children ?? null;
	}
}

function createRealPageHydrationOptions(Page: unknown): PageHydrationOptions {
	return {
		pageModuleUrl: '/assets/page.js',
		Page,
		runtime: { hydrateRoot },
		createTree: (Component, data) => createElement(Component as ElementType, data.props),
		hasRouter: false,
		isMdx: false,
		hmr: { importPath: '/assets/page.js' },
	};
}

describe('React page first hydration keeps server HTML', () => {
	afterEach(() => {
		cleanupPageRoot();
		document.body.innerHTML = '';
		document.querySelectorAll('script[data-eco-script-id="ecopages-react-page"]').forEach((node) => node.remove());
		vi.restoreAllMocks();
	});

	it('keeps the server HTML when a lazy import rejects during first hydration', async () => {
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const reported = vi.spyOn(globalThis, 'reportError').mockImplementation(() => {});
		const script = document.createElement('script');
		script.setAttribute('data-eco-script-id', 'ecopages-react-page');
		document.head.appendChild(script);
		document.body.innerHTML = '<main data-testid="page"><p data-testid="heavy">heavy</p></main>';

		const Heavy = lazy(() => Promise.reject(new Error('chunk failed')));
		const Page = () =>
			createElement(
				'main',
				{ 'data-testid': 'page' },
				createElement(
					Suspense,
					{ fallback: createElement('p', { 'data-testid': 'loading' }, 'loading') },
					createElement(Heavy),
				),
			);

		startPageHydration(createRealPageHydrationOptions(Page));

		await vi.waitFor(() => {
			expect(document.querySelector('[data-testid="heavy"]')?.textContent).toBe('heavy');
			expect(getPageRoot()).toBeNull();
			expect(document.body.hasAttribute('data-eco-hydrated')).toBe(false);
		});
		expect(document.querySelector('[data-testid="page"]')).not.toBeNull();
		expect(document.querySelector('[data-testid="loading"]')).toBeNull();
		expect(reported).toHaveBeenCalled();
		expect(consoleError).toHaveBeenCalledWith(
			expect.stringMatching(/^\[ecopages\] Uncaught error in the React Page: chunk failed\n\s+at /),
		);
	});

	it.each([
		['left while it waits for data', true, 0],
		['that stays', false, 1],
	])('reports the hydration errors of a Page %s', async (_name, leaves, reports) => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		document.body.innerHTML = '<main>server</main>';
		const data = new Promise<string>(() => {});

		startPageHydration(
			createRealPageHydrationOptions(() => createElement('main', null, leaves ? use(data) : 'browser')),
		);
		await null;
		if (leaves) cleanupPageRoot();
		await flushTasks();
		await flushTasks();

		expect(warn.mock.calls.filter(([message]) => String(message).includes('Hydration error'))).toHaveLength(
			reports,
		);
	});

	it('leaves the body alone when the Page is left before its first render', async () => {
		document.body.innerHTML = '<main>next page</main>';

		startPageHydration(createRealPageHydrationOptions(() => createElement('main', null, 'left page')));
		cleanupPageRoot();
		await flushTasks();
		await flushTasks();

		expect(document.body.textContent).toBe('next page');
	});

	it('does not restore the first server HTML once the URL has changed', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const reported = vi.spyOn(globalThis, 'reportError').mockImplementation(() => {});
		const script = document.createElement('script');
		script.setAttribute('data-eco-script-id', 'ecopages-react-page');
		document.head.appendChild(script);
		document.body.innerHTML = '<main data-testid="page"><p data-testid="heavy">heavy</p></main>';
		const initialUrl = `${window.location.pathname}${window.location.search}`;

		let rejectChunk: ((error: Error) => void) | undefined;
		const Heavy = lazy(
			() =>
				new Promise<never>((_resolve, reject) => {
					rejectChunk = reject;
				}),
		);
		const Page = () =>
			createElement(
				'main',
				{ 'data-testid': 'page' },
				createElement(
					Suspense,
					{ fallback: createElement('p', { 'data-testid': 'loading' }, 'loading') },
					createElement(Heavy),
				),
			);

		try {
			startPageHydration(createRealPageHydrationOptions(Page));
			await vi.waitFor(() => expect(rejectChunk).toBeDefined());
			window.history.pushState(null, '', '/navigated-elsewhere');
			rejectChunk?.(new Error('chunk failed'));

			await vi.waitFor(() => expect(reported).toHaveBeenCalled());
			await new Promise((resolve) => setTimeout(resolve, 0));
			expect(document.querySelector('[data-testid="heavy"]')).toBeNull();
		} finally {
			window.history.replaceState(null, '', initialUrl);
		}
	});

	it('keeps nodes added to the body after mount when it restores the server HTML', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.spyOn(globalThis, 'reportError').mockImplementation(() => {});
		const script = document.createElement('script');
		script.setAttribute('data-eco-script-id', 'ecopages-react-page');
		document.head.appendChild(script);
		document.body.innerHTML = '<main data-testid="page"><!--$--><p data-testid="heavy">heavy</p><!--/$--></main>';

		let rejectChunk!: (error: Error) => void;
		const Heavy = lazy(
			() =>
				new Promise<{ default: ComponentType }>((_resolve, reject) => {
					rejectChunk = reject;
				}),
		);
		let shellCommitted = false;
		const Page = () => {
			useEffect(() => {
				shellCommitted = true;
			}, []);
			return createElement(
				'main',
				{ 'data-testid': 'page' },
				createElement(Suspense, { fallback: createElement('p', null, 'loading') }, createElement(Heavy)),
			);
		};

		startPageHydration(createRealPageHydrationOptions(Page));
		await vi.waitFor(() => expect(rejectChunk).toBeDefined());
		expect(shellCommitted).toBe(true);
		const widget = document.createElement('aside');
		document.body.appendChild(widget);
		rejectChunk(new Error('chunk failed'));

		await vi.waitFor(() => expect(getPageRoot()).toBeNull());
		expect(document.querySelector('[data-testid="heavy"]')?.textContent).toBe('heavy');
		expect(document.body.lastChild).toBe(widget);
	});

	it('keeps what the visitor filled in when it restores the server HTML', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.spyOn(globalThis, 'reportError').mockImplementation(() => {});
		const fields =
			'<input name="title"/><input name="tag"/><input name="tag"/><input type="checkbox" name="draft"/><textarea name="text"></textarea><select name="size"><option>s</option><option>l</option></select>';
		document.body.innerHTML = `<main><form>${fields}</form><!--$--><p>heavy</p><!--/$--></main>`;
		let rejectChunk!: (error: Error) => void;
		const Heavy = lazy(
			() =>
				new Promise<{ default: ComponentType }>((_resolve, reject) => {
					rejectChunk = reject;
				}),
		);
		let hydrated = false;
		const Page = () => {
			useEffect(() => {
				hydrated = true;
			}, []);
			return createElement(
				'main',
				null,
				createElement(
					'form',
					null,
					createElement('input', { name: 'title' }),
					createElement('input', { name: 'tag' }),
					createElement('input', { name: 'tag' }),
					createElement('input', { type: 'checkbox', name: 'draft' }),
					createElement('textarea', { name: 'text' }),
					createElement(
						'select',
						{ name: 'size' },
						createElement('option', null, 's'),
						createElement('option', null, 'l'),
					),
				),
				createElement(Suspense, { fallback: null }, createElement(Heavy)),
			);
		};
		startPageHydration(createRealPageHydrationOptions(Page));
		await vi.waitFor(() => expect(rejectChunk).toBeDefined());
		expect(hydrated).toBe(true);
		const typedIn = document.querySelector('form')!;
		typedIn.querySelector<HTMLInputElement>('[name="title"]')!.value = 'a title';
		typedIn.querySelectorAll<HTMLInputElement>('[name="tag"]')[1]!.value = 'second';
		typedIn.querySelector<HTMLInputElement>('[name="draft"]')!.checked = true;
		typedIn.querySelector('textarea')!.value = 'some text';
		typedIn.querySelector('select')!.value = 'l';

		rejectChunk(new Error('chunk failed'));

		await vi.waitFor(() => expect(getPageRoot()).toBeNull());
		const restored = document.querySelector('form')!;
		expect(restored).not.toBe(typedIn);
		expect([...new FormData(restored)]).toEqual([
			['title', 'a title'],
			['tag', ''],
			['tag', 'second'],
			['draft', 'on'],
			['text', 'some text'],
			['size', 'l'],
		]);
	});

	it('keeps the root in development when it restores the server HTML, so the next update renders into it', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.spyOn(globalThis, 'reportError').mockImplementation(() => {});
		const script = document.createElement('script');
		script.setAttribute('data-eco-script-id', 'ecopages-react-page');
		document.head.appendChild(script);
		document.body.innerHTML = '<main data-testid="page"><p data-testid="heavy">heavy</p></main>';

		const Heavy = lazy(() => Promise.reject(new Error('chunk failed')));
		const Page = () => createElement('main', { 'data-testid': 'page' }, createElement(Heavy));
		const disablePageHmr = enableDevelopmentPageHmr();
		onTestFinished(disablePageHmr);

		startPageHydration(createRealPageHydrationOptions(Page));
		await vi.waitFor(() => expect(document.querySelector('[data-testid="heavy"]')?.textContent).toBe('heavy'));
		await vi.waitFor(() => expect(hasFailedPageRoot()).toBe(true));
		expect(getPageRoot()).not.toBeNull();
		expect(document.body.hasAttribute('data-eco-hydrated')).toBe(false);

		recordHmrUpdateBatch(getHmrUpdateBatch() + 1);
		vi.spyOn(globalThis, 'fetch').mockImplementation(
			async () => new Response(document.documentElement.outerHTML, { headers: { 'Content-Type': 'text/html' } }),
		);
		await hmrHandler('/assets/page.js')!(
			`data:text/javascript,${encodeURIComponent("export default function FixedPage() { return 'the fixed page'; }")}`,
		);

		await vi.waitFor(() => expect(document.body.textContent).toContain('the fixed page'));
		expect(document.querySelector('[data-testid="heavy"]')).toBeNull();
		expect(hasFailedPageRoot()).toBe(false);
		await vi.waitFor(() => expect(document.body.hasAttribute('data-eco-hydrated')).toBe(true));
	});

	it('clears the failure of a root it releases, so the root of the next Page does not inherit it', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.spyOn(globalThis, 'reportError').mockImplementation(() => {});
		document.body.innerHTML = '<main data-testid="page"><p data-testid="heavy">heavy</p></main>';
		const Heavy = lazy(() => Promise.reject(new Error('chunk failed')));
		const Page = () => createElement('main', { 'data-testid': 'page' }, createElement(Heavy));
		onTestFinished(enableDevelopmentPageHmr());

		startPageHydration(createRealPageHydrationOptions(Page));
		await vi.waitFor(() => expect(hasFailedPageRoot()).toBe(true));
		cleanupPageRoot();

		expect(hasFailedPageRoot()).toBe(false);
	});

	it('lets a Page-level error boundary catch the lazy rejection instead of restoring', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const reported = vi.spyOn(globalThis, 'reportError').mockImplementation(() => {});
		const script = document.createElement('script');
		script.setAttribute('data-eco-script-id', 'ecopages-react-page');
		document.head.appendChild(script);
		document.body.innerHTML =
			'<main data-testid="page"><p data-testid="rest">rest of the page</p><p data-testid="heavy">heavy</p></main>';

		const Heavy = lazy(() => Promise.reject(new Error('chunk failed')));
		const Page = () =>
			createElement(
				'main',
				{ 'data-testid': 'page' },
				createElement('p', { 'data-testid': 'rest' }, 'rest of the page'),
				createElement(
					EntryErrorBoundary,
					null,
					createElement(
						Suspense,
						{ fallback: createElement('p', { 'data-testid': 'loading' }, 'loading') },
						createElement(Heavy),
					),
				),
			);

		startPageHydration(createRealPageHydrationOptions(Page));

		await vi.waitFor(() => {
			expect(document.querySelector('[data-testid="entry-error"]')?.textContent).toBe('entry failed');
		});
		expect(document.querySelector('[data-testid="rest"]')?.textContent).toBe('rest of the page');
		expect(document.querySelector('[data-testid="heavy"]')).toBeNull();
		expect(document.querySelector('[data-testid="loading"]')).toBeNull();
		expect(getPageRoot()).not.toBeNull();
		expect(reported).not.toHaveBeenCalled();
	});
});

describe('React Island Host lifecycle', () => {
	afterEach(() => {
		document.body.innerHTML = '';
	});

	/** An Island Host as the server stamps it: the module URL and the component id of its component. */
	function createHost(options: {
		key: string;
		module?: string;
		ref?: string;
		instance?: string;
		props?: unknown;
	}): HTMLElement {
		const host = document.createElement('eco-island');
		host.setAttribute('data-eco-island', '');
		host.setAttribute('data-eco-island-integration', 'react');
		host.setAttribute('data-eco-component-id', options.instance ?? `${options.key}-instance`);
		host.setAttribute('data-eco-component-key', options.key);
		host.setAttribute('data-eco-island-module', options.module ?? '/assets/island.js');
		if (options.ref) host.setAttribute('data-eco-component-ref', options.ref);
		if (options.props !== undefined) host.setAttribute('data-eco-props', btoa(JSON.stringify(options.props)));
		return host;
	}

	function createOptions(
		reactRuntime: unknown,
		modules: Record<string, Record<string, unknown>>,
		runtimeState: IslandHydrationRuntime = {
			hosts: new WeakMap(),
			islandComponents: {},
			hmr: createIslandHmr(),
		},
	) {
		const importModule = vi.fn(async (url: string) => {
			const module = modules[url];
			if (!module) throw new Error(`no module at ${url}`);
			return module;
		});
		return { runtime: reactRuntime as IslandReactRuntime, importModule, runtimeState };
	}

	it('hydrates in place from the module a host names, ignores repeated startup, and releases removed hosts', async () => {
		const host = createHost({ key: 'component-1', instance: 'instance-1', props: { value: 'server' } });
		const child = document.createElement('input');
		child.value = 'typed before hydration';
		host.appendChild(child);
		document.body.appendChild(host);

		const calls = { hydrate: 0, render: 0, unmount: 0, recoverableErrors: 0 };
		const hydratedComponents: unknown[] = [];
		const reactRuntime = {
			hydrateRoot: (
				_target: HTMLElement,
				tree: unknown,
				options?: { onRecoverableError?: (error: unknown) => void },
			) => {
				calls.hydrate += 1;
				if (options?.onRecoverableError) calls.recoverableErrors += 1;
				hydratedComponents.push((tree as { props: { Component: unknown } }).props.Component);
				(tree as { type: (props: unknown) => unknown }).type((tree as { props: unknown }).props);
				return {
					render: (nextTree: unknown) => {
						calls.render += 1;
						hydratedComponents.push((nextTree as { props: { Component: unknown } }).props.Component);
					},
					unmount: () => {
						calls.unmount += 1;
					},
				};
			},
			createElement: (type: unknown, props: Record<string, unknown>) => ({ type, props }),
			useEffect: (effect: () => void) => queueMicrotask(effect),
			useLayoutEffect: (effect: () => void) => queueMicrotask(effect),
			useState,
		};
		const Component = () => null;
		const options = createOptions(reactRuntime, { '/assets/island.js': { default: Component } });

		await hydrateIslandHosts(options);
		await hydrateIslandHosts(options);
		await flushTasks();

		expect(options.importModule).toHaveBeenCalledWith('/assets/island.js');
		expect(calls.hydrate).toBe(1);
		expect(host.firstElementChild).toBe(child);
		expect(host.getAttribute('data-eco-hydrated')).toBe('true');
		expect(calls.recoverableErrors).toBe(1);

		const NextComponent = () => null;
		expect(updateIslandHosts(options, '/assets/island.js', { default: NextComponent })).toBe(true);
		expect(calls.render).toBe(1);
		expect(hydratedComponents[hydratedComponents.length - 1]).toBe(NextComponent);

		setPageRoot({ render: () => {}, unmount: () => {} });
		onTestFinished(() => setPageRoot(null));
		expect(updateIslandHosts(options, '/assets/island.js', { default: NextComponent })).toBe('partial');
		setPageRoot(null);

		const secondHost = host.cloneNode(false) as HTMLElement;
		document.body.appendChild(secondHost);
		await hydrateIslandHosts(options);
		expect(calls.hydrate).toBe(2);
		expect(hydratedComponents[hydratedComponents.length - 1]).toBe(NextComponent);

		host.remove();
		await vi.waitFor(() => expect(calls.unmount).toBe(1), { interval: 1 });
		options.runtimeState.observer?.disconnect();
	});

	it.each([
		['removed before it hydrates', true, 0],
		['that stays', false, 1],
	])('reports the hydration errors of an island %s', async (_name, leaves, reports) => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		onTestFinished(() => warn.mockRestore());
		const host = createHost({ key: 'mismatch' });
		host.innerHTML = '<p>server</p>';
		document.body.appendChild(host);
		const options = createOptions(
			{ hydrateRoot, createElement, useEffect, useLayoutEffect },
			{ '/assets/island.js': { default: () => createElement('p', null, 'browser') } },
		);

		await hydrateIslandHosts(options);
		if (leaves) host.remove();
		await flushTasks();
		await flushTasks();

		expect(warn.mock.calls.filter(([message]) => String(message).includes('hydration error'))).toHaveLength(
			reports,
		);
		host.remove();
		options.runtimeState.observer?.disconnect();
	});

	it('hydrates with props that contain non-Latin-1 text', async () => {
		const host = createHost({ key: 'component-unicode' });
		/** Props `{ label: '10 €', city: '東京', icon: '🙂' }` as core's `encodeIslandProps` writes them. */
		host.setAttribute('data-eco-props', 'eyJsYWJlbCI6IjEwIOKCrCIsImNpdHkiOiLmnbHkuqwiLCJpY29uIjoi8J+ZgiJ9');
		document.body.appendChild(host);
		const Component = () => null;
		const renderedProps: unknown[] = [];

		const options = createOptions(
			{
				hydrateRoot: (_target: HTMLElement, tree: unknown) => {
					const element = tree as { type: (props: unknown) => unknown; props: unknown };
					element.type(element.props);
					return { render: () => {}, unmount: () => {} };
				},
				createElement: (type: unknown, elementProps: Record<string, unknown>) => {
					if (type === Component) renderedProps.push(elementProps);
					return { type, props: elementProps };
				},
				useEffect: () => {},
				useLayoutEffect: () => {},
			} as never,
			{ '/assets/island.js': { default: Component } },
		);
		await hydrateIslandHosts(options);

		expect(renderedProps).toEqual([{ label: '10 €', city: '東京', icon: '🙂' }]);
		options.runtimeState.observer?.disconnect();
	});

	it('preserves a focused uncontrolled input with the real React hydrator', async () => {
		const host = createHost({
			key: 'real-component',
			instance: 'real-instance',
			props: { value: 'server value' },
		});
		const input = document.createElement('input');
		input.defaultValue = 'server value';
		input.value = 'typed before hydration';
		host.appendChild(input);
		document.body.appendChild(host);
		input.focus();

		const Component = (props: Record<string, unknown>) =>
			createElement('input', { defaultValue: String(props.value ?? '') });
		const options = createOptions(
			{
				hydrateRoot: (
					target: HTMLElement,
					tree: unknown,
					hydrateOptions?: { onRecoverableError?: (error: unknown) => void },
				) => {
					const root = hydrateRoot(target, tree as ReactNode, hydrateOptions);
					return {
						render: (nextTree: unknown) => root.render(nextTree as ReactNode),
						unmount: () => root.unmount(),
					};
				},
				createElement: (type: unknown, props: Record<string, unknown>) =>
					createElement(type as ElementType, props),
				useEffect: (effect: () => void) => {
					useEffect(effect);
				},
				useLayoutEffect,
				useState,
			} as never,
			{ '/assets/island.js': { default: Component } },
		);

		await hydrateIslandHosts(options);
		await vi.waitFor(() => expect(host.getAttribute('data-eco-hydrated')).toBe('true'), { interval: 1 });

		expect(host.firstElementChild).toBe(input);
		expect(input.value).toBe('typed before hydration');
		expect(document.activeElement).toBe(input);
		options.runtimeState.observer?.disconnect();
	});

	it('resolves the component matching the component ref when a module exports several components', async () => {
		document.body.appendChild(createHost({ key: 'multi-component', ref: 'Target' }));
		const Helper = withIdentity(() => null, 'Helper');
		const Target = withIdentity(() => null, 'Target');
		const { reactRuntime, renderedComponents } = createRecordingIslandRuntime();
		const options = createOptions(reactRuntime, { '/assets/island.js': { Helper, Target } });

		await hydrateIslandHosts(options);

		expect([...renderedComponents.values()]).toEqual([Target]);
		options.runtimeState.observer?.disconnect();
	});

	it('imports each module once for the hosts that name it, and hydrates two instances of one component', async () => {
		const Counter = withIdentity(() => null, 'counter-id');
		const Cart = withIdentity(() => null, 'cart-id');
		const other = withIdentity(() => null, 'other-id');
		const first = createHost({ key: 'counter-key', ref: 'counter-id', module: '/assets/widgets.js' });
		const second = createHost({
			key: 'counter-key',
			instance: 'counter-second',
			ref: 'counter-id',
			module: '/assets/widgets.js',
		});
		const cart = createHost({ key: 'cart-key', ref: 'cart-id', module: '/assets/widgets.js' });
		const otherHost = createHost({ key: 'other-key', ref: 'other-id', module: '/assets/other.js' });
		document.body.append(first, second, cart, otherHost);
		const { reactRuntime, renderedComponents } = createRecordingIslandRuntime();
		const options = createOptions(reactRuntime, {
			'/assets/widgets.js': { Counter, Cart },
			'/assets/other.js': { other },
		});

		await hydrateIslandHosts(options);

		expect(options.importModule.mock.calls.map(([url]) => url).sort()).toEqual([
			'/assets/other.js',
			'/assets/widgets.js',
		]);
		expect(renderedComponents.get(first)).toBe(Counter);
		expect(renderedComponents.get(second)).toBe(Counter);
		expect(renderedComponents.get(cart)).toBe(Cart);
		expect(renderedComponents.get(otherHost)).toBe(other);
		options.runtimeState.observer?.disconnect();
	});

	it('leaves a host that names no module as server HTML', async () => {
		const host = createHost({ key: 'plain' });
		host.removeAttribute('data-eco-island-module');
		document.body.appendChild(host);
		const { reactRuntime, renderedComponents } = createRecordingIslandRuntime();
		const options = createOptions(reactRuntime, {});

		await hydrateIslandHosts(options);

		expect(renderedComponents.size).toBe(0);
		expect(options.importModule).not.toHaveBeenCalled();
		options.runtimeState.observer?.disconnect();
	});

	it('hydrates the hosts a navigation added and keeps the ones already hydrated', async () => {
		const Counter = withIdentity(() => null, 'counter-id');
		const kept = createHost({ key: 'counter-key', ref: 'counter-id' });
		document.body.appendChild(kept);
		const { reactRuntime, renderedComponents } = createRecordingIslandRuntime();
		const options = createOptions(reactRuntime, { '/assets/island.js': { Counter } });
		await hydrateIslandHosts(options);
		const added = createHost({ key: 'counter-key', instance: 'added', ref: 'counter-id' });
		document.body.appendChild(added);

		await hydrateIslandHosts(options);

		expect([...renderedComponents.keys()]).toEqual([kept, added]);
		options.runtimeState.observer?.disconnect();
	});

	it('updates every island of one file when its module is hot-updated', async () => {
		const { reactRuntime, renderedComponents } = createRecordingIslandRuntime();
		const Counter = withIdentity(() => null, 'counter-id');
		const Cart = withIdentity(() => null, 'cart-id');
		const NextCounter = withIdentity(() => null, 'counter-id');
		const NextCart = withIdentity(() => null, 'cart-id');
		const counterHost = createHost({ key: 'counter-key', ref: 'counter-id', module: '/assets/widgets.js' });
		const cartHost = createHost({ key: 'cart-key', ref: 'cart-id', module: '/assets/widgets.js' });
		document.body.append(counterHost, cartHost);
		const options = createOptions(reactRuntime, { '/assets/widgets.js': { Counter, Cart } });
		options.importModule.mockImplementation(async (url: string) =>
			url === '/assets/widgets.js' ? { Counter, Cart } : { Counter: NextCounter, Cart: NextCart },
		);
		await hydrateIslandHosts(options);
		await flushTasks();

		await hmrHandler('/assets/widgets.js')!('/assets/widgets.js?t=1');

		expect(options.importModule).toHaveBeenLastCalledWith('/assets/widgets.js?t=1');
		expect(renderedComponents.get(counterHost)).toBe(NextCounter);
		expect(renderedComponents.get(cartHost)).toBe(NextCart);
		options.runtimeState.observer?.disconnect();
	});

	it('imports the module at the versioned URL its preload link names, as the modules that import it do', async () => {
		const link = document.createElement('link');
		link.rel = 'modulepreload';
		link.setAttribute('href', '/assets/versioned.js?v=4&g=a.1');
		document.head.append(link);
		onTestFinished(() => link.remove());
		document.body.appendChild(createHost({ key: 'versioned', module: '/assets/versioned.js' }));
		const { reactRuntime, renderedComponents } = createRecordingIslandRuntime();
		const options = createOptions(reactRuntime, {
			'/assets/versioned.js?v=4&g=a.1': { default: () => null },
		});

		await hydrateIslandHosts(options);

		expect(options.importModule.mock.calls).toEqual([['/assets/versioned.js?v=4&g=a.1']]);
		expect(renderedComponents.size).toBe(1);
		options.runtimeState.observer?.disconnect();
	});

	it('watches the import of a module without a version until a host uses it, and reloads then for an update in between', async () => {
		const reload = vi.fn();
		window.addEventListener(DEV_RECOVER_EVENT, reload);
		onTestFinished(() => window.removeEventListener(DEV_RECOVER_EVENT, reload));
		const { reactRuntime, renderedComponents } = createRecordingIslandRuntime();
		const module = { default: () => null };
		const options = createOptions(reactRuntime, { '/assets/left.js': module });
		const loading = Promise.withResolvers<Record<string, unknown>>();
		options.importModule.mockImplementationOnce(() => loading.promise);
		const host = createHost({ key: 'left', module: '/assets/left.js' });
		document.body.appendChild(host);

		const hydrating = hydrateIslandHosts(options);
		recordUpdate('/assets/left.js?v=2');
		host.remove();
		loading.resolve(module);
		await hydrating;
		expect(reload).not.toHaveBeenCalled();
		expect(renderedComponents.size).toBe(0);

		document.body.appendChild(createHost({ key: 'left', module: '/assets/left.js' }));
		await hydrateIslandHosts(options);
		expect(reload).toHaveBeenCalledTimes(1);
		options.runtimeState.observer?.disconnect();
	});

	it('reloads when a host uses a version an update already replaced, not when it uses the new one', async () => {
		const reload = vi.fn();
		window.addEventListener(DEV_RECOVER_EVENT, reload);
		onTestFinished(() => window.removeEventListener(DEV_RECOVER_EVENT, reload));
		const { reactRuntime, renderedComponents } = createRecordingIslandRuntime();
		const module = { default: () => null };
		const link = document.createElement('link');
		link.rel = 'modulepreload';
		document.head.append(link);
		onTestFinished(() => link.remove());
		const show = (path: string, version: number) => {
			link.setAttribute('href', `${path}?v=${version}`);
			const host = createHost({ key: path, module: path });
			document.body.appendChild(host);
			return host;
		};
		const options = createOptions(reactRuntime, {
			'/assets/moved.js?v=1': module,
			'/assets/moved.js?v=2': module,
			'/assets/stayed.js?v=1': module,
		});

		const left = show('/assets/moved.js', 1);
		const hydrating = hydrateIslandHosts(options);
		recordUpdate('/assets/moved.js?v=2');
		recordUnhandledUpdate('/assets/moved.js?v=2');
		left.remove();
		await hydrating;
		show('/assets/moved.js', 2);
		await hydrateIslandHosts(options);
		expect(renderedComponents.size).toBe(1);
		expect(reload).not.toHaveBeenCalled();

		show('/assets/stayed.js', 1);
		const staying = hydrateIslandHosts(options);
		recordUnhandledUpdate('/assets/stayed.js?v=2');
		await staying;
		expect(reload).toHaveBeenCalledTimes(1);
		options.runtimeState.observer?.disconnect();
	});

	it('declines an update that comes while no host is shown, and gives it to the next host', async () => {
		const [Counter, NextCounter] = [withIdentity(() => null, 'counter-id'), withIdentity(() => null, 'counter-id')];
		const Removed = withIdentity(() => null, 'removed-id');
		const showHost = (ref: string) => {
			const host = createHost({ key: ref, ref, module: '/assets/late.js' });
			document.body.appendChild(host);
			return host;
		};
		const { reactRuntime, renderedComponents } = createRecordingIslandRuntime();
		const options = createOptions(reactRuntime, {
			'/assets/late.js': { Counter, Removed },
			'/assets/late.js?v=2': { Counter: NextCounter },
		});
		const hosts = [showHost('counter-id'), showHost('removed-id')];
		await hydrateIslandHosts(options);
		for (const host of hosts) host.remove();

		await expect(hmrHandler('/assets/late.js')!('/assets/late.js?v=2')).resolves.toBe(false);

		expect(Object.values(options.runtimeState.islandComponents)).toEqual([NextCounter]);
		const later = showHost('counter-id');
		await hydrateIslandHosts(options);
		expect(renderedComponents.get(later)).toBe(NextCounter);
		await expect(hmrHandler('/assets/late.js')!('/assets/late.js?v=2')).resolves.toBe(true);
		options.runtimeState.observer?.disconnect();
	});

	it('rejects a hot update whose module no longer exports the island component, so the page reloads', async () => {
		const { reactRuntime, renderedComponents } = createRecordingIslandRuntime();
		const Counter = withIdentity(() => null, 'counter-id');
		const host = createHost({ key: 'renamed-key', ref: 'counter-id', module: '/assets/renamed.js' });
		document.body.appendChild(host);
		const options = createOptions(reactRuntime, { '/assets/renamed.js': { Counter } });
		await hydrateIslandHosts(options);
		options.importModule.mockImplementation(async () => ({
			helper: () => null,
			RenamedCounter: withIdentity(() => null, 'renamed-counter-id'),
		}));
		await flushTasks();

		await expect(hmrHandler('/assets/renamed.js')!('/assets/renamed.js?t=1')).rejects.toThrow('counter-id');
		expect(renderedComponents.get(host)).toBe(Counter);
		options.runtimeState.observer?.disconnect();
	});
});

function withIdentity<T extends object>(component: T, id: string): T {
	return Object.assign(component, { config: { identity: { id } } });
}

/** Records the component each Island Host last rendered, keyed by host. */
function createRecordingIslandRuntime() {
	const renderedComponents = new Map<HTMLElement, unknown>();
	const readComponent = (tree: unknown) => (tree as { props: { Component: unknown } }).props.Component;
	const reactRuntime = {
		hydrateRoot: (target: HTMLElement, tree: unknown) => {
			renderedComponents.set(target, readComponent(tree));
			(tree as { type: (props: unknown) => unknown }).type((tree as { props: unknown }).props);
			return {
				render: (nextTree: unknown) => renderedComponents.set(target, readComponent(nextTree)),
				unmount: () => {},
			};
		},
		createElement: (type: unknown, props: Record<string, unknown>) => ({ type, props }),
		useEffect: (effect: () => void) => queueMicrotask(effect),
		useLayoutEffect: (effect: () => void) => queueMicrotask(effect),
		useState,
	};
	return { reactRuntime, renderedComponents };
}
