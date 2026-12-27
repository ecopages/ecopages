import path from 'node:path';
import { defineConfig } from '@ecopages/core/config';
import { imageProcessorPlugin } from '@ecopages/image-processor';
import { lightningCssProcessorPlugin } from '@ecopages/lightningcss-processor';
import { tailwindV4Preset } from '@ecopages/lightningcss-processor/presets/tailwind-v4';
import { reactPlugin } from '@ecopages/react';
import { ecoRouter } from '@ecopages/react-router';
import remarkGfm from 'remark-gfm';
import { siteBasePath, siteOrigin } from './src/lib/site-origin';

const appRoot = process.cwd();

export default defineConfig({
	baseUrl: siteOrigin,
	basePath: siteBasePath,
	defaultMetadata: {
		title: 'Ecopages Better Auth',
		description: 'A minimal, high-performance starter template for Ecopages with Better Auth integration.',
	},
	integrations: [
		reactPlugin({
			router: ecoRouter(),
			mdx: {
				remarkPlugins: [remarkGfm],
			},
		}),
	],
	processors: [
		imageProcessorPlugin({ widths: [320, 768, 1024, 1920], format: 'avif' }),
		lightningCssProcessorPlugin({
			...tailwindV4Preset({
				referencePath: path.resolve(appRoot, 'src/styles/app.css'),
			}),
			targets: ['chrome >= 112', 'safari >= 16.4', 'firefox >= 128'],
		}),
	],
});
