import { eco, withBasePath } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { BaseLayout } from '@/layouts/base-layout';

export default eco.page<object, JSX.Element>({
	layout: BaseLayout,

	metadata: () => ({ title: 'About | Blog', description: 'About the Ecopages Solid blog template.' }),

	render: () => (
		<>
			<a href={withBasePath('/')} class="back-link">
				← Back to Blog
			</a>
			<article class="post-content">
				<h1>About This Project</h1>
				<p>
					The server renders every page to HTML. Solid takes over the same elements in the browser, and links
					swap the page without a full load.
				</p>
			</article>
		</>
	),
});
