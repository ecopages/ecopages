import { globSync } from 'node:fs';
import path from 'node:path';
import { defineConfig } from '@ecopages/core/config';
import { POSTS_CONTENT_DIR, comparePosts, postsFrontmatterSchema } from './src/content/posts';
import { blogMdxPluginOptions } from './src/lib/mdx-plugin-options';
import { contentProcessorPlugin } from '@ecopages/content-processor/plugin';
import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';
import { imageProcessorPlugin } from '@ecopages/image-processor';
import { lightningCssProcessorPlugin } from '@ecopages/lightningcss-processor';
import { tailwindV4Preset } from '@ecopages/lightningcss-processor/presets/tailwind-v4';
import { solidPlugin } from '@ecopages/solid';
import { siteOrigin } from './src/lib/site-origin';

const appRoot = process.cwd();

/** The server renders each post per request, and the sitemap lists only static Pages by itself. */
const postPaths = globSync('*.mdx', { cwd: path.resolve(appRoot, 'src', POSTS_CONTENT_DIR) }).map(
	(file) => `/posts/${encodeURIComponent(path.basename(file, '.mdx'))}/`,
);

export default defineConfig({
	baseUrl: siteOrigin,
	sitemap: {
		enabled: true,
		extraUrls: ['/rss.xml', ...postPaths],
		exclude: ['/404', '/500'],
	},
	integrations: [
		solidPlugin(),
		ecopagesJsxPlugin({
			extensions: ['.eco.tsx'],
			mdx: blogMdxPluginOptions,
		}),
	],
	processors: [
		contentProcessorPlugin({
			options: {
				collections: {
					posts: {
						contentDir: POSTS_CONTENT_DIR,
						schema: postsFrontmatterSchema,
						orderBy: comparePosts,
						entryType: './src/content/posts#PostFrontmatter',
						images: ['image'],
					},
				},
			},
		}),
		imageProcessorPlugin(),
		lightningCssProcessorPlugin({
			...tailwindV4Preset({
				referencePath: path.resolve(appRoot, 'src/styles/tailwind.css'),
			}),
			targets: ['chrome >= 112', 'safari >= 16.4', 'firefox >= 128'],
		}),
	],
});
