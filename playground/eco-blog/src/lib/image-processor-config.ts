import path from 'node:path';
import type { ImageProcessorConfig } from '@ecopages/image-processor';

/**
 * The image settings the build and the upload endpoint share.
 *
 * @remarks
 * A module of its own, since app code must not import `eco.config.ts`, which loads the build tooling. The folders
 * resolve from the working directory: the build and the server both run from the app folder.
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
