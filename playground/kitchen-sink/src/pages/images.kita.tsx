import { eco } from '@ecopages/core';
import { EcoImage } from '@ecopages/image-processor/component/html';
import kamakura from '../images/kita-kamakura.png';
import { BaseLayout } from '@/layouts/base-layout';
import { getPageTestId } from '@/data/primary-links';

export default eco.page({
	layout: BaseLayout,
	metadata: () => ({
		title: 'Image Processor Lab',
		description: 'Imported images at several sizes, and view transitions, in the kitchen sink.',
	}),
	render: () => (
		<div class="page" data-testid={getPageTestId('/images')}>
			<header class="page-header">
				<h1 class="page-title">Images</h1>
				<p class="page-lead">
					Each image on this page comes from one imported file,{' '}
					<span class="font-mono">kita-kamakura.png</span>, shown at several sizes.
				</p>
			</header>

			<section class="grid gap-6 lg:grid-cols-3">
				<div class="card space-y-3">
					<p class="label">Width 160</p>
					<EcoImage src={kamakura} alt="Kita Kamakura at 160 pixels" width={160} />
				</div>
				<div class="card space-y-3">
					<p class="label">Width 320</p>
					<EcoImage src={kamakura} alt="Kita Kamakura at 320 pixels" width={320} />
				</div>
				<div class="card space-y-3">
					<p class="label">As wide as its column</p>
					<EcoImage src={kamakura} alt="Kita Kamakura as wide as its column" />
				</div>
			</section>

			<section class="grid gap-6 lg:grid-cols-[0.8fr_1.2fr]">
				<div class="card space-y-3">
					<p class="label">Width 420</p>
					<EcoImage
						src={kamakura}
						alt="Kita Kamakura at 420 pixels"
						width={420}
						class="rounded-md"
					/>
				</div>
				<div class="card space-y-3">
					<p class="label">Cropped with CSS</p>
					<EcoImage
						src={kamakura}
						alt="Kita Kamakura cropped to its card"
						class="h-[420px] w-full object-cover"
						data-view-transition="kitchen-sink-kamakura"
					/>
					<p class="page-lead">
						This image carries a stable <span class="font-mono">data-view-transition</span> key so the
						browser router can animate it between routes when another page reuses the same asset.
					</p>
				</div>
			</section>

			<section class="page-section">
				<h2 class="section-title">Render notes</h2>
				<ul class="max-w-2xl space-y-2 text-sm leading-6 text-muted">
					<li>
						A module imports the image file itself, and only imported images are encoded and deployed.
					</li>
					<li>
						The same source asset can be rendered in Kita pages and React routes through the matching
						EcoImage component.
					</li>
					<li>
						Open the{' '}
						<a class="text-link" href="/transitions/">
							transition lab
						</a>{' '}
						to see this image animate between a compact card and a wide hero layout.
					</li>
				</ul>
			</section>
		</div>
	),
});
