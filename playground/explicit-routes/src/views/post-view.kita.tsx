import { eco, toPagePath } from '@ecopages/core';
import { HttpError } from '@ecopages/core/errors';
import { MainLayout } from '@/layouts/main-layout.kita';
import { type Post, posts } from '@/data';

export type PostViewProps = Post;

export const PostView = eco.page<PostViewProps>({
	layout: MainLayout,
	metadata: ({ props }) => ({
		title: `${props.title} | Explicit Routes`,
		description: 'A dedicated post page',
	}),
	paths: async () => {
		return posts.map((post) => ({ params: { slug: post.slug } }));
	},
	props: async ({ params }) => {
		const post = posts.find((p) => p.slug === (params.slug as string));
		if (!post) throw HttpError.NotFound('Post not found');
		return post;
	},
	render: ({ title, content }) => (
		<article class="prose lg:prose-xl">
			<h1>{title}</h1>
			<div class="whitespace-pre-wrap">{content}</div>
			<div class="mt-8">
				<a href={toPagePath('/posts')} class="text-link hover:text-link-hover font-medium">
					&larr; Back to posts
				</a>
			</div>
		</article>
	),
});

export default PostView;
