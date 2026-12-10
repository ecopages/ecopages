import { eco, type LayoutProps } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { DocsLayout as KitDocsLayout } from '@ecopages/docs-kit/layouts';
import { CopyForLlm } from '@/components/copy-for-llm';
import { docs } from '@/docs.config';
import { docsCrumbs, docsNav } from '@/lib/content-nav';
import { devCrumbs, devNav } from '@/lib/dev-nav';
import { SiteSearch, VersionChip } from './site-header';

const dependencies = {
	scripts: ['./site.script.ts', { src: './docs-elements.script.ts', ssr: true }],
};

export type DocsLayoutProps = LayoutProps<JsxRenderable> & {
	/** The Site Path of the page; an error page has none. */
	currentPath?: string;
	/** The Site Path of the page's Markdown twin, which Copy for LLM fetches. */
	markdownTwin?: string;
};

/** The layout of a docs page: the kit's, with the docs sidebar, the search palette and Copy for LLM. */
export const DocsLayout = eco.layout<JsxRenderable, DocsLayoutProps>({
	dependencies,
	render: ({ children, currentPath, markdownTwin }) => (
		<KitDocsLayout
			docs={docs}
			nav={docsNav}
			currentPath={currentPath}
			crumbs={docsCrumbs(currentPath)}
			afterBrand={<VersionChip />}
			search={<SiteSearch />}
			pageActions={markdownTwin ? <CopyForLlm llmUrl={docs.urls.href(markdownTwin)} /> : null}
		>
			{children}
		</KitDocsLayout>
	),
});

/**
 * The layout of the developer area: the kit's docs layout with the developer sidebar, which persists apart from the
 * docs one by its own `sidebarId`.
 */
export const DevLayout = eco.layout<JsxRenderable, LayoutProps<JsxRenderable> & { currentPath?: string }>({
	dependencies,
	render: ({ children, currentPath }) => (
		<KitDocsLayout
			docs={docs}
			nav={devNav}
			sidebarId="dev-sidebar"
			currentPath={currentPath}
			crumbs={devCrumbs(currentPath)}
			afterBrand={<VersionChip />}
			search={<SiteSearch />}
		>
			{children}
		</KitDocsLayout>
	),
});

export default DocsLayout;
