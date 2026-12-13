import { eco, isDevelopmentRuntime } from '@ecopages/core';
import { RuiButton } from '@ecopages/radiant-ui/button';
import { RuiHeading, RuiHeadingDescription, RuiHeadingEyebrow, RuiHeadingTitle } from '@ecopages/radiant-ui/heading';
import { ErrorDiagnostics } from '@/components/error-diagnostics';
import { docsLayout } from '@ecopages/docs-kit/layouts';
import { entries } from 'ecopages:content/docs';
import { docs } from '@/docs.config';
import { siteLayout } from '@/layouts/site-layout';
import type { ErrorPageTemplateProps } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';

/**
 * @remarks
 * Not the kit's `docsErrorPage()`: this one shows the error diagnostics while developing.
 */
export default eco.page<ErrorPageTemplateProps, JsxRenderable>({
	layout: docsLayout(docs, { ...siteLayout, nav: docs.nav(entries) }),
	metadata: ({ appConfig }) => appConfig.defaultMetadata,
	dependencies: {
		stylesheets: ['./500.css'],
	},

	render: ({ message, stack }) => {
		const showDiagnostics = isDevelopmentRuntime() && Boolean(message || stack);

		return (
			<div class="error500 unstyled">
				<div class="error500__content">
					<RuiHeading align="center" class="error500__heading">
						<RuiHeadingEyebrow>ERROR 500</RuiHeadingEyebrow>
						<RuiHeadingTitle as="h1">Something went wrong</RuiHeadingTitle>
						<RuiHeadingDescription>
							The documentation site hit an unexpected error. Try again, or return to a stable starting
							point.
						</RuiHeadingDescription>
					</RuiHeading>
					{showDiagnostics ? <ErrorDiagnostics message={message} stack={stack} /> : null}
					<div class="error500__actions">
						<RuiButton href={docs.urls.href('/')} variant="outline">
							Return Home
						</RuiButton>
						<RuiButton href={docs.urls.href('/docs/getting-started/introduction/')} variant="ghost">
							Open docs
						</RuiButton>
					</div>
					<p class="error500__hint">Error details are available only while developing locally.</p>
				</div>
			</div>
		);
	},
});
