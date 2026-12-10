import { getEcoNavigationRuntime, isSamePageHashNavigationHref } from '@ecopages/core/client';
import type {
	CommandPaletteItem,
	RuiCommandPalette,
	RuiCommandPaletteSelectDetail,
} from '@ecopages/radiant-ui/command-palette';
import { toPaletteItems, type DocsSearchGroupBy } from './palette-items.ts';
import type { SearchIndex, SearchProvider } from './types.ts';

/**
 * Opens `href` the way a link to it would: a fragment of the current page scrolls to its heading, another page goes
 * through the client router that owns the document, and a page with no router loads normally.
 */
async function navigate(href: string): Promise<void> {
	const url = new URL(href, window.location.href);
	if (isSamePageHashNavigationHref(url.href)) {
		if (window.location.hash === url.hash)
			document.getElementById(decodeURIComponent(url.hash.slice(1)))?.scrollIntoView();
		else window.location.hash = url.hash;
		return;
	}
	const handled = await getEcoNavigationRuntime().requestNavigation({ href: url.href, direction: 'forward' });
	if (!handled) window.location.assign(url.href);
}

async function fetchIndex(url: string): Promise<string> {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`[@ecopages/docs-kit] ${url} answered ${response.status}.`);
	return response.text();
}

/**
 * `<docs-search>`: site search on the `<rui-command-palette>` it wraps, which renders the trigger, the dialog and the
 * results.
 *
 * ```tsx
 * <docs-search attr:index-url={docs.urls.searchIndex()} data-eco-persist="docs-search">
 * 	<RuiCommandPalette label="Search docs" recentStorageKey="my-docs:search" />
 * </docs-search>
 * ```
 *
 * @remarks
 * On the palette's first search it fetches `index-url` and loads it with {@link DocsSearch.loadProvider}, then
 * searches in memory; a failed load is not kept, so the palette's Retry fetches again. Results are grouped by page,
 * or by sidebar section with `group-by="section"`, and a section result links to its heading. Choosing one navigates
 * as a link would, through the client router, since the palette never navigates.
 *
 * Mark it `data-eco-persist` so browser-router keeps the element, its loaded index and the palette's one shortcut
 * listener across page swaps. Recents are the palette's: give `recentStorageKey` a key of the site's own. Import this
 * module from a browser script only: it defines the element on load.
 */
export class DocsSearch extends HTMLElement {
	/** Loads the provider that wrote the index, on the palette's first search. Defaults to MiniSearch. */
	loadProvider: () => Promise<SearchProvider> = async () => (await import('./minisearch.ts')).miniSearchProvider;

	private index: Promise<SearchIndex> | null = null;

	private palette: RuiCommandPalette | null = null;

	get indexUrl(): string {
		return this.getAttribute('index-url') ?? '';
	}

	get groupBy(): DocsSearchGroupBy {
		return this.getAttribute('group-by') === 'section' ? 'section' : 'page';
	}

	connectedCallback(): void {
		this.addEventListener('rui-select', this.onSelect);
		void this.connectPalette();
	}

	disconnectedCallback(): void {
		this.removeEventListener('rui-select', this.onSelect);
	}

	/** Opens the palette, for a second control that starts a search. */
	open(): void {
		this.palette?.open();
	}

	/** The palette items for `query`. */
	async search(query: string): Promise<CommandPaletteItem[]> {
		const index = await this.loadIndex();
		return toPaletteItems(index.search(query), this.groupBy);
	}

	/**
	 * @remarks
	 * The palette's class may be defined after this one, and a property set before the upgrade would shadow its
	 * accessor, so `search` is set once the palette is defined.
	 */
	private async connectPalette(): Promise<void> {
		await customElements.whenDefined('rui-command-palette');
		const palette = this.querySelector('rui-command-palette');
		if (!palette) {
			throw new Error('[@ecopages/docs-kit] <docs-search> needs a <rui-command-palette> child.');
		}
		palette.search = (query) => this.search(query);
		this.palette = palette;
	}

	private loadIndex(): Promise<SearchIndex> {
		if (!this.index) {
			const loading = Promise.all([fetchIndex(this.indexUrl), this.loadProvider()]).then(([content, provider]) =>
				provider.load(content),
			);
			loading.catch(() => {
				if (this.index === loading) this.index = null;
			});
			this.index = loading;
		}
		return this.index;
	}

	private readonly onSelect = (event: Event): void => {
		const { item } = (event as CustomEvent<RuiCommandPaletteSelectDetail>).detail;
		if (item.href) void navigate(item.href);
	};
}

if (!customElements.get('docs-search')) customElements.define('docs-search', DocsSearch);

declare global {
	interface HTMLElementTagNameMap {
		'docs-search': DocsSearch;
	}
}
