/** @jsxImportSource @ecopages/jsx */
import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { getComponent } from 'ecopages:content/posts/server';

/** The MDX of a post. A Solid Page renders it with `EcoEmbed`. */
export const PostBody = eco.component<{ slug: string }, JsxRenderable>({
	render: async ({ slug }) => {
		const Content = await getComponent(slug);
		return await Content({});
	},
});
