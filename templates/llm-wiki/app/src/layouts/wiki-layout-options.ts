import type { DocsCrumb } from '@ecopages/docs-kit/components';

/**
 * The layout options every wiki layout shares, the wiki pages', the catalog's and the error pages': the sidebar's
 * persist id, and the Home crumb that starts each trail at the catalog, before the kit's Wiki crumb.
 */
export const WIKI_LAYOUT_OPTIONS = {
	sidebarId: 'wiki-sidebar',
	home: { label: 'Home', href: '/' } satisfies DocsCrumb,
};
