import { getEcoNavigationRuntime } from '@ecopages/core/client';
import '@ecopages/radiant-ui/command-palette';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DocsSearch } from './docs-search.ts';
import { miniSearchProvider } from './minisearch.ts';
import type { SearchRecord } from './types.ts';

const records: SearchRecord[] = [
	{
		id: 'reference/deployment',
		url: '/docs/reference/deployment',
		anchor: '',
		page: 'Deployment',
		heading: 'Deployment',
		text: 'Ship the site to any host.',
		section: 'Reference',
	},
	{
		id: 'reference/deployment#static-hosts',
		url: '/docs/reference/deployment',
		anchor: 'static-hosts',
		page: 'Deployment',
		heading: 'Static hosts',
		text: 'Upload the client folder to a static host.',
		section: 'Reference',
	},
	{
		id: 'guides/hosting',
		url: '/docs/guides/hosting',
		anchor: '',
		page: 'Hosting',
		heading: 'Hosting',
		text: 'Pick a host.',
		section: 'Guides',
	},
];

const index = miniSearchProvider.write(records);

async function mount(attributes = ''): Promise<DocsSearch> {
	document.body.innerHTML = `<docs-search index-url="/search-index.json" ${attributes}><rui-command-palette></rui-command-palette></docs-search>`;
	const element = document.querySelector('docs-search')!;
	await vi.waitFor(() => expect(document.querySelector('rui-command-palette')!.search).toBeTypeOf('function'));
	return element;
}

function stubIndex(...responses: (() => Promise<Response>)[]) {
	const fetch = vi.fn<typeof globalThis.fetch>();
	for (const response of responses) fetch.mockImplementationOnce(response);
	fetch.mockImplementation(async () => new Response(index));
	vi.stubGlobal('fetch', fetch);
	return fetch;
}

function select(href: string): void {
	document
		.querySelector('rui-command-palette')!
		.dispatchEvent(
			new CustomEvent('rui-select', { bubbles: true, detail: { item: { id: href, label: href, href } } }),
		);
}

let unregisterRouter: (() => void) | undefined;

function registerRouter(navigate: () => Promise<boolean>): void {
	unregisterRouter = getEcoNavigationRuntime().register({ owner: 'browser-router', navigate });
}

afterEach(() => {
	unregisterRouter?.();
	unregisterRouter = undefined;
	document.body.innerHTML = '';
	history.replaceState(null, '', '/');
});

describe('<docs-search>', () => {
	it('fetches the index on the first search only, and groups results by page with sections at their heading', async () => {
		const fetch = stubIndex();
		const search = await mount();

		expect(fetch).not.toHaveBeenCalled();
		const items = await document.querySelector('rui-command-palette')!.search!('host', {
			signal: new AbortController().signal,
		});
		await search.search('deployment');

		expect(fetch).toHaveBeenCalledExactlyOnceWith('/search-index.json');
		expect(items.map(({ group, label, href }) => ({ group, label, href }))).toEqual(
			expect.arrayContaining([
				{ group: 'Deployment', label: 'Static hosts', href: '/docs/reference/deployment#static-hosts' },
				{ group: 'Hosting', label: 'Hosting', href: '/docs/guides/hosting' },
			]),
		);
	});

	it('groups results by sidebar section, naming the page of a section result, with group-by="section"', async () => {
		stubIndex();
		const search = await mount('group-by="section"');

		expect((await search.search('static hosts'))[0]).toMatchObject({
			group: 'Reference',
			label: 'Deployment: Static hosts',
		});
	});

	it('fetches the index again after a failed load', async () => {
		const fetch = stubIndex(async () => new Response('', { status: 503 }));
		const search = await mount();

		await expect(search.search('host')).rejects.toThrow('/search-index.json answered 503');
		expect(await search.search('host')).not.toEqual([]);
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	it('opens another page through the client router that owns the document', async () => {
		stubIndex();
		await mount();
		const navigate = vi.fn(async () => true);
		registerRouter(navigate);

		select('/docs/reference/deployment#static-hosts');

		await vi.waitFor(() =>
			expect(navigate).toHaveBeenCalledWith({
				href: `${location.origin}/docs/reference/deployment#static-hosts`,
				direction: 'forward',
			}),
		);
	});

	it('scrolls to a heading of the current page through its fragment, without asking the router', async () => {
		stubIndex();
		await mount();
		const navigate = vi.fn(async () => true);
		registerRouter(navigate);

		select(`${location.pathname}#static-hosts`);

		expect(location.hash).toBe('#static-hosts');
		expect(navigate).not.toHaveBeenCalled();
	});
});
