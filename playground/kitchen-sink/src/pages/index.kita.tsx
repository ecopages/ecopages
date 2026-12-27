import { eco } from '@ecopages/core';
import { BaseLayout } from '@/layouts/base-layout/base-layout.kita';
import { getPageTestId, primaryLinkGroups } from '@/data/primary-links';

const descriptions: Record<string, string> = {
	'/integration-matrix/': 'Entry routes that nest every Integration inside every other.',
	'/integration-matrix/ecopages-jsx-entry/': 'Ecopages JSX owns the route, with Radiant SSR and hydration.',
	'/integration-matrix/kita/': 'Kita owns the route.',
	'/integration-matrix/lit-entry/': 'Lit owns the route.',
	'/integration-matrix/react-entry/': 'A React Component nests the other shells on a Kita Page.',
	'/react-lab/': 'A React Page in a React Layout.',
	'/react-script-app/': 'A React app mounted by a client script.',
	'/solid-lab/': 'A Solid Page in a Kita Layout, with a counter of every Integration.',
	'/solid-island/': 'Solid Components on a Kita Page.',
	'/streaming/': 'What a streamed Page sends, and when.',
	'/streaming/ecopages-jsx/': 'Loading around async components, and its error view.',
	'/streaming/kita/': 'AutoSuspense fallbacks.',
	'/streaming/react/': 'Suspense on a Page that hydrates.',
	'/streaming/solid/': 'Loading and Errored on a Page that hydrates.',
	'/streaming/mixed/': 'A React Component inside late Kita content.',
	'/catalog/semantic-html/': 'A dynamic route with static paths and props.',
	'/explicit/team': 'A route registered in app.ts.',
	'/latest': 'A view rendered by a handler.',
	'/nested-layouts/reading/': 'Two Pages that keep the state of their shared outer Layout.',
	'/patterns/middleware/': 'Request locals in a Page and its Layout.',
	'/patterns/locals/': 'Two middleware stages feed a React Page and its Layout.',
	'/patterns/guards/': 'Middleware that blocks, redirects or fails a request.',
	'/patterns/page-cache/': 'A Page kept for a few seconds, or until its tag is invalidated.',
	'/api-lab/': 'JSON handlers and a grouped admin API.',
	'/ws-chat/': 'A WebSocket registered with app.websocket().',
	'/react-server-files/': 'Props built by a server-only file.',
	'/react-server-metadata/': 'Metadata computed with server-only code.',
	'/docs/': 'A Markdown Page rendered with Kita.',
	'/react-content/': 'An MDX Page rendered with React.',
	'/posts/first-post/': 'A content collection entry.',
	'/images/': 'Image variants and layouts.',
	'/transitions/': 'A shared image between two routes.',
	'/postcss/': 'Tailwind component classes next to inline utilities, through Lightning CSS.',
};

export default eco.page({
	layout: BaseLayout,
	metadata: () => ({
		title: 'Kitchen Sink',
		description: 'Ecopages features and Integrations side by side in one playground app.',
		url: '/',
	}),
	render: () => (
		<div class="page" data-testid={getPageTestId('/')}>
			<header class="page-header">
				<h1 class="page-title">Kitchen sink</h1>
				<p class="page-lead">
					One app that uses every Integration and many Ecopages features. The Playwright suites run against
					these pages.
				</p>
			</header>
			{primaryLinkGroups
				.filter((group) => group.label)
				.map((group) => (
					<section class="page-section">
						<h2 class="section-title">{group.label}</h2>
						<ul class="grid gap-x-8 gap-y-3 md:grid-cols-2">
							{group.links.map((link) => (
								<li class="text-sm leading-6">
									<a href={link.href} class="text-link">
										{link.label}
									</a>
									<p class="text-muted">{descriptions[link.href]}</p>
								</li>
							))}
						</ul>
					</section>
				))}
		</div>
	),
});
