import { eco, type LayoutProps } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { DocsLayout as KitDocsLayout, DocsSearchPalette } from '@ecopages/docs-kit/layouts';
import { CopyForLlm } from '@/components/copy-for-llm';
import { docsNav } from '@/content-nav';
import { docs } from '@/docs.config';

export type DocsLayoutProps = LayoutProps<JsxRenderable> & {
	/** The Site Path of the page; an error page has none. */
	currentPath?: string;
	/** The Site Path of the page's Markdown twin, which Copy for LLM fetches. */
	markdownTwin?: string;
};

/** The layout of a docs page: the kit's, with the site's nav, the search palette, and Copy for LLM beside the breadcrumb. */
export const DocsLayout = eco.layout<JsxRenderable, DocsLayoutProps>({
	dependencies: {
		scripts: ['./site.script.ts', { src: './docs-elements.script.ts', ssr: true }],
	},
	render: ({ children, currentPath, markdownTwin }) => (
		<KitDocsLayout
			docs={docs}
			nav={docsNav}
			currentPath={currentPath}
			search={<DocsSearchPalette docs={docs} recentStorageKey="docs-starter:search" />}
			pageActions={markdownTwin ? <CopyForLlm llmUrl={docs.urls.href(markdownTwin)} /> : null}
		>
			{children}
		</KitDocsLayout>
	),
});

export default DocsLayout;
