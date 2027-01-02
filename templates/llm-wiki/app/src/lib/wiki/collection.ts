import path from 'node:path';
import { ContentScanner } from '@ecopages/content-processor';
import { compareWikiEntries, wikiFrontmatterSchema } from '@/content/wiki';
import { docs } from '@/docs.config';
import { env } from '@/lib/env';

/**
 * @remarks
 * The default is for a build, `dev` and the vault scripts, which run in the app folder. `app.ts` passes the folder,
 * since a server may start from another one. Do not resolve from `import.meta.dirname`: in production this module
 * runs from `dist/server/`, where dirname no longer points at `src/lib`.
 */
export function resolveWikiContentRoot(contentRoot?: string): string {
	return contentRoot ?? path.join(process.cwd(), 'src/content/wiki');
}

export function createWikiScanner(contentRoot: string) {
	return new ContentScanner({
		contentRoot,
		extensions: ['.mdx'],
		schema: wikiFrontmatterSchema,
		orderBy: compareWikiEntries,
	});
}

let activeContentRoot: string | undefined;
let scanner: ReturnType<typeof createWikiScanner> | undefined;

export function getWikiScanner(contentRoot?: string): ReturnType<typeof createWikiScanner> {
	const root = resolveWikiContentRoot(contentRoot);
	if (scanner && activeContentRoot === root) {
		return scanner;
	}
	activeContentRoot = root;
	scanner = createWikiScanner(root);
	return scanner;
}

/** Clears the cached content scanner so the next read picks up wiki changes. */
export function invalidateWikiCollectionCache(): void {
	scanner = undefined;
	activeContentRoot = undefined;
}

/** Synced markdown body for `slug`, or `null` when the entry does not exist. */
export async function getWikiRawContent(slug: string, contentRoot?: string): Promise<string | null> {
	try {
		return await getWikiScanner(contentRoot).getRawContent(slug);
	} catch {
		return null;
	}
}

/**
 * Resolves the site home path.
 *
 * @remarks
 * Default is the catalog at `/`. `WIKI_HOME_SLUG` opts back into a wiki page, at its kit URL: a category's `index`
 * page is its section landing page, `/wiki/<category>`.
 */
export async function getWikiHomePath(contentRoot?: string): Promise<string> {
	const configuredSlug = env.WIKI_HOME_SLUG;
	if (!configuredSlug) {
		return '/';
	}

	const entries = await getWikiScanner(contentRoot).getManifest();
	const entry = entries.find((candidate) => candidate.slug === configuredSlug);

	if (!entry) {
		throw new Error(`WIKI_HOME_SLUG does not match an ingested wiki page: ${configuredSlug}`);
	}

	return docs.urls.page(entry);
}
