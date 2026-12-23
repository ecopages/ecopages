/** @jsxImportSource @ecopages/jsx */
import { eco } from '@ecopages/core';
import { getPageTestId } from '@/data/primary-links';
import { requestInfoMiddleware } from '@/handlers/demo-middleware';
import { requestInfoBaseLayout } from '@/layouts/base-layout';

export default eco.page({
	layout: requestInfoBaseLayout,
	cache: 'dynamic',
	middleware: [requestInfoMiddleware],
	metadata: () => ({ title: 'Middleware in Ecopages JSX', description: 'An Ecopages JSX Page that reads Locals.' }),
	props: ({ locals }) => ({ requestId: locals.requestInfo.requestId }),
	render: ({ requestId }) => (
		<div class="page" data-testid={getPageTestId('/patterns/middleware-jsx')}>
			<header class="page-header">
				<h1 class="page-title">Middleware in Ecopages JSX</h1>
				<p class="page-lead">
					The Page reads the request id from the Locals in <code>props</code>, and the Layout gets it through
					its props factory.
				</p>
			</header>
			<p class="text-sm leading-6">
				Request id: <span data-testid="request-id">{requestId}</span>
			</p>
		</div>
	),
});
