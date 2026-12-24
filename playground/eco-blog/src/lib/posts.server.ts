import { and, count, desc, eq, isNotNull, ne, sql } from 'drizzle-orm';
import { db } from './db.server';
import { posts } from './schema';

export type Post = typeof posts.$inferSelect;
export type NewPost = typeof posts.$inferInsert;
export type PublishedPost = Post & { published_at: Date };

export const POSTS_PER_PAGE = 9;

const published = isNotNull(posts.published_at);

function onlyPublished(rows: Post[]): PublishedPost[] {
	return rows.filter((post): post is PublishedPost => post.published_at !== null);
}

export const postsService = {
	/** An author's posts for the author area: drafts first, then the newest published. */
	listByAuthor: (authorId: string) =>
		db
			.select()
			.from(posts)
			.where(eq(posts.authorId, authorId))
			.orderBy(sql`${posts.published_at} is null desc`, desc(posts.published_at), desc(posts.id)),

	/** One page of published posts, newest first; `page` starts at 1. */
	listPublished: async (page: number, perPage = POSTS_PER_PAGE) =>
		onlyPublished(
			await db
				.select()
				.from(posts)
				.where(published)
				.orderBy(desc(posts.published_at), desc(posts.id))
				.limit(perPage)
				.offset((page - 1) * perPage),
		),

	countPublishedPages: async (perPage = POSTS_PER_PAGE) => {
		const [{ total }] = await db.select({ total: count() }).from(posts).where(published);
		return Math.max(1, Math.ceil(total / perPage));
	},

	findPublishedBySlug: async (slug: string) =>
		onlyPublished(await db.select().from(posts).where(eq(posts.slug, slug)))[0],

	/**
	 * The post, when `authorId` wrote it.
	 *
	 * @remarks
	 * Another author's post reads as missing, so its editor and its endpoints answer 404 and reveal no draft.
	 */
	findOwn: async (id: number, authorId: string) =>
		(
			await db
				.select()
				.from(posts)
				.where(and(eq(posts.id, id), eq(posts.authorId, authorId)))
		)[0],

	/** Whether a post other than `exceptId` has the slug. */
	isSlugTaken: async (slug: string, exceptId = 0) =>
		(
			await db
				.select({ id: posts.id })
				.from(posts)
				.where(and(eq(posts.slug, slug), ne(posts.id, exceptId)))
		).length > 0,

	create: async (post: NewPost) => (await db.insert(posts).values(post).returning())[0],

	update: async (id: number, post: Partial<NewPost>) =>
		(await db.update(posts).set(post).where(eq(posts.id, id)).returning())[0],

	remove: (id: number) => db.delete(posts).where(eq(posts.id, id)),
};
