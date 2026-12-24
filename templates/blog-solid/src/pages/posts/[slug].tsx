import { eco, mergePageDependencies, withBasePath } from '@ecopages/core';
import { EcoImage } from '@ecopages/image-processor/component/solid';
import { EcoEmbed } from '@ecopages/solid/eco-embed';
import type { JSX } from '@solidjs/web';
import { entries, getEntry } from 'ecopages:content/posts';
import { getEntryDependencies } from 'ecopages:content/posts/server';
import { Comments } from '@/components/comments';
import { PostBody } from '@/components/post-body.eco';
import { resolvePostImage } from '@/content/post-image';
import type { PostEntry } from '@/content/posts';
import { BaseLayout } from '@/layouts/base-layout';
import './post.css';

type PostPageProps = {
	entry: PostEntry;
};

/** The post is in the first bytes. The comments follow when they are ready. */
export default eco.page<PostPageProps, JSX.Element>({
	layout: BaseLayout,
	cache: 'dynamic',
	stream: true,
	paths: async () => entries.map((entry) => ({ params: { slug: entry.slug } })),
	props: async ({ params }) => ({ entry: getEntry(params.slug as string) as PostEntry }),
	dependencies: async ({ params }) =>
		mergePageDependencies({ components: [PostBody] }, await getEntryDependencies(String(params?.slug))),
	metadata: ({ props: { entry } }) => ({
		title: `${entry.title} | Blog`,
		description: entry.description,
	}),
	render: (props) => (
		<>
			<a href={withBasePath('/')} class="back-link">
				← Back to Blog
			</a>
			<article class="post-article prose">
				<h1>{props.entry.title}</h1>
				<EcoImage
					{...resolvePostImage(props.entry.image)}
					alt={props.entry.title}
					class="post-image-float"
					data-view-transition={`hero-image-${props.entry.slug}`}
				/>
				<EcoEmbed component={PostBody} props={{ slug: props.entry.slug }} />
			</article>
			<Comments slug={props.entry.slug} />
		</>
	),
});
