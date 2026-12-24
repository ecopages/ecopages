import { definePost, toPagePath } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import { assertSlugIsFree, postForm, postIdParams, publishDateFor } from '@/lib/post-form.server';
import { postsService } from '@/lib/posts.server';
import { requireSession } from '@/lib/require-session.server';

export const POST = definePost({
	middleware: [requireSession],
	schema: { params: postIdParams, body: postForm },
	handler: async ({ request, params, body, locals, services }) => {
		const existing = await postsService.findOwn(params.id, locals.session.user.id);
		if (!existing) throw HttpError.NotFound('Post not found');

		const { intent, ...fields } = body;
		await assertSlugIsFree(fields.slug, params.id);
		await postsService.update(params.id, {
			...fields,
			published_at: publishDateFor(intent, existing.published_at),
		});
		await services.cache?.invalidateByTags(['posts']);
		return Response.redirect(new URL(toPagePath('/admin'), request.url), 303);
	},
});
