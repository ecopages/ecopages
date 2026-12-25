import { eco } from '@ecopages/core';
import { AlpineCounter } from '@/components/alpine-counter/alpine-counter.kita';
import { getPageTestId } from '@/data/primary-links';
import { BaseLayout } from '@/layouts/base-layout';

export default eco.page({
	layout: BaseLayout,
	metadata: () => ({
		title: 'Alpine',
		description: 'An Alpine counter in server-rendered markup, loaded when it becomes visible.',
	}),
	render: () => (
		<div class="page" data-testid={getPageTestId('/alpine')}>
			<header class="page-header">
				<h1 class="page-title">Alpine</h1>
				<p class="page-lead">
					A library with no Integration of its own: the server renders the Alpine directives, and a{' '}
					<code>.script.ts</code> file loads Alpine when the counter becomes visible.
				</p>
			</header>
			<section class="card max-w-md">
				<AlpineCounter count={2} />
			</section>
		</div>
	),
});
