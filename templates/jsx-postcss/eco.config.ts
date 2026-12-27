import path from 'node:path';
import { defineConfig } from '@ecopages/core/config';
import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';
import { imageProcessorPlugin } from '@ecopages/image-processor';
import { postcssProcessorPlugin } from '@ecopages/postcss-processor';
import { tailwindV4Preset } from '@ecopages/postcss-processor/presets/tailwind-v4';
import { siteOrigin } from './src/lib/site-origin';

const appRoot = process.cwd();

export default defineConfig({
	baseUrl: siteOrigin,
	integrations: [
		ecopagesJsxPlugin({
			radiant: true,
			mdx: {},
		}),
	],
	processors: [
		postcssProcessorPlugin(
			tailwindV4Preset({
				referencePath: path.resolve(appRoot, 'src/styles/tailwind.css'),
			}),
		),
		imageProcessorPlugin(),
	],
});
