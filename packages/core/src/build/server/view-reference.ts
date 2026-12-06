import { path } from '@ecopages/file-system/path';
import { findIntegrationForFile } from '../../plugins/find-integration-for-file.ts';
import { escapeRegExp } from '../../utils/regex-escaping.ts';
import { toSourceKey } from '../../utils/source-key.ts';
import { isViewReference, VIEW_REFERENCE, type ViewReference } from '../../types/view-reference.ts';

export { isViewReference, VIEW_REFERENCE, type ViewReference } from '../../types/view-reference.ts';
export { isViewModule } from './view-module.ts';

const HTML_VIEW_EXTENSION = '.html';
/** Same name as `HTML_PAGES_INTEGRATION_NAME`; this file cannot import the Rendering layer. */
const HTML_VIEW_INTEGRATION = 'html-pages';

export type ViewIntegrationMatch = {
	name: string;
	extensions: readonly string[];
};

const viewReferences = new Map<string, ViewReference>();

/**
 * Integrations whose files become view references when imported from the server entry.
 *
 * @remarks
 * Core owns `.html` unless an Integration already claims it, matching config finalization.
 */
export function collectViewIntegrations(
	integrations: readonly ViewIntegrationMatch[] | undefined,
): ViewIntegrationMatch[] {
	const listed = [...(integrations ?? [])];
	if (!listed.some((integration) => integration.extensions.includes(HTML_VIEW_EXTENSION))) {
		listed.push({ name: HTML_VIEW_INTEGRATION, extensions: [HTML_VIEW_EXTENSION] });
	}
	return listed;
}

const ECO_CONFIG_BASENAME = /^eco\.config(?:\.[cm]?[jt]sx?)?$/;

/**
 * True when rewriting this file into a view reference would replace the server entry or the app config.
 *
 * @remarks
 * Where the view lives does not matter: a view of a linked workspace package or of a package installed in
 * `node_modules` is a View Reference named by its package key, as a view under the app root is named by its path
 * there, so a package view renders the same way in development and from a build. A package the server graph keeps
 * external is never compiled, so its files never reach this check.
 */
export function isExemptFromViewReference(filePath: string, options: { entryPath?: string } = {}): boolean {
	const resolvedPath = path.resolve(filePath);
	if (options.entryPath && resolvedPath === path.resolve(options.entryPath)) {
		return true;
	}

	return ECO_CONFIG_BASENAME.test(path.basename(resolvedPath));
}

export function findViewOwner(
	integrations: readonly ViewIntegrationMatch[],
	filePath: string,
): ViewIntegrationMatch | undefined {
	return findIntegrationForFile(integrations, filePath);
}

export function viewExtensionFilter(extensions: readonly string[]): RegExp {
	return new RegExp(`(${extensions.map(escapeRegExp).join('|')})$`);
}

/** A filter that matches exactly the given paths, for a loader that intercepts only those files. */
export function exactPathFilter(paths: Iterable<string>): RegExp {
	return new RegExp(`^(?:${[...paths].map(escapeRegExp).join('|')})$`);
}

/**
 * How a loader spells the paths it receives, learned from one file: `seen`, the path it received for the file whose
 * forward-slash path is `file`. Returns the function that spells any forward-slash path that way, or `undefined` when
 * `seen` is neither spelling, so an exact-path filter is built only from a spelling the loader was seen to use.
 */
export function loaderPathSpelling(seen: string, file: string): ((file: string) => string) | undefined {
	if (seen === file) return (other) => other;
	const backslashed = (other: string) => other.replaceAll('/', '\\');
	return seen === backslashed(file) ? backslashed : undefined;
}

/**
 * Returns the one view reference for `filePath`, the view's source key or, in development, its absolute path.
 *
 * @remarks
 * Two imports that name the file with the same string share this object. The
 * server-entry bundle names it by source key, so the bundle holds no path
 * of the machine that built it; the development preload names it by absolute path.
 * One process loads only one of them. Core imports the view by its source key (`SourceKeys.toKey`) when it
 * renders it.
 */
export function createViewReference<P = Record<string, unknown>>(
	filePath: string,
	integration?: string | null,
): ViewReference<P> {
	const existing = viewReferences.get(filePath);
	if (existing) {
		return existing as ViewReference<P>;
	}

	const integrationName = integration ?? undefined;
	const reference: ViewReference<P> = {
		[VIEW_REFERENCE]: true,
		filePath,
		config: {
			identity: {
				id: filePath,
				file: filePath,
				integration: integrationName,
			},
		},
	};
	viewReferences.set(filePath, reference as ViewReference);
	return reference;
}

/**
 * True when `filePath` is a view the server entry imported, so a View Reference exists for it.
 *
 * @remarks
 * The registry is the module-level set `createViewReference` fills, in development by the preload and in
 * production by the imported-view plugin. The preload names a view by its absolute path, which is what this
 * checks, so it answers for the development server; a production bundle names views relative to the app root.
 */
export function isViewReferencePath(filePath: string): boolean {
	return viewReferences.has(path.resolve(filePath));
}

/**
 * Synthetic ESM source the CLI hook and server-entry plugin evaluate instead of the view.
 *
 * @remarks
 * The server-entry plugin passes `appRoot`, so the bundle names the view by its source key (see
 * {@link createViewReference}). The development preload passes none and keeps the absolute path, which
 * only lives in that process.
 */
export function viewReferenceModuleSource(filePath: string, integrationName?: string, appRoot?: string): string {
	const pathLiteral = JSON.stringify(appRoot ? toSourceKey(appRoot, filePath) : path.resolve(filePath));
	const integrationLiteral = JSON.stringify(integrationName);
	return `import { createViewReference } from '@ecopages/core/view-reference';
export default createViewReference(${pathLiteral}, ${integrationLiteral});
`;
}

export function assertIsViewReference(value: unknown): asserts value is ViewReference {
	if (!isViewReference(value)) {
		throw new Error('Expected an imported view reference.');
	}
}
