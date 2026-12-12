import { mkdir, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { env } from '@/lib/env';
import { logger } from '@/lib/logger';
import { setWikiSortOrder } from '../../content/wiki';
import { assertDirectoryTarget } from '../safe-directory.ts';
import { renderCatalogMarkdown, writeCatalogIndex, writeFileIfChanged } from './catalog';
import { isEnoent } from './is-enoent';
import { rewriteWikiMarkdownLinks } from './links';
import { loadVaultPages, resolveVaultSortOrder, resolveWikiIndexPath, type VaultPage } from './vault';

export type IngestVaultOptions = {
	appRoot?: string;
	sourceDir?: string;
	outputDir?: string;
};

/** Resolves the wiki source directory from the `WIKI_DIR` environment variable. */
export function resolveVaultDir(_appRoot: string): string {
	return env.WIKI_DIR;
}

export function resolveContentOutputDir(appRoot: string): string {
	return join(appRoot, 'src/content/wiki');
}

/** Resolves the sources directory from the `SOURCES_DIR` environment variable. */
export function resolveSourcesDir(_appRoot: string): string {
	return env.SOURCES_DIR;
}

export function resolveSourcesOutputDir(appRoot: string): string {
	return join(appRoot, 'src/public/sources');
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

async function writeGeneratedPage(page: VaultPage, outputDir: string): Promise<void> {
	const slug = page.slug.slice(page.slug.indexOf('/') + 1);
	const outputCategoryDir = join(outputDir, page.category);
	await mkdir(outputCategoryDir, { recursive: true });
	await writeFileIfChanged(join(outputCategoryDir, `${slug}.mdx`), generatedPageMarkdown(page));
}

/**
 * Synchronizes one supported source layout into Ecopages' canonical wiki collection.
 *
 * @remarks
 * Layout detection is intentionally separate from page materialization: flat and
 * directory vaults differ only in where their category comes from. Ingest also
 * rewrites the vault-root `index.md` catalog from page `summary` fields; the
 * route `src/pages/wiki/[...slug].md.file.ts` serves each page's Markdown twin.
 * Generated pages, copied sources, `wiki-sort-order.json` and the catalog are written
 * only when their contents change, so an ingest that changes nothing raises no watch
 * event and `ecopages dev` does not run it again. The new sort order also goes to `compareWikiEntries` in this process
 * (`setWikiSortOrder()`), so the collection the content processor sorts next follows it. Directories are not deleted,
 * so a page removed from the vault stays on disk until that file is removed by hand.
 */
export async function ingestVault(options: IngestVaultOptions = {}): Promise<void> {
	const appRoot = options.appRoot ?? process.cwd();
	const sourceDir = options.sourceDir ?? resolveVaultDir(appRoot);
	const outputDir = assertDirectoryTarget(options.outputDir ?? resolveContentOutputDir(appRoot));
	const { layout, pages } = await loadVaultPages(sourceDir, env.WIKI_CATEGORY_MODE);

	await mkdir(outputDir, { recursive: true });

	await Promise.all(pages.map((page) => writeGeneratedPage(page, outputDir)));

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

	await copySources({ appRoot });
	logger.info(`${pages.length} page(s) (${layout}) from ${sourceDir} -> ${outputDir}`);
}

export type CopySourcesOptions = {
	appRoot?: string;
	sourcesDir?: string;
	outputDir?: string;
};

/**
 * Copies raw source markdown into public assets.
 *
 * @remarks
 * Replaces an output file whose source file still exists and differs. Does not delete
 * the output directory or files that are no longer in the source set.
 */
export async function copySources(options: CopySourcesOptions = {}): Promise<void> {
	const appRoot = options.appRoot ?? process.cwd();
	const sourcesDir = options.sourcesDir ?? resolveSourcesDir(appRoot);
	const outputDir = assertDirectoryTarget(options.outputDir ?? resolveSourcesOutputDir(appRoot));

	let entries;
	try {
		entries = await readdir(sourcesDir, { withFileTypes: true });
	} catch (error) {
		if (isEnoent(error)) {
			logger.warn(`Sources directory not found, skipping copy: ${sourcesDir}`);
			return;
		}
		throw error;
	}
	const sourceFiles = entries.filter((entry) => entry.isFile() && entry.name.endsWith('.md'));

	await mkdir(outputDir, { recursive: true });
	await Promise.all(
		sourceFiles.map(async (entry) => {
			const content = await readFile(join(sourcesDir, entry.name), 'utf8');
			await writeFileIfChanged(join(outputDir, entry.name), content);
		}),
	);
	logger.info(`${sourceFiles.length} source(s) from ${sourcesDir} -> ${outputDir}`);
}
