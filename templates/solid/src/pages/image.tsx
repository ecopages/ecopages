import { eco, withBasePath } from '@ecopages/core';
import { EcoImage } from '@ecopages/image-processor/component/solid';
import type { JSX } from '@solidjs/web';
import { BaseLayout } from '@/layouts/base-layout';
import logo from '../images/logo-on-gh-dark.png';

export default eco.page<object, JSX.Element>({
	layout: { component: BaseLayout, props: () => ({ prose: true }) },
	metadata: () => ({ title: 'Images', description: 'Responsive images made at build time.' }),
	render: () => (
		<>
			<h1>Images</h1>
			<p>
				<code>@ecopages/image-processor</code> makes responsive variants of each image at build time. Click the
				image to open the detail page and see a view transition.
			</p>
			<a href={withBasePath('/image-detail/')} class="block text-center">
				<div
					data-view-transition="hero-image"
					data-view-transition-animate="fade"
					data-view-transition-duration="600ms"
					class="inline-block"
				>
					<EcoImage src={logo} alt="Logo on GitHub dark" width={320} class="rounded" />
				</div>
			</a>
			<p>
				<a href={withBasePath('/')}>Home</a>
			</p>
		</>
	),
});
