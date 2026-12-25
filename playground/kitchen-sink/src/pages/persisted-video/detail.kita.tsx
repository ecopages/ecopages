import { eco } from '@ecopages/core';
import { PersistedVideo } from '@/components/persisted-video.kita';
import { getPageTestId } from '@/data/primary-links';
import { BaseLayout } from '@/layouts/base-layout';

export default eco.page({
	layout: BaseLayout,
	metadata: () => ({
		title: 'Persisted video, large',
		description: 'The same video in another layout, still playing.',
	}),
	render: () => (
		<div class="page" data-testid={getPageTestId('/persisted-video/detail')}>
			<header class="page-header">
				<h1 class="page-title">Persisted video, large</h1>
				<p class="page-lead">The video went on from where it was, at another size and place in the page.</p>
			</header>
			<section class="card max-w-3xl space-y-4">
				<PersistedVideo class="w-full" />
				<a href="/persisted-video/" class="button">
					Back to the small player
				</a>
			</section>
		</div>
	),
});
