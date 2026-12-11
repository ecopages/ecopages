import type { JsxRenderable } from '@ecopages/jsx';
import { RuiBadge, type RuiBadgeVariant } from '@ecopages/radiant-ui/badge';
import type { Docs, DocsBadgeTone } from '@ecopages/docs-kit/config';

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

/**
 * The radiant-ui badge each tone renders as.
 *
 * @remarks
 * radiant-ui has no info, success or warning badge, so those render as `muted` and `docs-layout.css` colours them from
 * the theme's `--info-container`, `--success-container` and `--warning-container` tokens by `data-tone`.
 */
const TONE_VARIANTS: Readonly<Record<DocsBadgeTone, RuiBadgeVariant>> = {
	neutral: 'muted',
	info: 'muted',
	success: 'muted',
	warning: 'muted',
	danger: 'destructive',
};

/**
 * The icons of the kit's own badges.
 *
 * @remarks
 * They show only on the kit's own entries, which `docs.badges` marks `kit`: a site badge under the same key replaces
 * the kit's whole, icon included.
 */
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
	const entry = docs.badges[badge]!;
	const { label, tone = 'neutral' } = entry;
	const icon = entry.kit ? KIT_BADGE_ICONS[badge]?.() : entry.icon;
	const iconOnly = compact && icon !== null && icon !== undefined;
	return (
		<RuiBadge
			variant={TONE_VARIANTS[tone]}
			class="docs-badge"
			data-badge={badge}
			data-tone={tone}
			title={iconOnly ? label : undefined}
			aria-label={iconOnly ? label : undefined}
			role={iconOnly ? 'img' : undefined}
		>
			{icon}
			{iconOnly ? null : <span class="docs-badge__label">{label}</span>}
		</RuiBadge>
	);
}
