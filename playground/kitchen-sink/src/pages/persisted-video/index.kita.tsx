import { eco } from '@ecopages/core';
import { PersistedVideo } from '@/components/persisted-video.kita';
import { getPageTestId } from '@/data/primary-links';
import { BaseLayout } from '@/layouts/base-layout';

export default eco.page({
	layout: BaseLayout,
	metadata: () => ({
		title: 'Persisted video',
		description: 'A video that keeps playing across a client navigation.',
	}),
	render: () => (
		<div class="page" data-testid={getPageTestId('/persisted-video')}>
			<header class="page-header">
				<h1 class="page-title">Persisted video</h1>
				<p class="page-lead">
					Both pages render the video with the same <code>data-eco-persist</code> key, so the browser router
					moves the playing element to the next page instead of starting a new one.
				</p>
			</header>
			<section class="card max-w-sm space-y-4">
				<PersistedVideo class="w-full" />
				<a href="/persisted-video/detail/" class="button">
					Open the large player
				</a>
			</section>
		</div>
	),
});
