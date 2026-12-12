import type { JsxRenderable } from '@ecopages/jsx';
import { RuiButton } from '@ecopages/radiant-ui/button';
import type { Docs } from '@ecopages/docs-kit/config';

export type DocsErrorViewProps = {
	docs: Docs;
	/** The HTTP status: `404` renders the not-found view, any other the error view. */
	status: number;
	/** The error's public message, shown on the error view. */
	message?: string;
	/** The stack, which core passes only for a 5xx page in development. */
	stack?: string;
	/** The Site Path of the first docs page, which the not-found view links to. */
	docsHref?: string;
	/** The Site Path of the app's sitemap, which the not-found view links to, or `null` when the app writes none. */
	sitemapPath?: string | null;
};

/**
 * The body of a docs site's error pages: the status, what happened, and links home and to the docs.
 *
 * @remarks
 * The not-found view also links the documentation index, `llms.txt` when that feature is on, and the sitemap at
 * `sitemapPath` when the app writes one, so an agent that reads the HTML can recover as it would from `/404.md`.
 * It renders inside the docs layout's `prose` article, so it carries `unstyled`, the class a site's prose styles
 * skip, as the code tabs do: its own stylesheet, `css/error-pages.css`, sets its type.
 */
export function DocsErrorView({
	docs,
	status,
	message,
	stack,
	docsHref,
	sitemapPath = null,
}: DocsErrorViewProps): JsxRenderable {
	if (status === 404) {
		return (
			<div class="docs-error unstyled">
				<div class="docs-error__content">
					<div class="docs-error__code" aria-hidden="true">
						404
					</div>
					<h1 class="docs-error__title">Page Not Found</h1>
					<p class="docs-error__message">
						We couldn't find the page you're looking for. It might have been moved or deleted.
					</p>
					<div class="docs-error__actions">
						<RuiButton href={docs.urls.href('/')} variant="outline">
							Return Home
						</RuiButton>
						{docsHref ? (
							<RuiButton href={docs.urls.href(docsHref)} variant="ghost">
								{docs.labels.docs}
							</RuiButton>
						) : null}
					</div>
					<p class="docs-error__hint">
						Next:{' '}
						{[
							...(docsHref ? [{ label: docs.labels.docsIndex, href: docsHref }] : []),
							...(docs.features.llmsTxt ? [{ label: 'llms.txt', href: docs.urls.llmsTxt() }] : []),
							...(sitemapPath ? [{ label: 'sitemap', href: sitemapPath }] : []),
						].map((link, index) => (
							<>
								{index > 0 ? ' · ' : null}
								<a href={docs.urls.href(link.href)}>{link.label}</a>
							</>
						))}
					</p>
				</div>
			</div>
		);
	}
	return (
		<div class="docs-error unstyled">
			<div class="docs-error__content">
				<div class="docs-error__code" aria-hidden="true">
					{String(status)}
				</div>
				<h1 class="docs-error__title">Something went wrong</h1>
				<p class="docs-error__message docs-error__message--wide">
					{message ?? 'An unexpected error occurred while rendering this page.'}
				</p>
				{stack ? <pre class="docs-error__stack">{stack}</pre> : null}
				<div class="docs-error__actions">
					<RuiButton href={docs.urls.href('/')} variant="outline">
						Return Home
					</RuiButton>
				</div>
			</div>
		</div>
	);
}
