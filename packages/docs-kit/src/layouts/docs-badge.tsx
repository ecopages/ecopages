import type { JsxRenderable } from '@ecopages/jsx';
import { RuiBadge } from '@ecopages/radiant-ui/badge';
import type { Docs } from '@ecopages/docs-kit/config';

function FlaskIcon(): JsxRenderable {
	return (
		<svg
			xmlns="http://www.w3.org/2000/svg"
			width="14"
			height="14"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="1.5"
			stroke-linecap="round"
			stroke-linejoin="round"
			aria-hidden="true"
			focusable="false"
		>
			<path d="M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2" />
			<path d="M6.453 15h11.094" />
			<path d="M8.5 2h7" />
		</svg>
	);
}

/** The icons of the kit's own badges, which a site's badge under the same key shows unless it sets `icon`. */
const KIT_BADGE_ICONS: Readonly<Record<string, () => JsxRenderable>> = {
	experimental: FlaskIcon,
};

export type DocsBadgeProps = {
	docs: Docs;
	/** The key of the badge in `docs.badges`; nothing renders when it is unset or names no badge. */
	badge: string | undefined;
	/**
	 * Shows only the icon, with the label as its accessible name and tooltip, when the badge has one, as the sidebar
	 * and the breadcrumb do.
	 */
	compact?: boolean;
};

/**
 * A page's badge, from frontmatter `badge` and the site's `docs.badges`.
 *
 * @remarks
 * The kit renders it beside a page's sidebar link and its breadcrumb, compact, and above its article, with its label.
 */
export function DocsBadge({ docs, badge, compact = false }: DocsBadgeProps): JsxRenderable {
	if (badge === undefined || !Object.hasOwn(docs.badges, badge)) return null;
	const { label, icon: ownIcon, tone = 'muted' } = docs.badges[badge]!;
	const icon = ownIcon !== undefined ? ownIcon : KIT_BADGE_ICONS[badge]?.();
	const iconOnly = compact && icon !== null && icon !== undefined;
	return (
		<RuiBadge
			variant={tone}
			class="docs-badge"
			data-badge={badge}
			title={iconOnly ? label : undefined}
			aria-label={iconOnly ? label : undefined}
			role={iconOnly ? 'img' : undefined}
		>
			{icon}
			{iconOnly ? null : <span class="docs-badge__label">{label}</span>}
		</RuiBadge>
	);
}
