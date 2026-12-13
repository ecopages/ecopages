import { toPagePath } from '@ecopages/core';
import type { JsxCustomElementAttributes, JsxRenderable } from '@ecopages/jsx';
import { RadiantElement } from '@ecopages/radiant/core/radiant-element';
import { customElement } from '@ecopages/radiant/decorators/custom-element';
import { onEvent } from '@ecopages/radiant/decorators/on-event';
import { prop } from '@ecopages/radiant/decorators/prop';
import { state } from '@ecopages/radiant/decorators/state';
import { RuiAlert, RuiAlertDescription } from '@ecopages/radiant-ui/alert';
import {
	RuiMenuButton,
	RuiMenuButtonContent,
	RuiMenuButtonItem,
	RuiMenuButtonTrigger,
	type RuiMenuButtonSelectDetail,
} from '@ecopages/radiant-ui/menu-button';
import {
	loadVersionsManifest,
	pagePathUnder,
	versionLinks,
	versionNotice,
	type DocsVersionLink,
	type DocsVersionNotice,
} from '@ecopages/docs-kit/components';

/** Where a version element is rendered, which its attributes carry from the server render. */
export type DocsVersionElementProps = {
	/** The URL of the site's `versions.json`. */
	manifestUrl: string;
	/** The app's `basePath`, which the page's path in the address bar starts with. */
	basePath: string;
	/** The site's own `basePath`, where the current docs are served. */
	siteBasePath: string;
	/** The snapshot's id, or empty on the current docs. */
	snapshot?: string;
};

/**
 * The page's Site Path, read from the address bar, without the app's `basePath`, spelled in the app's
 * `build.pageFormat`, so a version link points at the URL that version's build writes.
 */
function currentPagePath(basePath: string): string {
	return toPagePath(pagePathUnder(window.location.pathname, basePath));
}

/**
 * The header's version picker: a menu of the versions in `versions.json`, each linking the same page in that version.
 *
 * @remarks
 * It renders nothing on the server and until the manifest loads, so a site without one, such as in development,
 * shows no picker. A snapshot reads the manifest the release workflow keeps up to date, so it lists versions released
 * after it. Choosing a version loads the page as a document, since each version is a build of its own.
 */
@customElement('docs-version-picker')
export class DocsVersionPickerElement extends RadiantElement {
	@prop({ type: String, attribute: 'manifest-url' }) manifestUrl = '';
	@prop({ type: String, attribute: 'base-path' }) basePath = '';
	@prop({ type: String, attribute: 'site-base-path' }) siteBasePath = '';
	@prop({ type: String }) snapshot = '';
	@prop({ type: String }) label = 'Version';
	@state links: DocsVersionLink[] = [];

	protected override onConnected(): void {
		if (!this.manifestUrl) return;
		void loadVersionsManifest(this.manifestUrl).then((versions) => {
			if (!versions) return;
			this.links = versionLinks(versions, {
				siteBasePath: this.siteBasePath,
				snapshot: this.snapshot || undefined,
				pagePath: currentPagePath(this.basePath),
			});
		});
	}

	@onEvent({ host: true, type: 'rui-change' })
	onSelect(event: CustomEvent<RuiMenuButtonSelectDetail>): void {
		const link = this.links.find((candidate) => candidate.href === event.detail.value);
		if (link && !link.selected) window.location.assign(link.href);
	}

	override render(): JsxRenderable {
		const selected = this.links.find((link) => link.selected);
		if (this.links.length === 0) return null;
		return (
			<RuiMenuButton class="docs-version-picker" placement="bottom-end">
				<RuiMenuButtonTrigger variant="ghost" size="sm" aria-label={`${this.label}: ${selected?.label ?? ''}`}>
					{selected?.label ?? this.label}
				</RuiMenuButtonTrigger>
				<RuiMenuButtonContent>
					{this.links.map((link) => (
						<RuiMenuButtonItem value={link.href} aria-current={link.selected ? 'page' : undefined}>
							{link.label}
						</RuiMenuButtonItem>
					))}
				</RuiMenuButtonContent>
			</RuiMenuButton>
		);
	}
}

/**
 * The banner of a snapshot older than the current version, or ahead of it, linking the same page on the current docs.
 *
 * @remarks
 * Rendered only on a snapshot. It renders nothing until `versions.json` loads and says which version is current, so
 * a snapshot learns of later releases without a rebuild, and a snapshot of the current version shows none.
 */
@customElement('docs-version-banner')
export class DocsVersionBannerElement extends RadiantElement {
	@prop({ type: String, attribute: 'manifest-url' }) manifestUrl = '';
	@prop({ type: String, attribute: 'base-path' }) basePath = '';
	@prop({ type: String, attribute: 'site-base-path' }) siteBasePath = '';
	@prop({ type: String }) snapshot = '';
	@prop({ type: String, attribute: 'outdated-label' }) outdatedLabel =
		'You are reading the docs of an older version.';
	@prop({ type: String, attribute: 'unreleased-label' }) unreleasedLabel =
		'You are reading the docs of an unreleased version.';
	@prop({ type: String, attribute: 'current-label' }) currentLabel = 'Read the current version';
	@state notice: DocsVersionNotice | null = null;
	@state currentHref = '';

	protected override onConnected(): void {
		if (!this.manifestUrl || !this.snapshot) return;
		void loadVersionsManifest(this.manifestUrl).then((versions) => {
			if (!versions) return;
			this.currentHref = `${this.siteBasePath}${currentPagePath(this.basePath)}`;
			this.notice = versionNotice(versions, this.snapshot);
		});
	}

	override render(): JsxRenderable {
		if (!this.notice) return null;
		return (
			<RuiAlert class="docs-version-banner" variant="warning" layout="banner">
				<RuiAlertDescription>
					{this.notice === 'unreleased' ? this.unreleasedLabel : this.outdatedLabel}{' '}
					<a href={this.currentHref}>{this.currentLabel}</a>
				</RuiAlertDescription>
			</RuiAlert>
		);
	}
}

declare module '@ecopages/jsx' {
	interface JsxCustomIntrinsicElements {
		'docs-version-picker': JsxCustomElementAttributes<DocsVersionPickerElement, Partial<DocsVersionElementProps>>;
		'docs-version-banner': JsxCustomElementAttributes<DocsVersionBannerElement, Partial<DocsVersionElementProps>>;
	}
}
