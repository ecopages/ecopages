import { HttpError } from '@ecopages/core/errors';
import { z } from 'zod';
import { postsService } from './posts.server';

/** The admin post form. `intent` comes from the submit button: `publish` or `draft`. */
export const postForm = z.object({
	title: z.string().trim().min(1),
	slug: z
		.string()
		.trim()
		.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
	content: z.string(),
	excerpt: z
		.string()
		.trim()
		.optional()
		.transform((excerpt) => excerpt || null),
	intent: z.enum(['publish', 'draft']).default('publish'),
});

/** Answers 409 when a post other than `postId` has the slug. */
export async function assertSlugIsFree(slug: string, postId?: number): Promise<void> {
	if (await postsService.isSlugTaken(slug, postId)) {
		throw HttpError.Conflict(`Another post already uses the slug "${slug}". Choose a different one.`);
	}
}

export const postIdParams = z.object({ id: z.coerce.number().int().positive() });

/**
 * The publish date a write should store.
 *
 * @remarks
 * Publishing a draft stamps the current time; updating a published post keeps its date; saving as a draft clears it.
 */
export function publishDateFor(intent: 'publish' | 'draft', current: Date | null = null): Date | null {
	if (intent === 'draft') return null;
	return current ?? new Date();
}
