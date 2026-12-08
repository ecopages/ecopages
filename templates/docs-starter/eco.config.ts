import path from 'node:path';
import { defineConfig } from '@ecopages/core/config';
import { contentProcessorPlugin } from '@ecopages/content-processor/plugin';
import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';
import { lightningCssProcessorPlugin } from '@ecopages/lightningcss-processor';
import { tailwindV4Preset } from '@ecopages/lightningcss-processor/presets/tailwind-v4';
import { docs } from './src/docs.config';
import { configuredSiteOrigin } from './src/lib/docs/site-meta';

const appRoot = process.cwd();

export default defineConfig({
	baseUrl: configuredSiteOrigin(),
	sitemap: {
		enabled: true,
		extraUrls: docs.sitemap.extraUrls,
		exclude: ['/404', '/500'],
	},
	defaultMetadata: {
		title: 'Docs starter',
		description: 'An Ecopages docs template with MDX pages, sidebar navigation, and a theme toggle.',
		image: '/assets/images/default-og.png',
	},
	integrations: [
		ecopagesJsxPlugin({
			extensions: ['.tsx'],
			mdx: docs.mdx,
		}),
	],
	additionalWatchPaths: ['src/content', 'src/lib/docs', 'src/layouts/docs-layout'],
	processors: [
		lightningCssProcessorPlugin({
			...tailwindV4Preset({
				referencePath: path.resolve(appRoot, 'src/styles/tailwind.css'),
			}),
			targets: ['chrome >= 112', 'safari >= 16.4', 'firefox >= 128'],
		}),
		contentProcessorPlugin({
			options: { collections: docs.collections },
		}),
	],
});
