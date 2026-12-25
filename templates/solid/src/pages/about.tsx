import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { BaseLayout } from '@/layouts/base-layout';

export default eco.page<object, JSX.Element>({
	layout: { component: BaseLayout, props: () => ({ prose: true }) },
	metadata: () => ({ title: 'About', description: 'How this template is put together.' }),
	render: () => (
		<>
			<h1>One tree, server and browser</h1>
			<p>
				The server renders each Page to HTML. Solid then takes over the same elements in the browser, so nothing
				is drawn twice.
			</p>
			<h2>Where things live</h2>
			<ul>
				<li>
					<code>src/pages</code> has one file for each route.
				</li>
				<li>
					<code>src/layouts</code> has what the Pages share.
				</li>
				<li>
					<code>src/includes/html.tsx</code> has the document around them.
				</li>
			</ul>
		</>
	),
});
