import { colorSchemeBootScript } from '@ecopages/radiant-ui/helpers';
import type { Docs } from '@ecopages/docs-kit/config';

/**
 * The inline script that applies the visitor's colour scheme before first paint, for the site's Html:
 * `{ content: docsColorSchemeBootScript(docs) }`.
 *
 * @remarks
 * It reads and marks what `docs.colorScheme` names, as the theme toggle does, so the two agree: the saved choice, or
 * the `queryKey` parameter of the URL the page loads with.
 */
export function docsColorSchemeBootScript(docs: Pick<Docs, 'colorScheme'>): string {
	return colorSchemeBootScript(docs.colorScheme);
}
