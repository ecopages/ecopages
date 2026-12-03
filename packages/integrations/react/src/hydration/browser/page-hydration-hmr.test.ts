import { afterEach, describe, expect, it, vi } from 'vitest';
import { handlePageHmr } from './page-hydration-hmr.ts';
import type { PageHydrationOptions } from './page-hydration.ts';
import { applyServerHead } from './server-document.ts';

vi.mock('./server-document.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('./server-document.ts')>()),
	applyServerHead: vi.fn(async () => true),
}));

type TestGlobal = {
	window?: unknown;
};

const testGlobal = globalThis as unknown as TestGlobal;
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
	const reloadCurrentPage = vi.fn();
	testGlobal.window = {
		__ECO_PAGES__: {
			navigation: { getOwnerState: () => ({ owner: 'react-router' }), reloadCurrentPage },
			react: { mountGeneration: 0 },
		},
	};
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
	await handlePageHmr(options, pageModuleUrl(nextPage), 0, vi.fn());
	return reloadCurrentPage;
}

describe('handlePageHmr with the router', () => {
	afterEach(() => {
		delete testGlobal.window;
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
		delete testGlobal.window;
		vi.unstubAllGlobals();
	});

	async function applyDirectUpdate(response: { ok: boolean; status: number }, onRender?: () => void) {
		const render = vi.fn();
		const reload = vi.fn();
		const runtime = {
			react: { mountGeneration: 0, pageRoot: { render } },
			page: undefined as { document?: unknown } | undefined,
		};
		testGlobal.window = {
			__ECO_PAGES__: runtime,
			location: { href: 'http://localhost/page', pathname: '/page', reload },
		};
		const fetchMock = vi.fn(async () => ({ ...response, text: async () => '<html></html>' }));
		vi.stubGlobal('fetch', fetchMock);
		vi.stubGlobal(
			'DOMParser',
			class {
				parseFromString = () => fetchedDocument;
			},
		);
		const documentSeenByRender: unknown[] = [];
		render.mockImplementation(() => {
			documentSeenByRender.push(runtime.page?.document);
			onRender?.();
		});
		const options = {
			Page: () => null,
			hasRouter: false,
			isMdx: false,
			hmr: { importPath: '/page.js' },
			createTree: () => 'tree',
		} as unknown as PageHydrationOptions;
		const setPageState = vi.fn(() => {
			runtime.page = {};
		});

		await handlePageHmr(options, pageModuleUrl(), 0, setPageState);
		return { render, reload, fetchMock, documentSeenByRender };
	}

	it('publishes the fetched document as the server HTML source before it renders the new tree', async () => {
		const { render, fetchMock, documentSeenByRender } = await applyDirectUpdate({ ok: true, status: 200 });

		expect(fetchMock).toHaveBeenCalledWith('http://localhost/page', expect.anything());
		expect(render).toHaveBeenCalledTimes(1);
		expect(documentSeenByRender).toEqual([fetchedDocument]);
	});

	it('applies the head of the fetched document before it renders the new tree', async () => {
		const order: unknown[] = [];
		vi.mocked(applyServerHead).mockImplementationOnce(async (serverDocument) => {
			order.push(serverDocument);
			return true;
		});
		const { render } = await applyDirectUpdate({ ok: true, status: 200 }, () => order.push('render'));

		expect(render).toHaveBeenCalledTimes(1);
		expect(order).toHaveLength(2);
		expect(order[0]).toBe(fetchedDocument);
		expect(order[1]).toBe('render');
	});

	it('reloads the document instead of rendering when its head cannot change in place', async () => {
		vi.mocked(applyServerHead).mockResolvedValueOnce(false);
		const { render, reload } = await applyDirectUpdate({ ok: true, status: 200 });

		expect(reload).toHaveBeenCalledOnce();
		expect(render).not.toHaveBeenCalled();
	});

	it('renders and publishes the page data of the fetched document, not the live one', async () => {
		const render = vi.fn();
		const runtime = {
			react: { mountGeneration: 0, pageRoot: { render } },
			page: undefined as unknown,
		};
		testGlobal.window = { __ECO_PAGES__: runtime, location: { href: 'http://localhost/page', pathname: '/page' } };
		const envelope = (moduleUrl: string, count: number) => ({
			schemaVersion: 2,
			moduleUrl,
			props: { count },
		});
		vi.stubGlobal('document', documentWithPageData(envelope('/assets/old.js', 1)));
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => ({ ok: true, status: 200, text: async () => '<html></html>' })),
		);
		vi.stubGlobal(
			'DOMParser',
			class {
				parseFromString = () => documentWithPageData(envelope('/assets/new.js', 2));
			},
		);
		const setPageState = vi.fn();
		const createTree = vi.fn((_page: unknown, data: { props: unknown }) => data.props);
		const options = {
			Page: () => null,
			hasRouter: false,
			isMdx: false,
			hmr: { importPath: '/page.js' },
			createTree,
		} as unknown as PageHydrationOptions;

		await handlePageHmr(options, pageModuleUrl(), 0, setPageState);

		expect(setPageState).toHaveBeenCalledWith(options, { moduleUrl: '/assets/new.js', props: { count: 2 } });
		expect(render).toHaveBeenCalledWith({ count: 2 });
	});

	it('renders the fetched document with its tiers', async () => {
		const render = vi.fn();
		vi.stubGlobal('window', {
			__ECO_PAGES__: { react: { mountGeneration: 0, pageRoot: { render } } },
			location: { href: 'http://localhost/page', pathname: '/page' },
		});
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => ({ ok: true, status: 200, text: async () => '<html></html>' })),
		);
		vi.stubGlobal(
			'DOMParser',
			class {
				parseFromString() {
					return documentWithPageData({
						schemaVersion: 2,
						moduleUrl: '/assets/page.js',
						props: { count: 2 },
						tiers: [{ user: 'Ada' }],
					});
				}
			},
		);
		const createTree = vi.fn((_page: unknown, data: { tiers?: unknown }) => data.tiers);
		const options = {
			Page: () => null,
			hasRouter: false,
			isMdx: false,
			hmr: { importPath: '/page.js' },
			createTree,
		} as unknown as PageHydrationOptions;

		await handlePageHmr(options, pageModuleUrl(), 0, vi.fn());

		expect(createTree).toHaveBeenCalledWith(expect.anything(), {
			moduleUrl: '/assets/page.js',
			props: { count: 2 },
			tiers: [{ user: 'Ada' }],
		});
		expect(render).toHaveBeenCalledWith([{ user: 'Ada' }]);
	});

	it('does not render a fetched document whose page data is not JSON, so the next edit retries', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const render = vi.fn();
		testGlobal.window = {
			__ECO_PAGES__: { react: { mountGeneration: 0, pageRoot: { render } } },
			location: { href: 'http://localhost/page', pathname: '/page' },
		};
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => ({ ok: true, status: 200, text: async () => '<html></html>' })),
		);
		vi.stubGlobal(
			'DOMParser',
			class {
				parseFromString = () => ({
					getElementById: () => ({ textContent: '{not json' }),
				});
			},
		);
		const options = {
			Page: () => null,
			hasRouter: false,
			isMdx: false,
			hmr: { importPath: '/page.js' },
			createTree: () => 'tree',
		} as unknown as PageHydrationOptions;

		await handlePageHmr(options, pageModuleUrl(), 0, vi.fn());

		expect(render).not.toHaveBeenCalled();
		expect(error).toHaveBeenCalledWith(
			expect.stringContaining('Failed to hot-reload'),
			expect.objectContaining({
				message: expect.stringContaining('not valid JSON'),
				cause: expect.any(SyntaxError),
			}),
		);
	});

	it('drops an update that a newer one overtook while it fetched', async () => {
		const render = vi.fn();
		testGlobal.window = {
			__ECO_PAGES__: { react: { mountGeneration: 0, pageRoot: { render } } },
			location: { href: 'http://localhost/page', pathname: '/page' },
		};
		const releases: Array<() => void> = [];
		vi.stubGlobal(
			'fetch',
			vi.fn(
				() =>
					new Promise((resolve) => {
						releases.push(() => resolve({ ok: true, status: 200, text: async () => '' }));
					}),
			),
		);
		vi.stubGlobal(
			'DOMParser',
			class {
				parseFromString = () => documentWithPageData();
			},
		);
		const options = {
			Page: () => null,
			hasRouter: false,
			isMdx: false,
			hmr: { importPath: '/page.js' },
			createTree: (page: { tag?: string }) => page.tag,
		} as unknown as PageHydrationOptions;
		const update = (tag: string) =>
			handlePageHmr(
				options,
				`data:text/javascript,${encodeURIComponent(`export default Object.assign(() => null, { tag: '${tag}' });`)}`,
				0,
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

	it('does not render when the server answers with an error, so the next edit retries', async () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const { render } = await applyDirectUpdate({ ok: false, status: 500 });

		expect(render).not.toHaveBeenCalled();
		expect(error).toHaveBeenCalled();
		error.mockRestore();
	});
});
