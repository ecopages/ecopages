import type { JsxRenderable } from '@ecopages/jsx';
import { RuiCommandPalette } from '@ecopages/radiant-ui/command-palette';
import { DOCS_SEARCH_DEFAULTS, type Docs } from '@ecopages/docs-kit/config';
import type { DocsSearchGroupBy } from '@ecopages/docs-kit/search';

export type DocsSearchPaletteProps = {
	docs: Docs;
	/**
	 * The localStorage key the palette keeps recent results under: `features.search.recentStorageKey` by default, with
	 * `:<index>` after it for a palette with its own `index`, so each index keeps its own recents.
	 */
	recentStorageKey?: string;
	/** The trigger's and the dialog's accessible name, `docs.labels.searchLabel` by default. */
	label?: string;
	/** `docs.labels.searchPlaceholder` by default. */
	placeholder?: string;
	/** Groups results under their page or under their sidebar section; `features.search.groupBy` by default. */
	groupBy?: DocsSearchGroupBy;
	/** The Site Path of the index the palette searches; `docs.urls.searchIndex()`, the docs index, when left out. */
	index?: string;
};

/**
 * The search palette for the layouts' `search` slot: `<docs-search>` around a `RuiCommandPalette`, loading the index
 * from `docs.urls.searchIndex()` or from `index`.
 *
 * @remarks
 * `@ecopages/docs-kit/elements`, the site's SSR script, registers the command palette, so the trigger is in the
 * server HTML, and `@ecopages/docs-kit/client` registers `<docs-search>` in the browser. `data-eco-persist` keeps the
 * element, its loaded index and the palette's shortcut listener across client navigation, so a palette with its own
 * `index` persists under an id that names it: a client navigation between two indexes swaps in the other palette, and
 * its index, instead of keeping an element that searches the first. On a snapshot of the `versions` feature the
 * default recents key ends in the snapshot's id, so a recent result never links into another version.
 */
export function DocsSearchPalette({
	docs,
	recentStorageKey,
	label = docs.labels.searchLabel,
	placeholder = docs.labels.searchPlaceholder,
	groupBy,
	index,
}: DocsSearchPaletteProps): JsxRenderable {
	const defaults = docs.features.search || DOCS_SEARCH_DEFAULTS;
	const build = docs.urls.buildVersion();
	const defaultKey = index ? `${defaults.recentStorageKey}:${index}` : defaults.recentStorageKey;
	const recents = recentStorageKey ?? (build.kind === 'snapshot' ? `${defaultKey}:${build.id}` : defaultKey);
	return (
		<docs-search
			attr:index-url={index ? docs.urls.href(index) : docs.urls.searchIndex()}
			attr:group-by={groupBy ?? defaults.groupBy}
			data-eco-persist={index ? `docs-search:${index}` : 'docs-search'}
		>
			<RuiCommandPalette label={label} placeholder={placeholder} recentStorageKey={recents} />
		</docs-search>
	);
}
