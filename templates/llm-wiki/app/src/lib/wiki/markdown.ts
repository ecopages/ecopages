import { WIKI_ROOT } from '@/content/wiki';
import { getWikiRawContent } from './collection';

/** The Site Path of a wiki page's Markdown twin, which the head advertises and Copy for LLM fetches. */
export function wikiMarkdownAlternatePath(slug: string): string {
	return `${WIKI_ROOT}/${slug}.md`;
}

/**
 * Returns the synced wiki markdown body for `slug`, or `null` when unknown.
 *
 * @remarks
 * Reads the mirrored collection under `src/content/wiki` (link-rewritten), not
 * the raw files in `wiki/`.
 */
export function getWikiMarkdown(slug: string): Promise<string | null> {
	return getWikiRawContent(slug);
}
