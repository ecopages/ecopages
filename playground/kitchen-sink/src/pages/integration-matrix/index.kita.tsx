import { eco, toPagePath } from '@ecopages/core';
import { BaseLayout } from '@/layouts/base-layout';
import { getPageTestId } from '@/data/primary-links';
import { integrationMatrixEntryRoutes } from '@/data/integration-matrix';

export default eco.page({
	dependencies: {
		stylesheets: ['./integration-matrix.css'],
	},
	layout: BaseLayout,
	metadata: () => ({
		title: 'Integration Matrix',
		description: 'Generic hub page for the dedicated integration matrix entry routes in the kitchen sink.',
	}),
	render: () => (
		<div class="page" data-testid={getPageTestId('/integration-matrix')}>
			<header class="page-header">
				<h1 class="page-title">Integration matrix</h1>
				<p class="page-lead">
					Each entry route nests the Ecopages JSX, Kita, Lit and React shells and shows the same four
					counters.
				</p>
			</header>
			<ul class="grid max-w-3xl gap-4 sm:grid-cols-2">
				{integrationMatrixEntryRoutes.map((route) => (
					<li>
						<a
							class="card block h-full hover:border-sky-300"
							href={toPagePath(route.href)}
							data-testid={route.testId}
						>
							<h2 class="section-title">{route.label}</h2>
							<p class="page-lead">{route.description}</p>
						</a>
					</li>
				))}
			</ul>
		</div>
	),
});
