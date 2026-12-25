import { definePost, toPagePath } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import { postIdParams } from '@/lib/post-form.server';
import { postsService } from '@/lib/posts.server';
import { requireSession } from '@/lib/require-session.server';

export const POST = definePost({
	middleware: [requireSession],
	schema: { params: postIdParams },
	handler: async ({ request, params, locals, services }) => {
		const existing = await postsService.findOwn(params.id, locals.session.user.id);
		if (!existing) throw HttpError.NotFound('Post not found');

		await postsService.remove(params.id);
		await services.cache?.invalidateByTags(['posts']);
		return Response.redirect(new URL(toPagePath('/admin'), request.url), 303);
	},
});
