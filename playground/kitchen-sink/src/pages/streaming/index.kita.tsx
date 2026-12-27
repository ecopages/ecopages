import { eco } from '@ecopages/core';
import { getPageTestId, getRouteLinkTestId } from '@/data/primary-links';
import { BaseLayout } from '@/layouts/base-layout';

const demos = [
	{
		title: 'Ecopages JSX',
		href: '/streaming/ecopages-jsx/',
		description: 'Loading around async components, with one part that fails.',
	},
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
		title: 'Solid',
		href: '/streaming/solid/',
		description: 'Loading around async computations, with one part that fails.',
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
		<div class="page" data-testid={getPageTestId('/streaming')}>
			<header class="page-header">
				<h1 class="page-title">Streaming</h1>
				<p class="page-lead">
					A streamed Page sends its head, layout and fallbacks at once, then each slow part as it becomes
					ready.
				</p>
				<p class="page-lead">
					It streams under <span class="font-mono">ecopages start</span>. Under{' '}
					<span class="font-mono">ecopages dev</span>, and when you follow a link, it arrives as one finished
					document, so you see no fallback. The slow versions load the whole Page and hold each part for 3 to
					6 seconds, so you can watch the fallbacks.
				</p>
			</header>
			<ul class="max-w-2xl divide-y divide-border border-y border-border">
				{demos.map((demo) => (
					<li class="py-3 text-sm leading-6">
						<h2 class="section-title">
							<a href={demo.href} data-testid={getRouteLinkTestId(demo.href)} class="text-link">
								{demo.title}
							</a>
						</h2>
						<p class="text-muted">{demo.description}</p>
						<a
							href={`${demo.href}?slow`}
							aria-label={`Slow version of the ${demo.title} demo`}
							class="text-link"
							data-eco-reload
						>
							Slow version
						</a>
					</li>
				))}
			</ul>
			<p class="page-lead">
				<a
					href="/streaming/nonce/"
					data-testid={getRouteLinkTestId('/streaming/nonce')}
					class="text-link"
					data-eco-reload
				>
					Streaming with a nonce
				</a>{' '}
				shows the same under a Content Security Policy, also{' '}
				<a
					href="/streaming/nonce-kita/"
					data-testid={getRouteLinkTestId('/streaming/nonce-kita')}
					class="text-link"
					data-eco-reload
				>
					on a Kita Page
				</a>
				.
			</p>
		</div>
	),
});
