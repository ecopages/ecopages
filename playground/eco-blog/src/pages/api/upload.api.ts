import path from 'node:path';
import { definePost } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import { fileSystem } from '@ecopages/file-system';
import sharp from 'sharp';
import { requireSession } from '@/lib/require-session.server';
import { imageProcessorConfig } from '@/lib/image-processor-config';

const { sourceDir, outputDir, publicPath, format, quality, sizes } = imageProcessorConfig;
const maxWidth = Math.max(...sizes.map((size) => size.width));

/**
 * Stores an uploaded image in the image folder, for the next build's image map, and serves a resized copy now.
 *
 * @remarks
 * It encodes with `sharp` itself: a production start loads no Processor, and `@ecopages/image-processor` is the
 * build's.
 */
export const POST = definePost({
	middleware: [requireSession],
	handler: async ({ request, response }) => {
		const file = (await request.formData()).get('file');
		if (!(file instanceof File)) throw HttpError.BadRequest('No file uploaded');

		const name = `${Date.now()}-${crypto.randomUUID()}`;
		const bytes = Buffer.from(await file.arrayBuffer());
		await fileSystem.writeAsync(path.join(sourceDir, `${name}${path.extname(file.name) || '.png'}`), bytes);

		const encoded = await sharp(bytes)
			.resize({ width: maxWidth, withoutEnlargement: true })
			.toFormat(format, { quality })
			.toBuffer();
		await fileSystem.writeAsync(path.join(outputDir, `${name}.${format}`), encoded);

		return response.json({ url: `${publicPath}/${name}.${format}` });
	},
});
