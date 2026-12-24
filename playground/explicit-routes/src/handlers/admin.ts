import { timingSafeEqual } from 'node:crypto';
import { createMiddleware, defineGroupHandler } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import { z } from 'zod';
import { type Post, posts } from '../data';

export const createPostSchema = z.object({
	slug: z
		.string()
		.min(3)
		.regex(/^[a-z0-9-]+$/, 'Slug must be kebab-case'),
	title: z.string().min(5),
	content: z.string().min(10),
});

function hasToken(request: Request, token: string): boolean {
	const expected = Buffer.from(`Bearer ${token}`);
	const received = Buffer.from(request.headers.get('authorization') ?? '');
	return expected.length === received.length && timingSafeEqual(expected, received);
}

/**
 * Answers 401 unless the request carries `Authorization: Bearer <ADMIN_TOKEN>`.
 *
 * @remarks
 * Without the `ADMIN_TOKEN` environment variable nobody is an admin.
 */
export function assertAdmin(request: Request): void {
	const token = process.env.ADMIN_TOKEN;
	if (!token || !hasToken(request, token)) {
		throw HttpError.Unauthorized('Send the ADMIN_TOKEN as a Bearer token');
	}
}

export const requireAdmin = createMiddleware(({ request }, next) => {
	assertAdmin(request);
	return next();
});

export const adminGroup = defineGroupHandler({
	prefix: '/api/v1/admin',
	middleware: [requireAdmin],
	routes: (define) => [
		define({
			path: '/posts',
			method: 'POST',
			schema: { body: createPostSchema },
			handler: async (ctx) => {
				const { title, content, slug } = ctx.body;

				if (posts.find((p) => p.slug === slug)) {
					throw HttpError.Conflict('Post with this slug already exists');
				}

				const newPost: Post = { title, content, slug };
				posts.push(newPost);

				return ctx.response.status(201).json(newPost);
			},
		}),
	],
});
