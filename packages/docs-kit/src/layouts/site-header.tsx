import type { JsxRenderable } from '@ecopages/jsx';
import { RuiButton } from '@ecopages/radiant-ui/button';
import type { Docs, DocsHeaderLink } from '@ecopages/docs-kit/config';
import { SocialIcon } from './social-icons.tsx';
import { ThemeToggle } from './theme-toggle.tsx';
import { DocsVersionPicker } from './versions.tsx';

export type SiteHeaderProps = {
	docs: Docs;
	/** Before the brand, such as the docs layout's sidebar toggle. */
	start?: JsxRenderable;
	/** Replaces the brand inside the home link, which otherwise renders `site.logo` and `site.title`. */
	logo?: JsxRenderable;
	/** After the home link, such as a version badge. */
	afterBrand?: JsxRenderable;
	/** At the end of the header, before the links, such as a search trigger. Empty by default. */
	search?: JsxRenderable;
};

export type SiteActionsProps = {
	docs: Docs;
	/**
	 * The theme toggle's `data-eco-persist` id. A second `SiteActions` on the page needs its own, so client navigation
	 * keeps each toggle in its place.
	 */
	persistId?: string;
};

/**
 * The social links from `docs.site` and the colour-scheme toggle, which the header shows and a mobile drawer can
 * repeat.
 */
export function SiteActions({ docs, persistId }: SiteActionsProps): JsxRenderable {
	return (
		<div class="docs-site-actions">
			{docs.site.social.map((link) => (
				<RuiButton
					class="docs-site-header__social"
					href={link.href}
					target="_blank"
					rel="noopener noreferrer"
					variant="ghost"
					size="sm"
					aria-label={link.label}
				>
					<SocialIcon icon={link.icon} />
				</RuiButton>
			))}
			<ThemeToggle label="Theme" persistId={persistId} colorScheme={docs.colorScheme} />
		</div>
	);
}

/** The logo and the title from the site config, as the home link shows them. */
function SiteBrand({ docs }: { docs: Docs }): JsxRenderable {
	const { title, logo } = docs.site;
	const images = !logo
		? []
		: 'src' in logo
			? [{ src: logo.src, variant: undefined }]
			: [
					{ src: logo.light, variant: 'light' },
					{ src: logo.dark, variant: 'dark' },
				];

	return (
		<>
			{images.map((image) => (
				<img
					class="docs-site-header__logo"
					data-variant={image.variant}
					src={docs.urls.href(image.src)}
					alt={logo?.alt ?? ''}
				/>
			))}
			<span class={logo?.replacesTitle ? 'docs-site-header__title docs-sr-only' : 'docs-site-header__title'}>
				{title}
			</span>
		</>
	);
}

/**
 * One of the header's links from `site.nav`: its label, or its icon named by the label, hidden below `hideBelow`.
 */
function HeaderLink({ docs, link }: { docs: Docs; link: DocsHeaderLink }): JsxRenderable {
	const iconOnly = link.icon !== undefined && link.icon !== null;
	return (
		<RuiButton
			class={iconOnly ? 'docs-site-header__link docs-site-header__link--icon' : 'docs-site-header__link'}
			href={docs.urls.href(link.href)}
			target={link.target}
			rel={link.rel ?? (link.target === '_blank' ? 'noopener noreferrer' : undefined)}
			aria-label={iconOnly ? link.label : undefined}
			title={iconOnly ? link.label : undefined}
			data-hide-below={link.hideBelow}
			variant="ghost"
			size="sm"
		>
			{iconOnly ? link.icon : link.label}
		</RuiButton>
	);
}

/**
 * The header every page of a docs site shares: the brand, the version picker while the `versions` feature is on, the
 * header links, the social links and the colour-scheme toggle, all read from `docs.site`.
 *
 * @remarks
 * `BaseLayout` and `DocsLayout` render it; the docs layout adds the sidebar toggle in `start`. A site that needs
 * another header passes its own to a layout's `header` slot and can render this one inside it.
 */
export function SiteHeader({ docs, start, logo, afterBrand, search }: SiteHeaderProps): JsxRenderable {
	return (
		<header class="docs-site-header">
			<div class="docs-site-header__inner">
				<div class="docs-site-header__start">
					{start}
					<a class="docs-site-header__brand" href={docs.urls.href('/')}>
						{logo ?? <SiteBrand docs={docs} />}
					</a>
					<DocsVersionPicker docs={docs} />
					{afterBrand}
				</div>
				{search ? <div class="docs-site-header__search">{search}</div> : null}
				<nav class="docs-site-header__nav" aria-label="Site">
					{docs.site.nav.map((link) => (
						<HeaderLink docs={docs} link={link} />
					))}
					<div class="docs-site-header__actions">
						<SiteActions docs={docs} />
					</div>
				</nav>
			</div>
		</header>
	);
}
