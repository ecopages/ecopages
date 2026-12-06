import path from 'node:path';
import type { ImageProcessorConfig } from '@ecopages/image-processor';

const appRoot = path.resolve(import.meta.dirname, '../..');

/**
 * The image settings the build and the upload endpoint share.
 *
 * @remarks
 * A module of its own, since app code must not import `eco.config.ts`, which loads the build tooling.
 */
export const imageProcessorConfig: ImageProcessorConfig = {
	sourceDir: path.resolve(appRoot, 'src/images'),
	outputDir: path.resolve(appRoot, 'dist/client/images'),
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
