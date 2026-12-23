/** @jsxImportSource @ecopages/jsx */
import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { getGuardCaseHref, guardCases } from '@/data/guard-cases';
import { getPageTestId, getRouteLinkTestId } from '@/data/primary-links';
import { guardMiddleware } from '@/handlers/guard-middleware';
import { BaseLayout } from '@/layouts/base-layout';

export default eco.page<{}, JsxRenderable>({
	layout: BaseLayout,
	cache: 'dynamic',
	middleware: [guardMiddleware],
	metadata: () => ({
		title: 'Guards',
		description: 'Middleware that lets a request through, blocks it, redirects it or fails.',
	}),
	render: ({ query }) => (
		<div class="page" data-testid={getPageTestId('/patterns/guards')}>
			<header class="page-header">
				<h1 class="page-title">Guards</h1>
				<p class="page-lead">
					Middleware runs before the Page and can stop the request. An <code>HttpError</code> shows the error
					Page of its status.
				</p>
			</header>
			<section class="page-section">
				<h2 class="section-title">This request</h2>
				<p class="page-lead" data-testid="guard-result">
					{query?.redirected === undefined
						? 'The guard let this request through.'
						: 'The guard redirected you here.'}
				</p>
			</section>
			<section class="page-section">
				<h2 class="section-title">Requests the guard stops</h2>
				<ul class="max-w-2xl space-y-1 text-sm leading-6">
					{guardCases.map(({ name, label, result }) => (
						<li>
							<a
								class="text-link"
								href={getGuardCaseHref(name)}
								data-testid={getRouteLinkTestId(getGuardCaseHref(name))}
							>
								{label}
							</a>
							: {result}
						</li>
					))}
				</ul>
			</section>
		</div>
	),
});
