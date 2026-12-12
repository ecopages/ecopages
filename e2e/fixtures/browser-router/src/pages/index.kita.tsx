import { eco } from '@ecopages/core';
import { BaseLayout } from '@/layouts/base-layout.kita';

import './index.css';

export default eco.page({
	layout: BaseLayout,

	dependencies: {
		stylesheets: ['./index.css'],
		scripts: [
			{
				src: '../lib/shared-chunk-probe.script.ts',
				attributes: { 'data-eco-rerun': 'true', 'data-eco-script-id': 'shared-chunk-probe' },
			},
		],
	},

	render: () => (
		<main data-testid="index-page">
			<h1>Home</h1>
			<nav>
				<ul>
					<li>
						<a href="/about/" data-testid="link-about">
							About
						</a>
					</li>
					<li>
						<a href="/posts/test-post/" data-testid="link-post">
							Test Post
						</a>
					</li>
					<li>
						<a href="/mdx-page/" data-testid="link-mdx">
							MDX Page
						</a>
					</li>
				</ul>
			</nav>
		</main>
	),
});
