import { eco, withBasePath } from '@ecopages/core';
import { EcoImage } from '@ecopages/image-processor/component/solid';
import type { JSX } from '@solidjs/web';
import { entries } from 'ecopages:content/posts';
import { For } from 'solid-js';
import { resolvePostImage } from '@/content/post-image';
import { BaseLayout } from '@/layouts/base-layout';
import './index.css';

export default eco.page<object, JSX.Element>({
	layout: BaseLayout,
	metadata: () => ({
		title: 'Blog | Ecopages',
		description: 'Ecopages blog template covering content collections, RSS, and sitemaps.',
	}),
	render: () => (
		<>
			<h1>Welcome</h1>
			<p>Each post explains part of this template: routing, the content processor, and SEO export.</p>
			<For each={entries}>
				{(post) => (
					<article class="post-card">
						<a href={withBasePath(`/posts/${encodeURIComponent(post.slug)}/`)} class="post-card-link">
							<div class="post-card-image" data-view-transition={`hero-image-${post.slug}`}>
								<EcoImage {...resolvePostImage(post.image)} alt={post.title} />
							</div>
							<div class="post-card-content">
								<h2>{post.title}</h2>
								<p>{post.excerpt}</p>
							</div>
						</a>
					</article>
				)}
			</For>
		</>
	),
});
