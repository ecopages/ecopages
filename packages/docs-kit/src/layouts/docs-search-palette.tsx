import type { JsxRenderable } from '@ecopages/jsx';
import { RuiCommandPalette } from '@ecopages/radiant-ui/command-palette';
import type { Docs } from '@ecopages/docs-kit/config';
import type { DocsSearchGroupBy } from '@ecopages/docs-kit/search';

export type DocsSearchPaletteProps = {
	docs: Docs;
	/** The localStorage key the palette keeps recent results under; give it one of the site's own. */
	recentStorageKey: string;
	/** The trigger's and the dialog's accessible name. */
	label?: string;
	placeholder?: string;
	/** Groups results under their page, the default, or under their sidebar section. */
	groupBy?: DocsSearchGroupBy;
};

/**
 * The search palette for the layouts' `search` slot: `<docs-search>` around a `RuiCommandPalette`, loading the index
 * from `docs.urls.searchIndex()`.
 *
 * @remarks
 * The site's SSR script imports `@ecopages/radiant-ui/command-palette`, so the trigger is in the server HTML, and a
 * Browser Script without SSR imports `@ecopages/docs-kit/search/docs-search`. `data-eco-persist` keeps the element,
 * its loaded index and the palette's shortcut listener across client navigation.
 */
export function DocsSearchPalette({
	docs,
	recentStorageKey,
	label = 'Search docs',
	placeholder = 'Search the docs',
	groupBy = 'page',
}: DocsSearchPaletteProps): JsxRenderable {
	return (
		<docs-search attr:index-url={docs.urls.searchIndex()} attr:group-by={groupBy} data-eco-persist="docs-search">
			<RuiCommandPalette label={label} placeholder={placeholder} recentStorageKey={recentStorageKey} />
		</docs-search>
	);
}
