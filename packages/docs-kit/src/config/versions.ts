/**
 * The versions feature: how a build tells whether it is the current docs or a snapshot, and the manifest every build
 * reads in the browser.
 *
 * @remarks
 * No Node import, since the browser parses the manifest with {@link parseVersionsManifest}.
 */

/** The file name of the version manifest, at the site's root: `<basePath>/versions.json`. */
export const VERSIONS_MANIFEST_FILE = 'versions.json';

/**
 * The environment variable that makes a build a snapshot: a version id, such as `0.12` or `1`, or `package` for the
 * id of the site's `package.json` version, cut to its minor or its major by `per`.
 */
export const DOCS_VERSION_ENV = 'ECOPAGES_DOCS_VERSION';

/** How many releases share one snapshot: every patch of a minor, or every release of a major. */
export type DocsVersionsPer = 'minor' | 'major';

/** The `versions` feature's options, when it is on. */
export type DocsVersionsOptions = {
	/** Cuts the `package.json` version to `<major>.<minor>` (`minor`, the default) or `<major>` (`major`). */
	per?: DocsVersionsPer;
};

/** A snapshot's id and folder name: a minor, `<major>.<minor>`, or a major, `<major>`. */
const VERSION_ID = /^\d+(?:\.\d+)?$/u;

/** Whether `value` is a snapshot id, such as `0.12` or `1`. */
export function isDocsVersionId(value: unknown): value is string {
	return typeof value === 'string' && VERSION_ID.test(value);
}

/**
 * The snapshot id of a release version: `1.4` for `1.4.2` per minor, `1` per major. A leading `v` and a prerelease
 * or build suffix are ignored.
 *
 * @returns `undefined` when `version` does not start with `<major>.<minor>`.
 */
export function toDocsVersionId(version: string, per: DocsVersionsPer = 'minor'): string | undefined {
	const match = /^v?(\d+)\.(\d+)(?:\.\d+)?(?:[-+].*)?$/u.exec(version.trim());
	if (!match) return undefined;
	const major = Number(match[1]);
	return per === 'major' ? `${major}` : `${major}.${Number(match[2])}`;
}

/**
 * What the build running a render is, read from the app's `basePath`: the current docs, served at the site's own
 * `basePath`, or a snapshot, served under `<site basePath>/<id>`.
 *
 * @remarks
 * A snapshot's `basePath` is the site's with its id appended, which `withDocs()` sets from
 * {@link DOCS_VERSION_ENV}, so a last segment that is a version id marks a snapshot. Core records the `basePath`
 * for `ecopages start`, so a start reads the same. `withDocs()` refuses a site `basePath` that ends in one.
 */
export type DocsBuildVersion =
	| { readonly kind: 'current'; readonly siteBasePath: string }
	| { readonly kind: 'snapshot'; readonly id: string; readonly siteBasePath: string };

/** The build {@link DocsBuildVersion} describes, for an app served under `basePath`. */
export function docsBuildVersion(basePath: string): DocsBuildVersion {
	const index = basePath.lastIndexOf('/');
	const last = basePath.slice(index + 1);
	return isDocsVersionId(last)
		? { kind: 'snapshot', id: last, siteBasePath: basePath.slice(0, index) }
		: { kind: 'current', siteBasePath: basePath };
}

/**
 * What a version's entry says it is: `supported` unless set; `unmaintained` for a version that gets no more fixes, and
 * `unreleased` for docs ahead of a release.
 */
export type DocsVersionStatus = 'supported' | 'unmaintained' | 'unreleased';

/** One entry of `versions.json`, with its defaults applied. */
export type DocsVersion = {
	/** The minor or major, `0.12` or `1`: the snapshot's folder under the site's `basePath`. */
	readonly id: string;
	/** The name the version picker shows, the id unless set. */
	readonly label: string;
	/** Whether this is the version the site's own URLs serve; one entry at most. */
	readonly current: boolean;
	readonly status: DocsVersionStatus;
	/** Left out of the version picker, though its snapshot is still served. `false` unless set. */
	readonly hidden: boolean;
};

const VERSION_STATUSES: readonly DocsVersionStatus[] = ['supported', 'unmaintained', 'unreleased'];

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalid(key: string, problem: string): never {
	throw new TypeError(`[@ecopages/docs-kit] versions.json: ${key} ${problem}`);
}

function parseVersion(value: unknown, index: number): DocsVersion {
	const key = `[${index}]`;
	if (!isRecord(value)) invalid(key, 'must be an object.');
	const { id, label, current = false, status, hidden = false } = value;
	if (!isDocsVersionId(id)) invalid(`${key}.id`, 'must be a version id such as "0.12" or "1".');
	if (label !== undefined && (typeof label !== 'string' || label === '')) {
		invalid(`${key}.label`, 'must be a non-empty string.');
	}
	if (typeof current !== 'boolean') invalid(`${key}.current`, 'must be a boolean.');
	if (typeof hidden !== 'boolean') invalid(`${key}.hidden`, 'must be a boolean.');
	return {
		id,
		label: label ?? id,
		current,
		status: VERSION_STATUSES.find((known) => known === status) ?? 'supported',
		hidden,
	};
}

/**
 * Reads `versions.json`: an array of {@link DocsVersion} entries, newest first, the current version marked
 * `current: true`.
 *
 * @remarks
 * A snapshot reads the manifest of releases made after it, so it ignores keys it does not know and reads a `status`
 * it does not know as `supported`.
 *
 * @throws A `TypeError` naming the first entry that is not an object or whose `id` is not a version id, or one that
 * repeats an id, or when more than one entry is current.
 */
export function parseVersionsManifest(value: unknown): readonly DocsVersion[] {
	if (!Array.isArray(value)) invalid('the manifest', 'must be an array of versions, newest first.');
	const versions = value.map(parseVersion);
	const ids = new Set<string>();
	for (const [index, version] of versions.entries()) {
		if (ids.has(version.id)) invalid(`[${index}].id`, `repeats the version "${version.id}".`);
		ids.add(version.id);
	}
	if (versions.filter((version) => version.current).length > 1) {
		invalid('the manifest', 'marks more than one version current.');
	}
	return versions;
}
