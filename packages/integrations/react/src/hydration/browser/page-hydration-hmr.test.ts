import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { getEcoNavigationRuntime } from '@ecopages/core/client';
import {
	cleanupPageRoot,
	clearPageState,
	getMountGeneration,
	getPageState,
	setPageRoot,
	setPageState,
} from './page-runtime.ts';
import { handlePageHmr } from './page-hydration-hmr.ts';
import type { PageHydrationOptions } from './page-hydration.ts';
import { refetchServerRender, type ServerRenderRefetch } from './server-document.ts';

vi.mock('./server-document.ts', () => ({ refetchServerRender: vi.fn() }));

/** Makes the next refetch of the server render merge its head and answer `serverDocument`. */
function serve(serverDocument: unknown): void {
	vi.mocked(refetchServerRender).mockResolvedValueOnce({
		status: 'applied',
		document: serverDocument as Document,
	});
}

let moduleVersion = 0;

/** A document that holds `data` in its page data script, or no script when `data` is left out. */
function documentWithPageData(data?: unknown): Pick<Document, 'getElementById'> {
	return {
		getElementById: (id: string) =>
			id === '__ECO_PAGE_DATA__' && data !== undefined
				? ({ textContent: JSON.stringify(data) } as HTMLElement)
				: null,
	};
}

/** A layout module of its own, which a page update imports without reloading it, as an HMR update does. */
const layoutModuleUrl = `data:text/javascript,${encodeURIComponent('export const SharedLayout = () => null;')}`;

/** Each update imports a new module URL, as a cache-busted HMR update does. */
function pageModuleUrl(source = 'export default () => null;'): string {
	moduleVersion += 1;
	return `data:text/javascript,${encodeURIComponent(`${source} // ${moduleVersion}`)}`;
}

/**
 * Updates a page whose current version uses the plain layout function `SharedLayout`, to a version that passes the
 * layouts `nextLayouts`, a source expression in which `SharedLayout` is the same function.
 */
async function applyUpdate(nextLayouts: string) {
	const { SharedLayout } = (await import(/* @vite-ignore */ layoutModuleUrl)) as { SharedLayout: () => null };
	const reloadCurrentPage = vi.fn(async () => true);
	vi.stubGlobal('window', new EventTarget());
	const navigation = getEcoNavigationRuntime();
	onTestFinished(navigation.register({ owner: 'react-router', reloadCurrentPage }));
	navigation.claimOwnership('react-router');
	const currentPage = Object.assign(() => null, { config: { layouts: [SharedLayout] } });
	const options = {
		Page: currentPage,
		hasRouter: true,
		isMdx: false,
		hmr: {
			importPath: '/page.js',
			getLayouts: (Page: { config?: { layouts?: unknown[] } }) => Page.config?.layouts ?? [],
		},
	} as unknown as PageHydrationOptions;

	const nextPage = [
		`import { SharedLayout } from ${JSON.stringify(layoutModuleUrl)};`,
		`export default Object.assign(() => null, { config: { layouts: ${nextLayouts} } });`,
	].join('\n');
	await handlePageHmr(options, pageModuleUrl(nextPage), getMountGeneration(), vi.fn());
	return reloadCurrentPage;
}

describe('handlePageHmr with the router', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('keeps the navigation cache when the updated page passes the same plain layout function', async () => {
		const reloadCurrentPage = await applyUpdate('[SharedLayout]');

		expect(reloadCurrentPage).toHaveBeenCalledWith(expect.objectContaining({ clearCache: false }));
	});

	it('clears the navigation cache when the updated page passes another layout function', async () => {
		const reloadCurrentPage = await applyUpdate('[() => null]');

		expect(reloadCurrentPage).toHaveBeenCalledWith(expect.objectContaining({ clearCache: true }));
	});
});

