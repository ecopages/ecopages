import { path } from '@ecopages/file-system/path';
import { validateStandardSchema, type StandardSchema } from '@ecopages/core';
import { parse as parseYaml } from 'yaml';
import { fileSystem } from '@ecopages/file-system';
import { compareEntriesBySlug, type EntryComparator } from './sort.ts';
import type { ContentEntry, ContentEntrySource } from './types.ts';

/** A YAML frontmatter block at the start of a file, between `---` lines. */
const FRONTMATTER_PATTERN = /^---(?:\r?\n|\r)(?:([\s\S]*?)(?:\r?\n|\r))?---(?:\r?\n|\r|$)/u;

export type ContentScannerConfig<T extends Record<string, unknown> = Record<string, unknown>> = {
	/** Absolute directory scanned for content files. */
	contentRoot: string;
	/**
	 * Extensions scanned for content entries, including multi-dot ones.
	 *
	 * @remarks
	 * Declaration order does not matter: extensions are matched longest-first so
	 * `.radiant.mdx` and `.react.mdx` strip cleanly even when a plain `.mdx`
	 * entry is also declared in the same collection.
	 */
	extensions?: string[];
	orderBy?: EntryComparator<T>;
	schema: StandardSchema<unknown, T>;
};

type ContentCache<T extends Record<string, unknown>> = {
	manifest: ContentEntry<T>[];
	filePathsBySlug: Map<string, string>;
};

export type ContentEntryPathUpdateResult = 'no-op' | 'manifest' | 'structure';

/**
 * Strips the longest matching declared extension from a relative path.
 *
 * @remarks
 * `extensions` must be longest-first. `ContentScanner` sorts its configured
 * extensions that way before calling this helper.
 */
function slugFromRelativePath(relativePath: string, extensions: string[]): string {
	for (const ext of extensions) {
		if (relativePath.endsWith(ext)) {
			return relativePath.slice(0, -ext.length);
		}
	}
	return relativePath;
}

/**
 * Scans a content directory and exposes manifest metadata plus source file paths.
 * Used by the content processor at build time; it does not belong in page bundles.
 */
export class ContentScanner<T extends Record<string, unknown> = Record<string, unknown>> {
	private readonly contentRoot: string;
	private readonly extensions: string[];
	private readonly orderBy: EntryComparator<T>;
	private readonly schema: StandardSchema<unknown, T>;
	private cachePromise?: Promise<ContentCache<T>>;

	constructor(config: ContentScannerConfig<T>) {
		this.contentRoot = config.contentRoot;
		this.extensions = [...(config.extensions ?? ['.mdx'])].sort((left, right) => right.length - left.length);
		this.orderBy = config.orderBy ?? compareEntriesBySlug;
		this.schema = config.schema;
	}

	clearCache(): void {
		this.cachePromise = undefined;
	}

	private async parseFrontmatter(raw: string): Promise<T> {
		const block = FRONTMATTER_PATTERN.exec(raw)?.[1];
		return validateStandardSchema(this.schema, (block && parseYaml(block)) || {});
	}

	/** @throws When two files have the same slug, since only their extensions differ and an entry is found by its slug. */
	private async loadCache(): Promise<ContentCache<T>> {
		const patterns = this.extensions.map((ext) => `**/*${ext}`);
		const relativePaths = await fileSystem.glob(patterns, { cwd: this.contentRoot });

		const files = await Promise.all(
			relativePaths.map(async (relativePath) => {
				const filePath = path.join(this.contentRoot, relativePath);
				const slug = slugFromRelativePath(relativePath, this.extensions);
				const raw = await fileSystem.readFile(filePath);
				const entry: ContentEntry<T> = {
					...(await this.parseFrontmatter(raw)),
					slug,
					segments: slug.split('/'),
				};
				return {
					filePath,
					entry,
				};
			}),
		);

		files.sort((a, b) => this.orderBy(a.entry, b.entry));

		const filePathsBySlug = new Map<string, string>();
		for (const { entry, filePath } of files) {
			const other = filePathsBySlug.get(entry.slug);
			if (other !== undefined) {
				throw new Error(
					`Two content files have the slug "${entry.slug}": ${[other, filePath].sort().join(' and ')}. Rename or remove one of them.`,
				);
			}
			filePathsBySlug.set(entry.slug, filePath);
		}

		return {
			manifest: files.map((file) => file.entry),
			filePathsBySlug,
		};
	}

