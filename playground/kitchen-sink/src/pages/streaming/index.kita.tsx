import { eco } from '@ecopages/core';
import { getPageTestId, getRouteLinkTestId } from '@/data/primary-links';
import { BaseLayout } from '@/layouts/base-layout';

const demos = [
	{
		title: 'Kita',
		href: '/streaming/kita/',
		description: 'AutoSuspense sends a fallback for each slow part.',
	},
	{
		title: 'React',
		href: '/streaming/react/',
		description: 'Suspense on a Page that hydrates after its last content arrives.',
	},
	{
		title: 'Ecopages JSX',
		href: '/streaming/ecopages-jsx/',
		description: 'Loading around async components, with one part that fails.',
	},
	{
		title: 'Mixed',
		href: '/streaming/mixed/',
		description: 'A React Component that hydrates inside late content of a Kita Page.',
	},
];

export default eco.page({
	layout: BaseLayout,
	metadata: () => ({
		title: 'Streaming',
		description: 'Dynamic Pages that send their layout and fallbacks first.',
	}),
	render: () => (
		<div class="space-y-8" data-testid={getPageTestId('/streaming')}>
			<section class="card space-y-4">
				<p class="text-xs font-semibold uppercase tracking-[0.28em] text-sky-600">Streaming</p>
				<h1 class="font-display text-4xl font-semibold tracking-tight">Show the page before its slow parts</h1>
				<p class="max-w-3xl text-base leading-8 text-muted">
					A streamed Page sends its head, layout and fallbacks at once, then each slow part as it becomes
					ready. It streams under <span class="font-mono">ecopages start</span>. Under{' '}
					<span class="font-mono">ecopages dev</span>, and when you follow a link, the Page arrives as one
					finished document, so you see no fallback. Reload a demo to see its fallbacks.
				</p>
			</section>
			<section class="grid gap-4 md:grid-cols-2">
				{demos.map((demo) => (
					<a href={demo.href} data-testid={getRouteLinkTestId(demo.href)} class="card card--hoverable">
						<h2 class="font-display text-2xl font-semibold tracking-tight">{demo.title}</h2>
						<p class="mt-2 text-sm leading-7 text-muted">{demo.description}</p>
					</a>
				))}
			</section>
		</div>
	),
});
