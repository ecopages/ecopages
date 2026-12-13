/**
 * The kit's fixed wording, for a site whose content is not called docs, such as a wiki. Each key is optional and
 * defaults to {@link DEFAULT_DOCS_LABELS}.
 */
export type DocsLabels = {
	/** The breadcrumb that links the first page, and the not-found page's button to it. */
	docs?: string;
	/** The not-found page's link to the first page, in its HTML and in `/404.md`. */
	docsIndex?: string;
	/** The note beside `llms.txt` in `/404.md`. */
	llmsTxtNote?: string;
	/** The search palette's trigger and dialog name. */
	searchLabel?: string;
	/** The search palette's input placeholder. */
	searchPlaceholder?: string;
	/** The sidebar's accessible name. */
	navigation?: string;
	/** The sidebar toggle that opens it on small screens. */
	openNavigation?: string;
	/** The sidebar toggle that closes it on small screens. */
	closeNavigation?: string;
	/** The version picker's accessible name, before the current version. */
	versionPicker?: string;
	/** The banner of a snapshot older than the current version. */
	outdatedVersion?: string;
	/** The banner of a snapshot ahead of the current version. */
	unreleasedVersion?: string;
	/** The banner's link to the same page on the current docs. */
	currentVersion?: string;
};

/**
 * The kit's wording when `labels` leaves a key out.
 *
 * @remarks
 * Kept apart from the option checks, which import Node's path module, since `buildDocsCrumbs()` reads it in the
 * browser too.
 */
export const DEFAULT_DOCS_LABELS: Readonly<Required<DocsLabels>> = {
	docs: 'Docs',
	docsIndex: 'Documentation index',
	llmsTxtNote: 'every page of the docs, listed for agents',
	searchLabel: 'Search docs',
	searchPlaceholder: 'Search the docs',
	navigation: 'Documentation navigation',
	openNavigation: 'Open documentation navigation',
	closeNavigation: 'Close documentation navigation',
	versionPicker: 'Version',
	outdatedVersion: 'You are reading the docs of an older version.',
	unreleasedVersion: 'You are reading the docs of an unreleased version.',
	currentVersion: 'Read the current version',
};