	/**
	 * @remarks
	 * A rejected load is dropped so the next call re-reads the directory. Keeping it
	 * would replay the first schema error for every later edit, even after the
	 * offending file was fixed.
	 */
	private async getCache(): Promise<ContentCache<T>> {
		if (!this.cachePromise) {
			const pending = this.loadCache();
			this.cachePromise = pending;
			pending.catch(() => {
				if (this.cachePromise === pending) {
					this.cachePromise = undefined;
				}
			});
		}
		return this.cachePromise;
	}

	async getManifest(): Promise<ContentEntry<T>[]> {
		return (await this.getCache()).manifest;
	}

	async getRawContent(slug: string): Promise<string> {
		return (await this.getEntrySource(slug)).source;
	}

	/** One entry's file and its source as the file is now, frontmatter included. */
	async getEntrySource(slug: string): Promise<ContentEntrySource> {
		const cache = await this.getCache();
		const filePath = cache.filePathsBySlug.get(slug);
		if (!filePath) {
			throw new Error(`Unknown content entry: ${slug}`);
		}
		return { filePath, source: await fileSystem.readFile(filePath) };
	}

	async getEntrySources(): Promise<Array<{ entry: ContentEntry<T>; filePath: string }>> {
		const cache = await this.getCache();
		return cache.manifest.map((entry) => ({
			entry,
			filePath: cache.filePathsBySlug.get(entry.slug)!,
		}));
	}

	/**
	 * Re-parses one content file and updates the in-memory manifest.
	 *
	 * @remarks
	 * Returns `no-op` when only the MDX body changed so callers can skip
	 * rewriting generated collection modules during dev HMR.
	 */
	async updateEntryForPath(filePath: string, event: 'change' | 'delete'): Promise<ContentEntryPathUpdateResult> {
		const resolvedPath = path.resolve(filePath);
		const cache = await this.getCache();

		if (event === 'delete') {
			return this.removeEntryAtPath(cache, resolvedPath);
		}

		const relativePath = path.relative(this.contentRoot, resolvedPath);
		const nextSlug = slugFromRelativePath(relativePath, this.extensions);
		const previousSlug = this.findSlugForFilePath(cache, resolvedPath);

		return this.upsertEntryAtPath(cache, resolvedPath, nextSlug, previousSlug);
	}

	private findSlugForFilePath(cache: ContentCache<T>, filePath: string): string | undefined {
		for (const [slug, currentPath] of cache.filePathsBySlug) {
			if (path.resolve(currentPath) === filePath) {
				return slug;
			}
		}

		return undefined;
	}

	private removeEntryAtPath(cache: ContentCache<T>, filePath: string): ContentEntryPathUpdateResult {
		const slug = this.findSlugForFilePath(cache, filePath);
		if (!slug) {
			return 'no-op';
		}

		cache.filePathsBySlug.delete(slug);
		cache.manifest = cache.manifest.filter((entry) => entry.slug !== slug);
		return 'structure';
	}

	private async upsertEntryAtPath(
		cache: ContentCache<T>,
		filePath: string,
		nextSlug: string,
		previousSlug: string | undefined,
	): Promise<ContentEntryPathUpdateResult> {
		const raw = await fileSystem.readFile(filePath);
		const nextEntry: ContentEntry<T> = {
			...(await this.parseFrontmatter(raw)),
			slug: nextSlug,
			segments: nextSlug.split('/'),
		};

		if (!previousSlug) {
			cache.manifest.push(nextEntry);
			cache.filePathsBySlug.set(nextSlug, filePath);
			cache.manifest.sort((left, right) => this.orderBy(left, right));
			return 'structure';
		}

		const previousEntry = cache.manifest.find((entry) => entry.slug === previousSlug);
		if (!previousEntry) {
			cache.manifest.push(nextEntry);
			cache.filePathsBySlug.set(nextSlug, filePath);
			cache.manifest.sort((left, right) => this.orderBy(left, right));
			return 'structure';
		}

		const entryMatches = JSON.stringify(previousEntry) === JSON.stringify(nextEntry);
		if (entryMatches) {
			return 'no-op';
		}

		cache.manifest = cache.manifest.map((entry) => (entry.slug === previousSlug ? nextEntry : entry));
		cache.filePathsBySlug.set(nextSlug, filePath);
		cache.manifest.sort((left, right) => this.orderBy(left, right));

		return 'manifest';
	}
}
