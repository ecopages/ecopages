import path from 'node:path';
import type { ImageProcessorConfig } from '@ecopages/image-processor';

/**
 * The image settings the build and the upload endpoint share.
 *
 * @remarks
 * A module of its own, since app code must not import `eco.config.ts`, which loads the build tooling. App modules
 * run from the emitted server graph, where `import.meta` names a file under `dist/server`, so the folders resolve
 * from the app's working directory: the build and the server both run from the app folder.
 */
export const imageProcessorConfig: ImageProcessorConfig = {
	sourceDir: path.resolve('src/images'),
	outputDir: path.resolve('dist/client/images'),
	publicPath: '/images',
	acceptedFormats: ['jpg', 'jpeg', 'png', 'webp'],
	quality: 80,
	format: 'webp',
	sizes: [
		{ width: 320, label: 'sm' },
		{ width: 768, label: 'md' },
		{ width: 1024, label: 'lg' },
		{ width: 1920, label: 'xl' },
	],
};
