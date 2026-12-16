import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { docsBaseLayout } from '@ecopages/docs-kit/layouts';
import { TextPage } from '@/components/text-page';
import { docs } from '@/docs.config';

/**
 * A starting point: replace each paragraph with what is true of your project. A scanner that checks whether a site is
 * run by someone real expects at least 500 characters of specific content here, at `/about`, `/contact` and `/privacy`.
 */
export default eco.page<{}, JsxRenderable>({
	layout: docsBaseLayout(docs),
	metadata: () => ({
		title: `About | ${docs.site.title}`,
		description: `What ${docs.site.title} is, who makes it and where to find the source.`,
		url: '/about',
	}),
	render: () => (
		<TextPage title={`About ${docs.site.title}`}>
			<p>
				{docs.site.title} is a documentation site. Say here what the project is, who it is for and what problem
				it solves, in two or three sentences a stranger can verify against the pages that follow.
			</p>
			<p>
				Name the people or the organization behind it, how to find the source code, and under which licence it
				is published. A reader, or an agent deciding whether to trust this site, looks for a real name and a
				real place to check.
			</p>
			<p>
				This site is built with Ecopages and its docs kit, and every docs page is also available as Markdown
				through the <a href={docs.urls.href(docs.urls.llmsTxt())}>llms.txt</a> index. Delete this paragraph if
				that is no longer true.
			</p>
		</TextPage>
	),
});
