import { ECOPAGES_GITHUB } from '@/docs.config';

/** Lists the `sources:` of a developer page, each linked to the `next` branch on GitHub. */
export const DevSources = ({ sources }: { sources: string[] }) => (
	<>
		<h2 id="sources">Sources</h2>
		<p>This page describes the code below.</p>
		<ul>
			{sources.map((source) => (
				<li>
					<a href={`${ECOPAGES_GITHUB}/${source.endsWith('/') ? 'tree' : 'blob'}/next/${source}`}>
						<code>{source}</code>
					</a>
				</li>
			))}
		</ul>
	</>
);
