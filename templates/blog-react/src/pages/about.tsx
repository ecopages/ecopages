import { eco, withBasePath } from '@ecopages/core';
import { BaseLayout } from '@/layouts/base-layout';

export default eco.page({
	layout: BaseLayout,

	metadata: () => ({
		title: 'About | Blog',
		description: 'What this blog is built with.',
	}),

	render: () => {
		return (
			<>
				<a href={withBasePath('/')} className="back-link">
					← Back to Blog
				</a>

				<article className="post-content">
					<h1>About this blog</h1>
					<p>
						The posts are MDX files in <code>src/content/posts</code>. A build writes every page as static
						HTML, and the React Router loads the next page without a full page reload.
					</p>
				</article>
			</>
		);
	},
});
