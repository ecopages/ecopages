import { definePost } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import { requireSession } from '@/lib/require-session.server';
import { MAX_UPLOAD_BYTES, saveUpload, uploadUrl } from '@/lib/uploads.server';

/** Stores an image from the editor and answers with its URL. */
export const POST = definePost({
	middleware: [requireSession],
	handler: async ({ request, response }) => {
		const file = (await request.formData()).get('file');
		if (!(file instanceof File)) throw HttpError.BadRequest('No file uploaded');
		if (file.size > MAX_UPLOAD_BYTES) throw HttpError.BadRequest('The image is larger than 10 MB');

		const id = await saveUpload(await file.bytes());
		if (!id) throw HttpError.BadRequest('The file is not an image');
		return response.json({ url: uploadUrl(id) });
	},
});
