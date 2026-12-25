import path from 'node:path';
import { defineConfig } from '@ecopages/core/config';
import { imageProcessorPlugin } from '@ecopages/image-processor';
import { postcssProcessorPlugin } from '@ecopages/postcss-processor';
import { tailwindV4Preset } from '@ecopages/postcss-processor/presets/tailwind-v4';
import { reactPlugin } from '@ecopages/react';
import { ecoRouter } from '@ecopages/react-router';
import { siteOrigin } from './src/lib/site-origin';

export default defineConfig({
	baseUrl: siteOrigin,
	integrations: [reactPlugin({ router: ecoRouter(), mdx: {} })],
	processors: [
		imageProcessorPlugin(),
		postcssProcessorPlugin(
			tailwindV4Preset({
				referencePath: path.resolve(process.cwd(), 'src/styles/tailwind.css'),
			}),
		),
	],
});
