import { defineConfig } from '@ecopages/core/config';
import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';
import { imageProcessorPlugin } from '@ecopages/image-processor';
import { lightningCssProcessorPlugin } from '@ecopages/lightningcss-processor';
import { siteOrigin } from './src/lib/site-origin';

export default defineConfig({
	baseUrl: siteOrigin,
	integrations: [
		ecopagesJsxPlugin({
			radiant: true,
			mdx: {},
		}),
	],
	processors: [
		lightningCssProcessorPlugin({
			targets: ['chrome >= 112', 'safari >= 16.4', 'firefox >= 128'],
		}),
		imageProcessorPlugin(),
	],
});
