import { eco, withBasePath } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';

export type WikiSourcesProps = {
	/** Source names from the page's `sources` frontmatter, each served at `/sources/<name>.md`. */
	sources: readonly string[];
};

/**
 * The raw sources a wiki page cites, below its body.
 *
 * @remarks
 * Marked `data-toc-exclude`, so the table of contents lists only the page's own headings.
 */
export const WikiSources = eco.component<WikiSourcesProps, JsxRenderable>({
	dependencies: {
		stylesheets: ['./wiki-sources.css'],
	},
	render: ({ sources }) =>
		sources.length === 0 ? null : (
			<section class="wiki-sources" aria-label="Sources" data-toc-exclude>
				<h2>Sources</h2>
				<ul>
					{sources.map((name) => (
						<li>
							<a href={withBasePath(`/sources/${name}.md`)} target="_blank" rel="noopener">
								{name}
							</a>
						</li>
					))}
				</ul>
			</section>
		),
});
