import { eco } from '@ecopages/core';
import { EcoImage } from '@ecopages/image-processor/component/html';
import { kitaKamakuraPng } from 'ecopages:images';
import { BaseLayout } from '@/layouts/base-layout';
import { getPageTestId } from '@/data/primary-links';

export default eco.page({
	layout: BaseLayout,
	metadata: () => ({
		title: 'Transition Lab',
		description: 'Test browser-router image transitions between two shell routes.',
	}),
	render: () => (
		<div class="page" data-testid={getPageTestId('/transitions')}>
			<header class="page-header">
				<h1 class="page-title">Transitions</h1>
				<p class="page-lead">
					This page and the Images page share a source image and a{' '}
					<span class="font-mono">data-view-transition</span> key, so the browser router moves the image from
					one to the other.
				</p>
			</header>

			<section class="grid gap-6 lg:grid-cols-[0.75fr_1.25fr] lg:items-center">
				<div class="card space-y-4">
					<p class="label">Compact preview</p>
					<EcoImage
						{...kitaKamakuraPng}
						alt="Kita Kamakura compact preview"
						layout="constrained"
						width={320}
						class="rounded-xl"
						data-view-transition="kitchen-sink-kamakura"
						data-view-transition-duration="550ms"
					/>
				</div>

				<div class="space-y-3">
					<h2 class="section-title">Try this flow</h2>
					<ol class="list-decimal space-y-1 pl-5 text-sm leading-6 text-muted">
						<li>Open the Images page from the link below.</li>
						<li>Come back here with the menu.</li>
						<li>Watch the shared image resize and move instead of cross-fading on its own.</li>
					</ol>
					<div class="flex flex-wrap gap-3 pt-2">
						<a href="/images" class="button">
							Open the Images page
						</a>
						<a href="/integration-matrix/react-entry/" class="button">
							Compare with the React host
						</a>
					</div>
				</div>
			</section>
		</div>
	),
});
