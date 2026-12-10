import { eco } from '@ecopages/core';
import { RuiButton } from '@ecopages/radiant-ui/button';
import type { ErrorPageTemplateProps } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { docs } from '@/docs.config';
import { DocsLayout } from '@/layouts/docs-layout';
import './500.css';

export default eco.page<ErrorPageTemplateProps, JsxRenderable>({
	layout: DocsLayout,
	metadata: ({ appConfig }) => ({ ...appConfig.defaultMetadata, origin: appConfig.baseUrl }),

	render: ({ message, stack }) => {
		return (
			<div class="error500">
				<div class="error500__content">
					<div class="error500__code" aria-hidden="true">
						500
					</div>
					<h1 class="error500__title">Something went wrong</h1>
					<p class="error500__message">
						{message ?? 'An unexpected error occurred while rendering this page.'}
					</p>
					{stack ? <pre class="error500__stack">{stack}</pre> : null}
					<div class="error500__actions">
						<RuiButton href={docs.urls.href('/')} variant="outline">
							Return Home
						</RuiButton>
					</div>
				</div>
			</div>
		);
	},
});
