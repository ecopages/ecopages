import { eco } from '@ecopages/core';
import { docsPage } from '@ecopages/docs-kit/page';
import type { JsxRenderable } from '@ecopages/jsx';
import * as content from 'ecopages:content/wiki';
import * as server from 'ecopages:content/wiki/server';
import { WikiSources } from '@/components/wiki-sources';
import type { WikiContentEntry } from '@/content/wiki';
import { docs } from '@/docs.config';
import { WIKI_LAYOUT_OPTIONS } from '@/layouts/wiki-layout-options';

const wikiPage = docsPage(docs, content, server, { layout: WIKI_LAYOUT_OPTIONS });

/** The sources a wiki page cites, from its frontmatter. */
function sourcesOf(slug: string): string[] {
	const entry = content.entries.find((candidate) => candidate.slug === slug) as WikiContentEntry | undefined;
	return entry?.sources ?? [];
}

/**
 * Every wiki page, at `/wiki/<category>/<page>`: the kit's docs Page, with the page's cited sources below its body.
 */
export default eco.page({
	...wikiPage,
	render: async (props) => (
		<>
			{(await wikiPage.render(props)) as JsxRenderable}
			<WikiSources sources={sourcesOf(props.slug)} />
		</>
	),
});
