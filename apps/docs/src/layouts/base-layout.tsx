import { eco, type LayoutProps } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { BaseLayout as KitBaseLayout } from '@ecopages/docs-kit/layouts';
import { docs } from '@/docs.config';
import { SiteSearch, VersionChip } from './site-header';

export type BaseLayoutProps = LayoutProps<JsxRenderable> & {
	/** Classes for the `<main>` that holds the page. */
	class?: string;
};

/** The layout of the pages outside the docs, such as the homepage: the kit's, with the site's header extras. */
export const BaseLayout = eco.layout<JsxRenderable, BaseLayoutProps>({
	dependencies: {
		scripts: ['./site.script.ts', { src: './site-elements.script.ts', ssr: true }],
	},
	render: ({ children, class: className }) => (
		<KitBaseLayout docs={docs} class={className} afterBrand={<VersionChip />} search={<SiteSearch />}>
			{children}
		</KitBaseLayout>
	),
});

export default BaseLayout;
