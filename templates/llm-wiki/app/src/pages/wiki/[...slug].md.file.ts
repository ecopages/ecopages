import { markdownTwinFile } from '@ecopages/docs-kit/files';
import { entries } from 'ecopages:content/wiki';
import { docs } from '@/docs.config';
import { remarkWikiLinks } from '@/lib/wiki/remark-links';

/**
 * The Markdown twin of every wiki page, `/wiki/<category>/<page>.md`, with wiki links rewritten as the page renders
 * them.
 */
export default markdownTwinFile(docs, entries, { remarkPlugins: [remarkWikiLinks] });
