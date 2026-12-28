import type { JsxRenderable } from '@ecopages/jsx';
import {
	RuiSidebar,
	RuiSidebarContent,
	RuiSidebarFooter,
	RuiSidebarGroup,
	RuiSidebarGroupHeader,
	RuiSidebarInset,
	RuiSidebarMenu,
	RuiSidebarMenuButton,
	RuiSidebarMenuItem,
	RuiSidebarProvider,
	RuiSidebarSeparator,
	RuiSidebarTrigger,
} from '@ecopages/radiant-ui/sidebar';
import { RuiToc } from '@ecopages/radiant-ui/toc';
import {
	buildDocsCrumbs,
	flattenDocsNav,
	type DocsCrumb,
	type DocsNav,
	type DocsNavItem,
} from '@ecopages/docs-kit/components';
import type { Docs } from '@ecopages/docs-kit/config';
import type { DocsShellSlots } from './base-layout.tsx';
import { DocsBadge } from './docs-badge.tsx';
import { DocsBody } from './docs-body.tsx';
import { DocsVersionBanner } from './versions.tsx';
import { DocsBreadcrumb } from './docs-breadcrumb.tsx';
import { DocsPagination } from './docs-pagination.tsx';
import { SiteFooter } from './site-footer.tsx';
import { SiteActions, SiteHeader } from './site-header.tsx';

const ECO_NAVIGATION_EVENTS = 'eco:page-load,eco:after-swap';

/** Which headings of the article the table of contents lists. */
export type DocsTocOptions = {
	/** The headings listed, as a selector: `h2,h3` by default. */
	headings?: string;
	/**
	 * Headings left out, and the headings inside them, as a selector: `[data-toc-exclude]` by default, so a demo that
	 * renders headings of its own is wrapped in an element with `data-toc-exclude`.
	 */
	exclude?: string;
};

/**
 * The selector the table of contents finds its headings with: `toc.headings`, less those that match `toc.exclude`
 * or sit inside an element that does.
 */
export function docsTocHeadingSelector(toc: DocsTocOptions = {}): string {
	const { headings = 'h2,h3', exclude = '[data-toc-exclude]' } = toc;
	return `:is(${headings}):not(${exclude}, ${exclude} *)`;
}

export type DocsLayoutProps = DocsShellSlots & {
	docs: Docs;
	/** The sidebar, which also orders the crumbs and the previous and next links. */
	nav: DocsNav;
	/** The Site Path of the current page, as `docs.urls.page()` gives it; an error page has none. */
	currentPath?: string;
	/**
	 * The breadcrumb trail above the article, `buildDocsCrumbs(nav, currentPath, { label: docs.labels.docs })` when
	 * left out.
	 *
	 * @remarks
	 * A site passes its own to add a home crumb with `buildDocsCrumbs()`'s `home` option, or to give a second
	 * collection a trail of its own; the head's JSON-LD should list the same trail.
	 */
	crumbs?: readonly DocsCrumb[];
	/**
	 * The id the sidebar persists by across client navigation.
	 *
	 * @remarks
	 * A site with a second collection, such as a `/dev` section with its own sidebar, renders this layout with that
	 * collection's `nav` and another id: a shared id would keep one area's sidebar on the other's pages.
	 */
	sidebarId?: string;
	/** Below the sidebar's links. */
	sidebarFooter?: JsxRenderable;
	/** Beside the breadcrumb, such as a Copy for LLM button. */
	pageActions?: JsxRenderable;
	/** Between the article and the previous and next links. */
	afterArticle?: JsxRenderable;
	/** Which headings the table of contents lists. */
	toc?: DocsTocOptions;
	children: JsxRenderable;
};

/**
 * The sidebar toggles the docs header shows on small screens. A custom `header` renders them to keep them.
 *
 * @remarks
 * The open drawer is modal and covers the screen, so the page around it is `inert`. `data-modal-keep` leaves the
 * toggle that closes it usable; it is the only way out for someone without a keyboard who opens no link.
 */
export function DocsSidebarTriggers({ docs, sidebarId }: { docs: Docs; sidebarId: string }): JsxRenderable {
	return (
		<>
			<RuiSidebarTrigger
				class="docs-layout__trigger"
				placement="header"
				data-modal-keep=""
				controls={sidebarId}
				triggerLabel={docs.labels.closeNavigation}
			/>
			<RuiSidebarTrigger
				class="docs-layout__trigger"
				placement="inset"
				controls={sidebarId}
				triggerLabel={docs.labels.openNavigation}
			/>
		</>
	);
}

/**
 * The sidebar title of a section with a landing page, linking there, with the landing page's compact badge beside it
 * as a page link has its own.
 */
function DocsSectionLink({
	docs,
	landing,
	title,
	currentPath,
}: {
	docs: Docs;
	landing: DocsNavItem;
	title: string;
	currentPath: string | undefined;
}): JsxRenderable {
	const link = (
		<a
			class="docs-layout__section-link"
			data-ref="menu-button"
			href={docs.urls.href(landing.href)}
			aria-current={landing.href === currentPath ? 'page' : undefined}
		>
			{title}
		</a>
	);
	return landing.badge ? (
		<span class="docs-nav-label">
			{link}
			<DocsBadge docs={docs} badge={landing.badge} compact />
		</span>
	) : (
		link
	);
}

