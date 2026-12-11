import path from 'node:path';
import { defineConfig } from '@ecopages/core/config';
import { withDocs } from '@ecopages/docs-kit/app';
import { lightningCssProcessorPlugin } from '@ecopages/lightningcss-processor';
import { tailwindV4Preset } from '@ecopages/lightningcss-processor/presets/tailwind-v4';
import { docs } from './src/docs.config';

const appRoot = process.cwd();

export default defineConfig(
	withDocs(docs, {
		processors: [
			lightningCssProcessorPlugin({
				...tailwindV4Preset({
					referencePath: path.resolve(appRoot, 'src/styles/tailwind.css'),
				}),
				targets: ['chrome >= 112', 'safari >= 16.4', 'firefox >= 128'],
			}),
		],
	}),
);
