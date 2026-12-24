import { definePost } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import { z } from 'zod';
import { requireSession } from '@/lib/require-session.server';
import { saveUpload, uploadUrl } from '@/lib/uploads.server';

/**
 * Stores an image from the editor and answers with its URL.
 *
 * @remarks
 * Core reads the body `schema` declares, so an image over the app's `maxRequestBodySize`, 10 MiB by default, answers
 * 413 before it is all in memory.
 */
export const POST = definePost({
	middleware: [requireSession],
	schema: { body: z.object({ file: z.instanceof(File) }) },
	handler: async ({ body, response }) => {
		const id = await saveUpload(await body.file.bytes());
		if (!id) throw HttpError.BadRequest('The file is not an image');
		return response.json({ url: uploadUrl(id) });
	},
});
