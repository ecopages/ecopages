import { eco } from '@ecopages/core';
import RequestNote from '@/components/request-note.md';
import { getPageTestId } from '@/data/primary-links';
import { requestInfoMiddleware } from '@/handlers/demo-middleware';
import { requestInfoBaseLayout } from '@/layouts/base-layout';

/**
 * @remarks
 * An MDX file that is a Page declares only a Layout and Dependencies, so a Page that needs middleware imports the MDX
 * content and passes it what `props` read from the Locals.
 */
export default eco.page({
	layout: requestInfoBaseLayout,
	cache: 'dynamic',
	middleware: [requestInfoMiddleware],
	metadata: () => ({ title: 'Middleware with MDX', description: 'MDX content on a Page that reads Locals.' }),
	props: ({ locals }) => ({ requestId: locals.requestInfo.requestId }),
	render: ({ requestId }) => (
		<div class="page" data-testid={getPageTestId('/patterns/middleware-mdx')}>
			<header class="page-header">
				<h1 class="page-title">Middleware with MDX</h1>
				<p class="page-lead">
					An MDX Page cannot declare middleware, so a Kita Page runs it and renders the MDX content.
				</p>
			</header>
			<div class="text-sm leading-6">
				<RequestNote requestId={requestId} />
			</div>
		</div>
	),
});
