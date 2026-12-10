import { eco, type LayoutProps } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { BaseLayout as KitBaseLayout, DocsSearchPalette } from '@ecopages/docs-kit/layouts';
import { docs } from '@/docs.config';

/** The layout of the pages outside the docs: the kit's, with the site's docs config and the search palette. */
export const BaseLayout = eco.layout<JsxRenderable, LayoutProps<JsxRenderable>>({
	dependencies: {
		scripts: ['./site.script.ts', { src: './site-elements.script.ts', ssr: true }],
	},
	render: ({ children }) => (
		<KitBaseLayout docs={docs} search={<DocsSearchPalette docs={docs} recentStorageKey="docs-starter:search" />}>
			{children}
		</KitBaseLayout>
	),
});

export default BaseLayout;
