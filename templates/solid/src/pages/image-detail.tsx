import { eco, withBasePath } from '@ecopages/core';
import { EcoImage } from '@ecopages/image-processor/component/solid';
import type { JSX } from '@solidjs/web';
import { logoOnGhDarkPng } from 'ecopages:images';
import { BaseLayout } from '@/layouts/base-layout';

export default eco.page<object, JSX.Element>({
	layout: { component: BaseLayout, props: () => ({ prose: true }) },
	metadata: () => ({ title: 'Image detail', description: 'The other side of the view transition.' }),
	render: () => (
		<>
			<h1>Image detail</h1>
			<p>
				Both pages name the image <code>data-view-transition="hero-image"</code>, so the browser moves it from
				one to the other.
			</p>
			<div
				data-view-transition="hero-image"
				data-view-transition-animate="fade"
				data-view-transition-duration="600ms"
				class="inline-block"
			>
				<EcoImage {...logoOnGhDarkPng} alt="Logo on GitHub dark" width={800} height={600} class="rounded" />
			</div>
			<p>
				<a href={withBasePath('/image/')}>Back to the image page</a>
			</p>
		</>
	),
});
