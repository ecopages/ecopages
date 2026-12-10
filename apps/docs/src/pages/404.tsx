import { eco } from '@ecopages/core';
import { RuiButton } from '@ecopages/radiant-ui/button';
import { DocsLayout } from '@/layouts/docs-layout';
import type { ErrorPageTemplateProps } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';

export default eco.page<ErrorPageTemplateProps, JsxRenderable>({
	layout: DocsLayout,
	metadata: ({ appConfig }) => ({ ...appConfig.defaultMetadata, origin: appConfig.baseUrl }),
	dependencies: {
		stylesheets: ['./404.css'],
	},

	render: () => {
		return (
			<div class="error404 unstyled">
				<div class="error404__content">
					<div class="error404__code" aria-hidden="true">
						404
					</div>
					<h1 class="error404__title">Page Not Found</h1>
					<p class="error404__message">
						We couldn't find the page you're looking for. It might have been moved or deleted.
					</p>
					<div class="error404__actions">
						<RuiButton href="/" variant="outline">
							Return Home
						</RuiButton>
						<RuiButton href="/docs/getting-started/introduction" variant="ghost">
							Docs
						</RuiButton>
					</div>
					<p class="error404__hint">
						Next: <a href="/llms.txt">llms.txt</a>
						{' · '}
						<a href="/docs/getting-started/introduction">documentation index</a>
					</p>
				</div>
			</div>
		);
	},
});
