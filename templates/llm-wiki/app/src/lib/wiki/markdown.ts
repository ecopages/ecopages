import { getWikiRawContent } from './collection';

/**
 * Returns the synced wiki markdown body for `slug`, or `null` when unknown.
 *
 * @remarks
 * Reads the mirrored collection under `src/content/wiki` (link-rewritten), not
 * the raw files in `wiki/`.
 */
export function getWikiMarkdown(slug: string, contentRoot?: string): Promise<string | null> {
	return getWikiRawContent(slug, contentRoot);
}
