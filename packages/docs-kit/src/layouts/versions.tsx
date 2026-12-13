import { getBasePath } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import type { Docs } from '@ecopages/docs-kit/config';
import type { DocsVersionElementProps } from '../elements/versions.tsx';

/** The attributes both version elements read, from the build running the render. */
function versionAttributes(docs: Docs): DocsVersionElementProps {
	const build = docs.urls.buildVersion();
	return {
		manifestUrl: docs.urls.versionsManifest(),
		basePath: getBasePath(),
		siteBasePath: build.siteBasePath,
		snapshot: build.kind === 'snapshot' ? build.id : '',
	};
}

/**
 * The header's version picker while the `versions` feature is on, else nothing.
 *
 * @remarks
 * It renders the `docs-version-picker` element, which `@ecopages/docs-kit/elements` registers; the element fills
 * itself from `versions.json` in the browser.
 */
export function DocsVersionPicker({ docs }: { docs: Docs }): JsxRenderable {
	if (!docs.features.versions) return null;
	const { manifestUrl, basePath, siteBasePath, snapshot } = versionAttributes(docs);
	return (
		<docs-version-picker
			attr:manifest-url={manifestUrl}
			attr:base-path={basePath}
			attr:site-base-path={siteBasePath}
			attr:snapshot={snapshot || undefined}
			attr:label={docs.labels.versionPicker}
		/>
	);
}

/**
 * The banner of a snapshot that is not the current version, linking the same page on the current docs; nothing on
 * the current docs or while the `versions` feature is off.
 *
 * @remarks
 * It renders the `docs-version-banner` element, which shows itself once `versions.json` says the snapshot is older,
 * or newer, than the current version.
 */
export function DocsVersionBanner({ docs }: { docs: Docs }): JsxRenderable {
	if (!docs.features.versions) return null;
	const { manifestUrl, basePath, siteBasePath, snapshot } = versionAttributes(docs);
	if (!snapshot) return null;
	return (
		<docs-version-banner
			attr:manifest-url={manifestUrl}
			attr:base-path={basePath}
			attr:site-base-path={siteBasePath}
			attr:snapshot={snapshot}
			attr:outdated-label={docs.labels.outdatedVersion}
			attr:unreleased-label={docs.labels.unreleasedVersion}
			attr:current-label={docs.labels.currentVersion}
		/>
	);
}
