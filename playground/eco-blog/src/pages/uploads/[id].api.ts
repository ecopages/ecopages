import { defineGet } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import { z } from 'zod';
import { readUpload } from '@/lib/uploads.server';

export const GET = defineGet({
	schema: { params: z.object({ id: z.uuid() }) },
	handler: async ({ params }) => {
		const image = await readUpload(params.id);
		if (!image) throw HttpError.NotFound('Image not found');
		return new Response(image, {
			headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=31536000, immutable' },
		});
	},
});
