import type { JsxRenderable } from '@ecopages/jsx';
import type { Docs } from '@ecopages/docs-kit/config';
import { DocsBody } from './docs-body.tsx';
import { DocsVersionBanner } from './versions.tsx';
import { SiteFooter } from './site-footer.tsx';
import { SiteHeader } from './site-header.tsx';

/** The slots both layouts share. Each is empty, or the kit's default, when left out. */
export type DocsShellSlots = {
	/** Replaces the whole header. Render `SiteHeader` inside it to keep the default one. */
	header?: JsxRenderable;
	/** Replaces the brand inside the header's home link. */
	logo?: JsxRenderable;
	/** In the header, after the home link, such as a version badge. */
	afterBrand?: JsxRenderable;
	/** In the header, between the brand and the links, such as a search trigger. */
	search?: JsxRenderable;
	/** A full-width strip above the header, such as an announcement. */
	banner?: JsxRenderable;
};

export type BaseLayoutProps = DocsShellSlots & {
	docs: Docs;
	/** Classes for the `<main>` that holds the page. */
	class?: string;
	children: JsxRenderable;
};

/**
 * The layout of a page outside the docs, such as the home page: the site header above a centred `<main>`, then the
 * footer of trust links when the site has any.
 *
 * @remarks
 * The `<main>` has no padding: the page's own markup sets its spacing.
 * `docsBaseLayout()` renders it with the site's `docs` and slots, so a site never copies the kit's markup.
 */
export function BaseLayout({
	docs,
	header,
	logo,
	afterBrand,
	search,
	banner,
	class: className,
	children,
}: BaseLayoutProps): JsxRenderable {
	return (
		<DocsBody notice={<DocsVersionBanner docs={docs} />} banner={banner}>
			{header ?? <SiteHeader docs={docs} logo={logo} afterBrand={afterBrand} search={search} />}
			<main class={className ? `docs-base-layout__main ${className}` : 'docs-base-layout__main'}>{children}</main>
			<SiteFooter docs={docs} />
		</DocsBody>
	);
}