function DocsSidebarNavLink({ docs, page }: { docs: Docs; page: DocsNavItem }): JsxRenderable {
	return (
		<RuiSidebarMenuButton as="a" href={docs.urls.href(page.href)}>
			{page.badge ? (
				<span class="docs-nav-label">
					<span>{page.title}</span>
					<DocsBadge docs={docs} badge={page.badge} compact />
				</span>
			) : (
				page.title
			)}
		</RuiSidebarMenuButton>
	);
}

/**
 * @remarks
 * A section with a landing page links its title there, marked as the current page on the landing page itself. The
 * link is a `menu-button` of the sidebar, so `matchActive` keeps that mark in step with the URL after a client
 * navigation, as it does for the page links: the sidebar persists across navigations and is not rendered again.
 */
function DocsSidebarNav({
	docs,
	nav,
	currentPath,
}: {
	docs: Docs;
	nav: DocsNav;
	currentPath: string | undefined;
}): JsxRenderable {
	return (
		<>
			{nav.sections.map((section, index) => (
				<>
					{index > 0 ? <RuiSidebarSeparator aria-label="Section divider" /> : null}
					<RuiSidebarGroup aria-label={section.title}>
						<RuiSidebarGroupHeader
							label={
								<>
									{section.icon ? <span class="rui-sidebar__group-icon">{section.icon}</span> : null}
									{section.landing ? (
										<DocsSectionLink
											docs={docs}
											landing={section.landing}
											title={section.title}
											currentPath={currentPath}
										/>
									) : (
										<span>{section.title}</span>
									)}
								</>
							}
						/>
						<RuiSidebarMenu aria-label={`${section.title} links`}>
							{section.items.map((page) => (
								<RuiSidebarMenuItem>
									<DocsSidebarNavLink docs={docs} page={page} />
									{page.children?.length ? (
										<RuiSidebarMenu
											class="docs-layout__sub-menu"
											aria-label={`${page.title} links`}
										>
											{page.children.map((child) => (
												<RuiSidebarMenuItem>
													<DocsSidebarNavLink docs={docs} page={child} />
												</RuiSidebarMenuItem>
											))}
										</RuiSidebarMenu>
									) : null}
								</RuiSidebarMenuItem>
							))}
						</RuiSidebarMenu>
					</RuiSidebarGroup>
				</>
			))}
		</>
	);
}

/**
 * The layout of a docs page: the site header with the sidebar toggle, the sidebar, the breadcrumb, the article, the
 * previous and next links, the footer of trust links when the site has any, and the table of contents.
 *
 * @remarks
 * `docsLayout()` renders it with the site's `docs`, nav and slots; a site that needs its own Layout renders it the
 * same way. `@ecopages/docs-kit/elements` registers the elements it renders.
 */
export function DocsLayout({
	docs,
	nav,
	currentPath,
	crumbs = buildDocsCrumbs(nav, currentPath, { label: docs.labels.docs }),
	sidebarId = 'docs-sidebar',
	header,
	logo,
	afterBrand,
	search,
	banner,
	sidebarFooter,
	pageActions,
	afterArticle,
	toc,
	children,
}: DocsLayoutProps): JsxRenderable {
	const badge = flattenDocsNav(nav).find((item) => item.href === currentPath)?.badge;
	return (
		<DocsBody notice={<DocsVersionBanner docs={docs} />} banner={banner}>
			<RuiSidebarProvider
				layout="docs"
				class="docs-layout"
				siteHeader={
					header ?? (
						<SiteHeader
							docs={docs}
							logo={logo}
							afterBrand={afterBrand}
							search={search}
							start={<DocsSidebarTriggers docs={docs} sidebarId={sidebarId} />}
						/>
					)
				}
				sidebar={
					<RuiSidebar
						id={sidebarId}
						data={{ ecoPersist: sidebarId }}
						collapsible="off"
						defaultWidth={250}
						mobileBreakpoint={768}
						mobileDefaultOpen={false}
						label={docs.labels.navigation}
						matchActive
						scrollActiveOnMount
						navigationEvents={ECO_NAVIGATION_EVENTS}
					>
						<RuiSidebarContent aria-label={docs.labels.navigation}>
							<DocsSidebarNav docs={docs} nav={nav} currentPath={currentPath} />
						</RuiSidebarContent>
						<RuiSidebarFooter class={sidebarFooter ? undefined : 'docs-layout__footer--drawer'}>
							{sidebarFooter}
							<div class="docs-layout__drawer-actions">
								<SiteActions docs={docs} persistId={`${sidebarId}-theme-toggle`} />
							</div>
						</RuiSidebarFooter>
					</RuiSidebar>
				}
			>
				<RuiSidebarInset>
					<div class="docs-layout__content">
						{crumbs.length > 0 || pageActions ? (
							<div class="docs-layout__bar">
								<DocsBreadcrumb docs={docs} crumbs={crumbs} />
								{pageActions}
							</div>
						) : null}
						{badge ? (
							<div class="docs-layout__badges">
								<DocsBadge docs={docs} badge={badge} />
							</div>
						) : null}
						<article class="docs-layout__article prose">{children}</article>
						{afterArticle}
						<DocsPagination docs={docs} nav={nav} currentPath={currentPath} />
						<SiteFooter docs={docs} />
					</div>
				</RuiSidebarInset>
				<RuiToc
					class="docs-layout__toc"
					target=".docs-layout__content"
					headingSelector={docsTocHeadingSelector(toc)}
					label="On this page"
					scrollOffset={120}
					navigationEvents={ECO_NAVIGATION_EVENTS}
				/>
			</RuiSidebarProvider>
		</DocsBody>
	);
}
