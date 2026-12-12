import path from 'node:path';
import { defineConfig } from '@ecopages/core/config';
import { withDocs } from '@ecopages/docs-kit/app';
import { lightningCssProcessorPlugin } from '@ecopages/lightningcss-processor';
import { tailwindV4Preset } from '@ecopages/lightningcss-processor/presets/tailwind-v4';
import { docs } from './src/docs.config';
import { obsidianIngestPlugin } from './src/lib/obsidian';
import { LLM_WIKI_ORIGIN } from './src/lib/site-origin';
import { remarkWikiLinks } from './src/lib/wiki/remark-links';

const appRoot = process.cwd();

const docsConfig = withDocs(
	docs,
	{
		baseUrl: LLM_WIKI_ORIGIN,
		additionalWatchPaths: ['src/lib'],
		processors: [
			lightningCssProcessorPlugin({
				...tailwindV4Preset({
					referencePath: path.resolve(appRoot, 'src/styles/tailwind.css'),
				}),
				targets: ['chrome >= 112', 'safari >= 16.4', 'firefox >= 128'],
			}),
		],
	},
	{ mdx: { remarkPlugins: [remarkWikiLinks] } },
);

/**
 * @remarks
 * The ingest Processor comes first, before the content processor `withDocs()` registers: Processors set up in order,
 * and the content processor scans `src/content/wiki` in its `setup()`, which ingest fills from the vault.
 */
export default defineConfig({
	...docsConfig,
	processors: [obsidianIngestPlugin(), ...(docsConfig.processors ?? [])],
});
