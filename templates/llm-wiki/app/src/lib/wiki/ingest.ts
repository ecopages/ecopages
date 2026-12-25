import { mkdir, readdir, rm } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { env } from '@/lib/env';
import { logger } from '@/lib/logger';
import { setWikiSortOrder } from '../../content/wiki';
import { assertDirectoryTarget } from '../safe-directory.ts';
import { renderCatalogMarkdown, writeCatalogIndex, writeFileIfChanged } from './catalog';
import { rewriteWikiMarkdownLinks } from './links';
import { loadVaultPages, resolveVaultSortOrder, resolveWikiIndexPath, type VaultPage } from './vault';

export type IngestVaultOptions = {
	appRoot?: string;
	sourceDir?: string;
	outputDir?: string;
};

/** The wiki source directory: the `WIKI_DIR` environment variable, or `wiki/` next to the app folder. */
export function resolveVaultDir(appRoot: string): string {
	return env.WIKI_DIR ?? join(appRoot, '../wiki');
}

export function resolveContentOutputDir(appRoot: string): string {
	return join(appRoot, 'src/content/wiki');
}

/** The raw sources directory: the `SOURCES_DIR` environment variable, or `sources/` next to the app folder. */
export function resolveSourcesDir(appRoot: string): string {
	return env.SOURCES_DIR ?? join(appRoot, '../sources');
}

function generatedPageMarkdown(page: VaultPage): string {
	const frontmatter = [
		'---',
		`title: ${JSON.stringify(page.title)}`,
		`category: ${JSON.stringify(page.category)}`,
		`summary: ${JSON.stringify(page.summary)}`,
		`sources: ${JSON.stringify(page.sources)}`,
		`paths: ${JSON.stringify(page.paths)}`,
		`updated: ${JSON.stringify(page.updated)}`,
	];
	if (page.order !== undefined) {
		frontmatter.push(`order: ${JSON.stringify(page.order)}`);
	}
	return [...frontmatter, '---', '', rewriteWikiMarkdownLinks(page.body, page.category)].join('\n');
}

/** Writes the page and returns its path inside `outputDir`. */
async function writeGeneratedPage(page: VaultPage, outputDir: string): Promise<string> {
	const slug = page.slug.slice(page.slug.indexOf('/') + 1);
	const outputCategoryDir = join(outputDir, page.category);
	const outputPath = join(outputCategoryDir, `${slug}.mdx`);
	await mkdir(outputCategoryDir, { recursive: true });
	await writeFileIfChanged(outputPath, generatedPageMarkdown(page));
	return relative(outputDir, outputPath);
}

/**
 * Deletes the pages an earlier ingest left in `outputDir` and this one did not write.
 *
 * @remarks
 * Only files an ingest could have written are candidates: `<category>/<page>.mdx`. Directories and every other file
 * stay.
 */
async function removeStalePages(outputDir: string, written: string[]): Promise<void> {
	const current = new Set(written);
	const entries = await readdir(outputDir, { recursive: true });
	const stale = entries.filter(
		(entry) => entry.endsWith('.mdx') && entry.split(sep).length === 2 && !current.has(entry),
	);
	await Promise.all(stale.map((entry) => rm(join(outputDir, entry))));
	if (stale.length > 0) logger.info(`Removed ${stale.length} page(s) with no source from ${outputDir}`);
}

/**
 * Synchronizes one supported source layout into Ecopages' canonical wiki collection.
 *
 * @remarks
 * Layout detection is intentionally separate from page materialization: flat and
 * directory vaults differ only in where their category comes from. Ingest also
 * rewrites the vault-root `index.md` catalog from page `summary` fields; the
 * route `src/pages/wiki/[...slug].md.file.ts` serves each page's Markdown twin.
 * Generated pages, `wiki-sort-order.json` and the catalog are written
 * only when their contents change, so an ingest that changes nothing raises no watch
 * event and `ecopages dev` does not run it again. The new sort order also goes to `compareWikiEntries` in this process
 * (`setWikiSortOrder()`), so the collection the content processor sorts next follows it. A generated page whose vault
 * page is gone is deleted, so it is no longer published.
 */
export async function ingestVault(options: IngestVaultOptions = {}): Promise<void> {
	const appRoot = options.appRoot ?? process.cwd();
	const sourceDir = options.sourceDir ?? resolveVaultDir(appRoot);
	const outputDir = assertDirectoryTarget(options.outputDir ?? resolveContentOutputDir(appRoot));
	const { layout, pages } = await loadVaultPages(sourceDir, env.WIKI_CATEGORY_MODE);

	await mkdir(outputDir, { recursive: true });

	const written = await Promise.all(pages.map((page) => writeGeneratedPage(page, outputDir)));
	await removeStalePages(outputDir, written);

	const sortOrder = await resolveVaultSortOrder({ layout, sourceDir, pages });
	await writeFileIfChanged(
		join(outputDir, '..', 'wiki-sort-order.json'),
		`${JSON.stringify(sortOrder, null, '\t')}\n`,
	);
	setWikiSortOrder(sortOrder);

	const catalogMarkdown = renderCatalogMarkdown({
		categories: sortOrder.categories,
		pagesByTitle: sortOrder.pages,
		entries: pages,
	});
	const wroteCatalog = await writeCatalogIndex(resolveWikiIndexPath(sourceDir), catalogMarkdown);
	if (wroteCatalog) {
		logger.info(`Updated catalog ${resolveWikiIndexPath(sourceDir)}`);
	}

	logger.info(`${pages.length} page(s) (${layout}) from ${sourceDir} -> ${outputDir}`);
}