describe('handlePageHmr without the router', () => {
	const fetchedDocument = { marker: 'fetched', ...documentWithPageData() };

	afterEach(() => {
		setPageRoot(null);
		clearPageState();
		vi.unstubAllGlobals();
		vi.mocked(refetchServerRender).mockReset();
	});

	async function applyDirectUpdate(refetch: ServerRenderRefetch | undefined, onRender?: () => void) {
		const render = vi.fn();
		const reload = vi.fn();
		setPageRoot({ render, unmount: vi.fn() });
		vi.stubGlobal('window', { location: { href: 'http://localhost/page', pathname: '/page', reload } });
		vi.mocked(refetchServerRender).mockResolvedValueOnce(
			refetch ?? { status: 'applied', document: fetchedDocument as unknown as Document },
		);
		const documentSeenByRender: unknown[] = [];
		render.mockImplementation(() => {
			documentSeenByRender.push(getPageState()?.document);
			onRender?.();
		});
		const options = {
			Page: () => null,
			hasRouter: false,
			isMdx: false,
			hmr: { importPath: '/page.js' },
			createTree: () => 'tree',
		} as unknown as PageHydrationOptions;
		const publishPageState = vi.fn((_options: unknown, _pageData: unknown, serverDocument?: Document) => {
			setPageState({ module: '/page.js', props: {}, document: serverDocument });
		});

		await handlePageHmr(options, pageModuleUrl(), getMountGeneration(), publishPageState);
		return { render, reload, documentSeenByRender };
	}

	function directOptions(createTree: (page: never, data: never) => unknown): PageHydrationOptions {
		return {
			Page: () => null,
			hasRouter: false,
			isMdx: false,
			hmr: { importPath: '/page.js' },
			createTree,
		} as unknown as PageHydrationOptions;
	}

	function openPage(render: () => void): void {
		setPageRoot({ render, unmount: vi.fn() });
		vi.stubGlobal('window', { location: { href: 'http://localhost/page', pathname: '/page' } });
	}

	it('publishes the refetched document as the server HTML source before it renders the new tree', async () => {
		const { render, documentSeenByRender } = await applyDirectUpdate(undefined);

		expect(refetchServerRender).toHaveBeenCalledOnce();
		expect(render).toHaveBeenCalledTimes(1);
		expect(documentSeenByRender).toEqual([fetchedDocument]);
	});

	it('renders the new tree only once the refetch merged the head of the server render', async () => {
		const order: string[] = [];
		vi.mocked(refetchServerRender).mockImplementationOnce(async () => {
			order.push('head merged');
			return { status: 'applied', document: fetchedDocument as unknown as Document };
		});
		const render = vi.fn(() => order.push('render'));
		openPage(render);

		await handlePageHmr(
			directOptions(() => 'tree'),
			pageModuleUrl(),
			getMountGeneration(),
			vi.fn(),
		);

		expect(order).toEqual(['head merged', 'render']);
	});

	it('reloads the document instead of rendering when its head cannot change in place', async () => {
		const { render, reload } = await applyDirectUpdate({ status: 'reload' });

		expect(reload).toHaveBeenCalledOnce();
		expect(render).not.toHaveBeenCalled();
	});

	it('keeps the page when the refetch fails, so the next edit retries', async () => {
		const { render, reload } = await applyDirectUpdate({ status: 'failed' });

		expect(render).not.toHaveBeenCalled();
		expect(reload).not.toHaveBeenCalled();
	});

	it('renders and publishes the page data of the refetched document, not the live one', async () => {
		const render = vi.fn();
		openPage(render);
		const envelope = (moduleUrl: string, count: number) => ({ schemaVersion: 2, moduleUrl, props: { count } });
		vi.stubGlobal('document', documentWithPageData(envelope('/assets/old.js', 1)));
		const refetched = documentWithPageData(envelope('/assets/new.js', 2));
		serve(refetched);
		const setPageState = vi.fn();
		const options = directOptions((_page, data: { props: unknown }) => data.props);

		await handlePageHmr(options, pageModuleUrl(), getMountGeneration(), setPageState);

		expect(setPageState).toHaveBeenCalledWith(
			options,
			{ moduleUrl: '/assets/new.js', props: { count: 2 } },
			refetched,
		);
		expect(render).toHaveBeenCalledWith({ count: 2 });
	});

	it('renders the refetched document with its tiers', async () => {
		const render = vi.fn();
		openPage(render);
		serve(
			documentWithPageData({
				schemaVersion: 2,
				moduleUrl: '/assets/page.js',
				props: { count: 2 },
				tiers: [{ user: 'Ada' }],
			}),
		);
		const createTree = vi.fn((_page: unknown, data: { tiers?: unknown }) => data.tiers);

		await handlePageHmr(directOptions(createTree), pageModuleUrl(), getMountGeneration(), vi.fn());

		expect(createTree).toHaveBeenCalledWith(expect.anything(), {
			moduleUrl: '/assets/page.js',
			props: { count: 2 },
			tiers: [{ user: 'Ada' }],
		});
		expect(render).toHaveBeenCalledWith([{ user: 'Ada' }]);
	});

	it('does not render a refetched document whose page data is not JSON, so the next edit retries', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const render = vi.fn();
		openPage(render);
		serve({ getElementById: () => ({ textContent: '{not json' }) });

		await handlePageHmr(
			directOptions(() => 'tree'),
			pageModuleUrl(),
			getMountGeneration(),
			vi.fn(),
		);

		expect(render).not.toHaveBeenCalled();
		expect(error).toHaveBeenCalledWith(
			expect.stringContaining('Failed to hot-reload'),
			expect.objectContaining({
				message: expect.stringContaining('not valid JSON'),
				cause: expect.any(SyntaxError),
			}),
		);
	});

	it('drops an update that a newer one overtook while it refetched', async () => {
		const render = vi.fn();
		openPage(render);
		const releases: Array<() => void> = [];
		vi.mocked(refetchServerRender).mockImplementation(
			() =>
				new Promise((resolve) => {
					releases.push(() => resolve({ status: 'applied', document: documentWithPageData() as Document }));
				}),
		);
		const options = directOptions((page: { tag?: string }) => page.tag);
		const update = (tag: string) =>
			handlePageHmr(
				options,
				`data:text/javascript,${encodeURIComponent(`export default Object.assign(() => null, { tag: '${tag}' });`)}`,
				getMountGeneration(),
				vi.fn(),
			);

		const first = update('first');
		await vi.waitFor(() => expect(releases).toHaveLength(1));
		const second = update('second');
		await vi.waitFor(() => expect(releases).toHaveLength(2));
		releases[1]!();
		releases[0]!();
		await Promise.all([first, second]);

		expect(render).toHaveBeenCalledTimes(1);
		expect(render).toHaveBeenCalledWith('second');
	});
});

it('hydrates and cleans up a Page without adding a window channel', async () => {
	const { startPageHydration } = await import('./page-hydration.ts');
	const root = { render: vi.fn(), unmount: vi.fn() };
	const pageWindow = Object.assign(new EventTarget(), { location: { pathname: '/', search: '' } });
	vi.stubGlobal('window', pageWindow);
	vi.stubGlobal('document', {
		...documentWithPageData(),
		body: { childNodes: [], querySelectorAll: () => [], removeAttribute: vi.fn() },
	});

	startPageHydration({
		pageModuleUrl: '/page.js',
		Page: () => null,
		runtime: { hydrateRoot: () => root },
		createTree: () => null,
		hasRouter: false,
		isMdx: false,
		hmr: { importPath: '/page.js' },
	});
	await null;

	expect(Object.getOwnPropertyNames(window)).not.toContain('__ECO_PAGES__');
	cleanupPageRoot();
	expect(root.unmount).toHaveBeenCalledOnce();
	expect(Object.getOwnPropertyNames(window)).not.toContain('__ECO_PAGES__');
});
