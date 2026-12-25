export type Comment = { author: string; text: string };

const COMMENTS: Record<string, Comment[]> = {
	'how-this-blog-works': [
		{
			author: 'Mina',
			text: 'The post was there before the comments. That is the whole trick, and it is a good one.',
		},
		{ author: 'Tomek', text: 'I changed a post, saved it, and the page followed.' },
	],
	'content-collections': [{ author: 'Ines', text: 'A typo in my frontmatter failed the build. Thank you, schema.' }],
};

/**
 * Stands in for a slow comment service.
 *
 * @remarks
 * This module is in the browser bundle, so put no secret or database query in it. Replace the wait with a `fetch` of
 * an API handler that both the server and the browser can call. The server runs it while the Page renders. The browser
 * runs it when the Page hydrates, and shows the comments the server sent.
 */
export async function loadComments(slug: string): Promise<Comment[]> {
	await new Promise((resolve) => setTimeout(resolve, 2000));
	return COMMENTS[slug] ?? [];
}
