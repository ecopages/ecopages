import { eco } from '@ecopages/core';
import { BaseLayout } from '@/layouts/base-layout/base-layout.kita';
import { getPageTestId } from '@/data/primary-links';

export default eco.page({
	layout: BaseLayout,
	metadata: () => ({
		title: 'Tailwind CSS',
		description: 'BEM component classes and inline Tailwind utilities, processed by Lightning CSS.',
	}),
	render: () => {
		return (
			<div class="page" data-testid={getPageTestId('/postcss')}>
				<header class="page-header">
					<h1 class="page-title">Tailwind CSS</h1>
					<p class="page-lead">
						BEM component classes next to inline Tailwind utilities on the same elements. The Lightning CSS
						Processor builds the stylesheet.
					</p>
				</header>
				<section class="page-section">
					<h2 class="section-title">Buttons</h2>
					<div class="flex flex-wrap gap-3">
						<button class="button button--primary rounded-full">Primary (inline utilities)</button>
						<button class="button button--secondary border-fuchsia-500 text-fuchsia-700 hover:bg-fuchsia-50 dark:text-fuchsia-400 dark:hover:bg-fuchsia-950">
							Secondary (inline colors)
						</button>
					</div>
				</section>
				<section class="page-section">
					<h2 class="section-title">Card</h2>
					<div class="card max-w-md rotate-1 bg-linear-to-br from-background-accent to-sky-50 text-sm dark:to-sky-950">
						<p>
							<code>.card</code> with inline utilities:
						</p>
						<ul class="list-disc pl-5">
							<li>
								<code>rotate-1</code>
							</li>
							<li>
								<code>bg-linear-to-br</code>
							</li>
							<li>
								<code>to-sky-50 dark:to-sky-950</code>
							</li>
						</ul>
					</div>
				</section>
			</div>
		);
	},
});
