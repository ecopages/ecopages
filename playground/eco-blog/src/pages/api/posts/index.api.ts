import { definePost, toPagePath } from '@ecopages/core';
import { assertSlugIsFree, postForm, publishDateFor } from '@/lib/post-form.server';
import { postsService } from '@/lib/posts.server';
import { requireSession } from '@/lib/require-session.server';

export const POST = definePost({
	middleware: [requireSession],
	schema: { body: postForm },
	handler: async ({ request, body, locals, services }) => {
		const { intent, ...fields } = body;
		await assertSlugIsFree(fields.slug);
		await postsService.create({
			...fields,
			published_at: publishDateFor(intent),
			authorId: locals.session.user.id,
		});
		await services.cache?.invalidateByTags(['posts']);
		return Response.redirect(new URL(toPagePath('/admin'), request.url), 303);
	},
});
