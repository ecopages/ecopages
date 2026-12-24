import { eco, withBasePath } from '@ecopages/core';
import { RuiButton } from '@ecopages/radiant-ui/button';
import { BaseLayout } from '@/layouts/base-layout';

export default eco.page({
	layout: { component: BaseLayout, props: () => ({ prose: true }) },

	metadata: () => ({
		title: 'About | Blog',
		description: 'What this blog is built with.',
	}),

	render: () => {
		return (
			<>
				<RuiButton href={withBasePath('/')} variant="ghost" size="sm" class="back-link unstyled">
					← Back to Blog
				</RuiButton>
				<h1>About this blog</h1>
				<p>
					The posts are MDX files in <code>src/content/posts</code>. A build writes every page as static HTML,
					and the Browser Router loads the next page without a full page reload.
				</p>
			</>
		);
	},
});
