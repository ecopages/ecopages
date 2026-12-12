import type { JsxRenderable } from '@ecopages/jsx';
import type { Docs, DocsTrustLinks } from '@ecopages/docs-kit/config';

const TRUST_LABELS: Readonly<Record<keyof DocsTrustLinks, string>> = {
	about: 'About',
	contact: 'Contact',
	privacy: 'Privacy',
	terms: 'Terms',
};

export type SiteFooterProps = { docs: Docs };

/**
 * The footer of both layouts: the site's trust links, `site.trust`, in a fixed order. It renders nothing when the
 * site gives none.
 */
export function SiteFooter({ docs }: SiteFooterProps): JsxRenderable {
	const trust = docs.site.trust ?? {};
	const links = (Object.keys(TRUST_LABELS) as (keyof DocsTrustLinks)[]).flatMap((name) => {
		const href = trust[name];
		return href ? [{ label: TRUST_LABELS[name], href }] : [];
	});
	if (links.length === 0) return null;
	return (
		<footer class="docs-site-footer">
			<nav aria-label="Site">
				<ul class="docs-site-footer__links">
					{links.map((link) => (
						<li>
							<a href={docs.urls.href(link.href)}>{link.label}</a>
						</li>
					))}
				</ul>
			</nav>
		</footer>
	);
}
