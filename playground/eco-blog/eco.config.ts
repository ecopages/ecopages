import path from 'node:path';
import { defineConfig } from '@ecopages/core/config';
import { imageProcessorPlugin } from '@ecopages/image-processor';
import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';
import { lightningCssProcessorPlugin } from '@ecopages/lightningcss-processor';
import { tailwindV4Preset } from '@ecopages/lightningcss-processor/presets/tailwind-v4';
import { imageProcessorConfig } from './src/lib/image-processor-config';

export default defineConfig({
	integrations: [ecopagesJsxPlugin()],
	processors: [
		lightningCssProcessorPlugin({
			...tailwindV4Preset({
				referencePath: path.resolve(import.meta.dirname, 'src/styles/app.css'),
			}),
			targets: ['chrome >= 112', 'safari >= 16.4', 'firefox >= 128'],
		}),
		imageProcessorPlugin({ options: imageProcessorConfig }),
	],
});
