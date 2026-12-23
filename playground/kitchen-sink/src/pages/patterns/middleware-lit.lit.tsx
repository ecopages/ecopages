import { eco } from '@ecopages/core';
import type { EcoPagesElement } from '@ecopages/core';
import { html } from 'lit';
import { getPageTestId } from '@/data/primary-links';
import { requestInfoMiddleware } from '@/handlers/demo-middleware';
import { requestInfoBaseLayout } from '@/layouts/base-layout';

export default eco.page({
	layout: requestInfoBaseLayout,
	cache: 'dynamic',
	middleware: [requestInfoMiddleware],
	metadata: () => ({ title: 'Middleware in Lit', description: 'A Lit Page that reads Locals.' }),
	props: ({ locals }) => ({ requestId: locals.requestInfo.requestId }),
	render: ({ requestId }) =>
		html`<div class="page" data-testid=${getPageTestId('/patterns/middleware-lit')}>
			<header class="page-header">
				<h1 class="page-title">Middleware in Lit</h1>
				<p class="page-lead">The same middleware as the Kita Page, read by a Lit Page.</p>
			</header>
			<p class="text-sm leading-6">Request id: <span data-testid="request-id">${requestId}</span></p>
		</div>` as unknown as EcoPagesElement,
});
