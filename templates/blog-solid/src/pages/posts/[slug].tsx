import { eco, withBasePath } from '@ecopages/core';
import { EcoImage } from '@ecopages/image-processor/component/solid';
import { createLazyCollectionComponents } from '@ecopages/solid/lazy-collection-components';
import type { JSX } from '@solidjs/web';
import { entries, getEntry } from 'ecopages:content/posts';
import { loadComponent } from 'ecopages:content/posts/component';
import { getEntryDependencies } from 'ecopages:content/posts/server';
import { Comments } from '@/components/comments';
import { BaseLayout } from '@/layouts/base-layout';
import './post.css';

const posts = createLazyCollectionComponents(loadComponent);

type PostPageProps = {
	entry: ReturnType<typeof getEntry>;
};

/** The post is in the first bytes. The comments follow when they are ready. */
export default eco.page<PostPageProps, JSX.Element>({
	layout: BaseLayout,
	cache: 'dynamic',
	stream: true,
	paths: async () => entries.map((entry) => ({ params: { slug: entry.slug } })),
	props: async ({ params }) => ({ entry: getEntry(params.slug as string) }),
	dependencies: async ({ params }) => await getEntryDependencies(String(params?.slug)),
	metadata: ({ props: { entry } }) => ({
		title: `${entry.title} | Blog`,
		description: entry.description,
	}),
	render: (props) => {
		const Content = posts.get(props.entry.slug);
		return (
			<>
				<a href={withBasePath('/')} class="back-link">
					← Back to Blog
				</a>
				<article class="post-article prose">
					<h1>{props.entry.title}</h1>
					<EcoImage
						src={props.entry.image}
						alt={props.entry.title}
						class="post-image-float"
						data-view-transition={`hero-image-${props.entry.slug}`}
					/>
					<Content />
				</article>
				<Comments slug={props.entry.slug} />
			</>
		);
	},
});
