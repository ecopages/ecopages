import path from 'node:path';
import { defineConfig } from '@ecopages/core/config';
import { imageProcessorPlugin } from '@ecopages/image-processor';
import { lightningCssProcessorPlugin } from '@ecopages/lightningcss-processor';
import { tailwindV4Preset } from '@ecopages/lightningcss-processor/presets/tailwind-v4';
import { reactPlugin } from '@ecopages/react';
import { ecoRouter } from '@ecopages/react-router';
import { siteOrigin } from './src/lib/site-origin';

export default defineConfig({
	baseUrl: siteOrigin,
	integrations: [reactPlugin({ router: ecoRouter(), mdx: {} })],
	processors: [
		imageProcessorPlugin({ widths: [320, 768, 1024, 1920] }),
		lightningCssProcessorPlugin({
			...tailwindV4Preset({
				referencePath: path.resolve(process.cwd(), 'src/styles/tailwind.css'),
			}),
			targets: ['chrome >= 112', 'safari >= 16.4', 'firefox >= 128'],
		}),
	],
});
