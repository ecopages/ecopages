import { eco } from '@ecopages/core';
import { requestInfoBaseLayout } from '@/layouts/base-layout';
import { requestInfoMiddleware } from '@/handlers/demo-middleware';
import { getPageTestId, getRouteLinkTestId } from '@/data/primary-links';

export default eco.page({
	layout: requestInfoBaseLayout,
	cache: 'dynamic',
	middleware: [requestInfoMiddleware],
	metadata: () => ({
		title: 'Middleware locals',
		description:
			"Request middleware populates locals that the page's props hook reads and a layout props factory hands to the layout.",
	}),
	props: ({ locals }) => ({
		featureFlags: locals.featureFlags,
		requestInfo: locals.requestInfo,
		viewerRole: locals.viewerRole,
	}),
	render: ({ featureFlags, requestInfo, viewerRole }) => {
		return (
			<div class="page" data-testid={getPageTestId('/patterns/middleware')}>
				<header class="page-header">
					<h1 class="page-title">Middleware</h1>
					<p class="page-lead">
						A <code>createMiddleware</code> middleware passes a request id, feature flags and a viewer role
						to <code>next()</code>. The Page reads them in <code>props</code>, and the Layout gets the
						request id and role through its props factory.
					</p>
				</header>
				<section class="page-section">
					<h2 class="section-title">This request</h2>
					<dl class="grid max-w-2xl grid-cols-[8rem_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm leading-6">
						<dt class="label leading-6">Request id</dt>
						<dd class="font-mono">{requestInfo.requestId}</dd>
						<dt class="label leading-6">Role</dt>
						<dd>{viewerRole}</dd>
						<dt class="label leading-6">Path</dt>
						<dd class="font-mono text-sm break-all" safe>
							{requestInfo.pathname}
						</dd>
						<dt class="label leading-6">Generated at</dt>
						<dd class="font-mono break-all">{requestInfo.receivedAt}</dd>
					</dl>
				</section>
				<section class="page-section">
					<h2 class="section-title">Feature flags</h2>
					<div class="flex flex-wrap gap-2">
						{featureFlags.map((flag) => (
							<span class="badge" safe>
								{flag}
							</span>
						))}
					</div>
					<p class="page-lead">
						Add <code>?flag=name</code> to the address to use your own flags instead.
					</p>
				</section>
				<section class="page-section">
					<h2 class="section-title">In other Integrations</h2>
					<ul class="max-w-2xl space-y-1 text-sm leading-6">
						<li>
							<a
								class="text-link"
								href="/patterns/middleware-jsx/"
								data-testid={getRouteLinkTestId('/patterns/middleware-jsx')}
							>
								Middleware in Ecopages JSX
							</a>
						</li>
						<li>
							<a
								class="text-link"
								href="/patterns/locals/"
								data-testid={getRouteLinkTestId('/patterns/locals')}
							>
								Locals in React
							</a>
						</li>
						<li>
							<a
								class="text-link"
								href="/patterns/middleware-lit/"
								data-testid={getRouteLinkTestId('/patterns/middleware-lit')}
							>
								Middleware in Lit
							</a>
						</li>
						<li>
							<a
								class="text-link"
								href="/patterns/middleware-mdx/"
								data-testid={getRouteLinkTestId('/patterns/middleware-mdx')}
							>
								Middleware with MDX
							</a>
						</li>
					</ul>
				</section>
			</div>
		);
	},
});
