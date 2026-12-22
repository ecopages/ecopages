import { eco } from '@ecopages/core';
import { BaseLayout } from '@/layouts/base-layout';
import { getPageTestId } from '@/data/primary-links';

export default eco.page({
	layout: BaseLayout,
	metadata: () => ({
		title: 'Not Found',
		description: 'The requested page could not be found.',
	}),

	render: () => {
		return (
			<section class="page" data-testid={getPageTestId('/does-not-exist')}>
				<h1 class="page-title">Page not found</h1>
				<p class="page-lead max-w-2xl">
					Neither router has this route. This is <span class="font-mono">404.kita.tsx</span> from the pages
					folder.
				</p>
				<div class="flex flex-wrap gap-3">
					<a href="/" class="button button--primary">
						Go back home
					</a>
					<a href="/explicit/team" class="button button--secondary">
						Try an explicit route
					</a>
				</div>
			</section>
		);
	},
});
