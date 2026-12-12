import { parseVersionsManifest, type DocsVersion } from '../config/versions.ts';

const manifests = new Map<string, Promise<readonly DocsVersion[] | null>>();

/**
 * Fetches and reads the site's `versions.json` once per document, or `null` when it cannot be loaded or read.
 *
 * @remarks
 * The version picker and the banner share one request. A failed load is dropped, so the next page that asks fetches
 * again; a manifest that does not parse is reported in the console, since it is the release workflow's output.
 */
export function loadVersionsManifest(url: string): Promise<readonly DocsVersion[] | null> {
	let pending = manifests.get(url);
	if (!pending) {
		pending = fetch(url)
			.then(async (response) => (response.ok ? parseVersionsManifest(await response.json()) : null))
			.catch((error: unknown) => {
				if (error instanceof TypeError && error.message.startsWith('[@ecopages/docs-kit]'))
					console.error(error);
				return null;
			});
		manifests.set(url, pending);
		void pending.then((versions) => {
			if (!versions) manifests.delete(url);
		});
	}
	return pending;
}

/** Where the reader is: the site's own `basePath`, the snapshot they read (`undefined` on the current docs) and the page. */
export type DocsVersionContext = {
	siteBasePath: string;
	snapshot: string | undefined;
	/** The page's Site Path, without the app's `basePath`. */
	pagePath: string;
};

/** One version in the picker: the same page in that version. */
export type DocsVersionLink = {
	id: string;
	label: string;
	href: string;
	/** Whether this is the version the reader is on. */
	selected: boolean;
};

/**
 * The versions the picker lists, in manifest order, each linking the same page: at the site's own `basePath` for the
 * current version, under `<site basePath>/<id>` for a snapshot.
 *
 * @remarks
 * A hidden version is left out unless the reader is on it. On the current docs the selected version is the one the
 * manifest marks current; on a snapshot, the snapshot's own.
 */
export function versionLinks(versions: readonly DocsVersion[], context: DocsVersionContext): DocsVersionLink[] {
	const { siteBasePath, snapshot, pagePath } = context;
	const selected = snapshot ?? versions.find((version) => version.current)?.id;
	return versions
		.filter((version) => !version.hidden || version.id === selected)
		.map((version) => ({
			id: version.id,
			label: version.label,
			href: version.current ? `${siteBasePath}${pagePath}` : `${siteBasePath}/${version.id}${pagePath}`,
			selected: version.id === selected,
		}));
}

/** What the banner of a snapshot says. */
export type DocsVersionNotice = 'outdated' | 'unreleased';

/**
 * The banner a snapshot shows: none when the manifest marks no version current or marks the snapshot's own,
 * `unreleased` when the snapshot's entry has that status, else `outdated`.
 */
export function versionNotice(versions: readonly DocsVersion[], snapshot: string): DocsVersionNotice | null {
	const current = versions.find((version) => version.current);
	if (!current || current.id === snapshot) return null;
	return versions.find((version) => version.id === snapshot)?.status === 'unreleased' ? 'unreleased' : 'outdated';
}

/** The Site Path of a URL pathname under `basePath`: `/docs/intro` for `/0.12/docs/intro` under `/0.12`. */
export function pagePathUnder(pathname: string, basePath: string): string {
	if (basePath === '' || (pathname !== basePath && !pathname.startsWith(`${basePath}/`))) return pathname;
	return pathname.slice(basePath.length) || '/';
}
