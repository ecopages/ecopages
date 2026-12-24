import { RadiantElement, customElement, onEvent } from '@ecopages/radiant';
import type { JsxCustomElementAttributes } from '@ecopages/jsx';
import type { DocsSearch } from '@ecopages/docs-kit/search/docs-search';

const CATALOG_SEARCH_HERO_TAG = 'catalog-search-hero';

@customElement(CATALOG_SEARCH_HERO_TAG)
export class CatalogSearchHeroElement extends RadiantElement {
	/** The palette opens with either key; the server cannot know which one the visitor's keyboard has. */
	override connectedCallback(): void {
		super.connectedCallback();
		if (!/Mac|iP(hone|ad|od)/u.test(navigator.platform)) this.querySelector('kbd')!.textContent = 'Ctrl K';
	}

	/** Opens the header's palette, so the page keeps one search and one shortcut listener. */
	@onEvent({ selector: 'button', type: 'click' })
	onSearchClick(): void {
		document.querySelector<DocsSearch>('docs-search')?.open();
	}
}

export type CatalogSearchHeroElementProps = {
	id?: string;
};

declare module '@ecopages/jsx' {
	interface JsxCustomIntrinsicElements {
		'catalog-search-hero': JsxCustomElementAttributes<CatalogSearchHeroElement, CatalogSearchHeroElementProps>;
	}
}
