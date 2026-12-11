import type { JsxRenderable } from '@ecopages/jsx';
import {
	RuiBreadcrumb,
	RuiBreadcrumbItem,
	RuiBreadcrumbLink,
	RuiBreadcrumbList,
	RuiBreadcrumbPage,
	RuiBreadcrumbSeparator,
} from '@ecopages/radiant-ui/breadcrumb';
import type { DocsCrumb } from '@ecopages/docs-kit/components';
import type { Docs } from '@ecopages/docs-kit/config';
import { DocsBadge } from './docs-badge.tsx';

export type DocsBreadcrumbProps = {
	docs: Docs;
	/** The trail from `buildDocsCrumbs()`; its last crumb is the current page. */
	crumbs: readonly DocsCrumb[];
};

/**
 * The breadcrumb trail above a docs page.
 *
 * @remarks
 * The head renders the same trail as JSON-LD with `breadcrumbListJsonLd()`, from the Page's metadata.
 */
export function DocsBreadcrumb({ docs, crumbs }: DocsBreadcrumbProps): JsxRenderable {
	return crumbs.length === 0 ? null : (
		<div class="docs-breadcrumb">
			<RuiBreadcrumb label="Page location">
				<RuiBreadcrumbList>
					{crumbs.map((crumb, index) => (
						<>
							{index > 0 ? <RuiBreadcrumbSeparator /> : null}
							<RuiBreadcrumbItem>
								{index < crumbs.length - 1 ? (
									<RuiBreadcrumbLink href={docs.urls.href(crumb.href)}>
										{crumb.label}
									</RuiBreadcrumbLink>
								) : (
									<>
										<RuiBreadcrumbPage>{crumb.label}</RuiBreadcrumbPage>
										<DocsBadge docs={docs} badge={crumb.badge} compact />
									</>
								)}
							</RuiBreadcrumbItem>
						</>
					))}
				</RuiBreadcrumbList>
			</RuiBreadcrumb>
		</div>
	);
}
