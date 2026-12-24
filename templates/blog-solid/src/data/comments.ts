export type Comment = { author: string; text: string };

const COMMENTS: Record<string, Comment[]> = {
	'hello-world': [
		{
			author: 'Mina',
			text: 'The post was there before the comments. That is the whole trick, and it is a good one.',
		},
		{ author: 'Tomek', text: 'I changed a post, saved it, and the page followed.' },
	],
	'browser-router': [{ author: 'Ines', text: 'A typo in my frontmatter failed the build. Thank you, schema.' }],
};

/**
 * Stands in for a slow comment service.
 *
 * @remarks
 * The server runs it while the Page renders, and the browser gets the result with the HTML. The browser runs it only
 * when the server could not finish the comments, so replace it with a `fetch` that works in both.
 */
export async function loadComments(slug: string): Promise<Comment[]> {
	await new Promise((resolve) => setTimeout(resolve, 2000));
	return COMMENTS[slug] ?? [];
}
