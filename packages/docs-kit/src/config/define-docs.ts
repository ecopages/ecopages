import type { ContentCollectionDefinition } from '@ecopages/content-processor';
import type { ContentEntry } from '@ecopages/content-processor/types';
import { contentLinkUrl } from '@ecopages/mdx/core/base-path-links';
import { buildDocsNav, type DocsNav } from '../components/docs-nav.ts';
import type { ComponentRules } from '../extract/component-rules.ts';
import { createDocsFrontmatterSchema, withDocsFrontmatter, type DocsFrontmatter } from './frontmatter.ts';
import {
	DEFAULT_DOCS_BADGES,
	DOCS_SEARCH_DEFAULTS,
	normalizeDocsRoot,
	validateDocsOptions,
	type DefineDocsOptions,
	type DocsAgenticSiteType,
	type DocsBadge,
	type DocsColorSchemeOptions,
	type DocsEntry,
	type DocsHeaderLink,
	type DocsSections,
	type DocsSite,
	type DocsSocialLink,
	type DocsTrustLinks,
	type ResolvedDocsFeatures,
} from './options.ts';
import { DEFAULT_DOCS_LABELS, type DocsLabels } from './labels.ts';
import { createDocsUrls, DEFAULT_DOCS_ROOT, isDocsLanding, type DocsUrls } from './urls.ts';

/**
 * A docs site: the options it was defined with, with their defaults, and the values the app config, the route files
 * and the Pages read.
 *
 * @remarks
 * Loading it loads no build tooling, so Pages import the site's one docs config, and a production start stays free of
 * the MDX parser. The build-only parts take it as an argument: `withDocs(docs)` from `@ecopages/docs-kit/app` for the
 * app config, and `llmsTxtFile(docs, entries)`, `markdownTwinFile(docs, entries)` and `searchIndexFile(docs, entries)`
 * from `@ecopages/docs-kit/files` for the route files.
 */
export type Docs = {
	/**
	 * The site's identity, with `nav` and `social` empty when the options leave them out, and `agenticSiteType`
	 * `content` unless set.
	 */
	readonly site: DocsSite & {
		readonly nav: readonly DocsHeaderLink[];
		readonly social: readonly DocsSocialLink[];
		readonly agenticSiteType: DocsAgenticSiteType | false;
	};
	/**
	 * The Site Path the docs pages and their Markdown twins are served under: `root` normalized, such as `/wiki` for
	 * `'wiki/'`, or `/docs` when unset.
	 */
	readonly root: string;
	readonly features: ResolvedDocsFeatures;
	readonly sections: DocsSections;
	/** The badges a page can name in frontmatter `badge`: the kit's, with the site's `badges` applied. */
	readonly badges: Readonly<Record<string, ResolvedDocsBadge>>;
	/** The badge `key` names in `badges`, or `undefined` when it is unset or names none: the one lookup of a page's badge. */
	badge(key: string | undefined): ResolvedDocsBadge | undefined;
	/** The kit's wording: `labels` over {@link DEFAULT_DOCS_LABELS}. */
	readonly labels: Readonly<Required<DocsLabels>>;
	/** The colour-scheme options, `{}` when the site gives none; see `docsColorSchemeBootScript()`. */
	readonly colorScheme: Readonly<DocsColorSchemeOptions>;
	/** The site's component rules for Extraction, merged over the kit's when a page is extracted. */
	readonly components: ComponentRules;
	/** The content collection's name, `ecopages:content/<name>`. */
	readonly collectionName: string;
	/** The content collection, which `withDocs()` registers with the content processor. */
	readonly collections: Record<string, ContentCollectionDefinition>;
	/** Sitemap URLs the features add, which `withDocs()` adds to `sitemap.extraUrls`. */
	readonly sitemap: { extraUrls: string[] };
	/** The one source of every docs URL, and of whether a page has a Markdown twin. */
	readonly urls: DocsUrls;
	/**
	 * The docs sidebar of the collection's `entries`: the sections in order, each with its landing page
	 * (`content/docs/<section>/index.mdx`), its top-level pages, and up to one sub-level of nested child pages
	 * (`content/docs/<section>/<group>/index.mdx` with sibling `<page>.mdx` files) in entry order.
	 *
	 * @remarks
	 * Built once per `entries` array, so the Pages and the layout of every render share it.
	 */
	nav(entries: readonly DocsEntry[]): DocsNav;
};

/** The default order of the docs collection: section order, then `order`, then title. */
function compareBySection(sections: DocsSections) {
	const declared = Object.keys(sections);
	const rank = (entry: ContentEntry<DocsFrontmatter>) => {
		const index = declared.indexOf(entry.segments[0] ?? '');
		return index === -1 ? declared.length : index;
	};
	return (a: ContentEntry<DocsFrontmatter>, b: ContentEntry<DocsFrontmatter>): number =>
		rank(a) - rank(b) ||
		(rank(a) === declared.length ? (a.segments[0] ?? '').localeCompare(b.segments[0] ?? '') : 0) ||
		(a.order ?? 0) - (b.order ?? 0) ||
		a.title.localeCompare(b.title);
}

function resolveFeatures(options: DefineDocsOptions<Record<string, unknown>>): ResolvedDocsFeatures {
	const { site, features = {} } = options;
	const llmsTxt = features.llmsTxt ?? true;
	const search = features.search ?? true;
	return {
		mermaid: features.mermaid === true,
		markdownTwin: features.markdownTwin !== false,
		llmsTxt:
			llmsTxt === false
				? false
				: { title: site.title, summary: site.description, ...(llmsTxt === true ? {} : llmsTxt) },
		search: search === false ? false : { ...DOCS_SEARCH_DEFAULTS, ...(search === true ? {} : search) },
		headingAnchors: features.headingAnchors !== false,
		notFoundTwin: features.notFoundTwin !== false,
		homeTwin: features.homeTwin === true,
		agentSkills: features.agentSkills ?? false,
		versions: !features.versions
			? false
			: { per: 'minor', ...(features.versions === true ? {} : features.versions) },
	};
}

/**
 * A badge of `docs.badges`.
 *
 * @remarks
 * `kit` is true on an entry of `DEFAULT_DOCS_BADGES` the site left in place, the only entries `DocsBadge` shows with
 * the kit's icon: config modules hold no JSX, so the icon is attached when the layout renders. A site badge under a
 * kit key replaces the kit's whole, icon included.
 */
export type ResolvedDocsBadge = DocsBadge & { readonly kit: boolean };

function resolveBadges(badges: DefineDocsOptions['badges'] = {}): Record<string, ResolvedDocsBadge> {
	const resolved: Record<string, ResolvedDocsBadge> = {};
	for (const [key, badge] of Object.entries(DEFAULT_DOCS_BADGES)) resolved[key] = { ...badge, kit: true };
	for (const [key, badge] of Object.entries(badges)) {
		if (badge === false) delete resolved[key];
		else resolved[key] = { ...badge, kit: false };
	}
	return resolved;
}

/**
 * A link of the site config, spelled as the Page it addresses is, as an MDX link is: `/docs/intro` becomes
 * `/docs/intro/`, and a file such as `/llms.txt` or an absolute URL is kept.
 *
 * @remarks
 * Config links are Site Paths: `docs.urls.href()` and `docs.urls.absolute()` add the app's `basePath` when a Page
 * renders them, so the spelling here uses no Base Path.
 */
function pageLink(href: string): string {
	return contentLinkUrl({ basePath: '' }, href);
}

function spellTrustLinks(trust: DocsTrustLinks): DocsTrustLinks {
	return Object.fromEntries(
		Object.entries(trust).map(([name, href]) => [name, typeof href === 'string' ? pageLink(href) : href]),
	);
}

/** The site options with their defaults, and each config link to a Page spelled by {@link pageLink}. */
function resolveSite(site: DocsSite): Docs['site'] {
	return {
		...site,
		nav: (site.nav ?? []).map((link) => ({ ...link, href: pageLink(link.href) })),
		...(site.trust && { trust: spellTrustLinks(site.trust) }),
		...(site.organization && { organization: { ...site.organization, url: pageLink(site.organization.url) } }),
		social: site.social ?? [],
		agenticSiteType: site.agenticSiteType ?? 'content',
	};
}

/**
 * Describes a docs site once, for the app config, the route files and the Pages.
 *
 * Options are checked when the config loads; see {@link validateDocsOptions}.
 */
export function defineDocs<TExtra extends Record<string, unknown> = Record<string, unknown>>(
	options: DefineDocsOptions<TExtra>,
): Docs {
	validateDocsOptions(options);
	const { collection = {} } = options;
	const collectionName = collection.name ?? 'docs';
	const features = resolveFeatures(options as DefineDocsOptions<Record<string, unknown>>);
	const root = normalizeDocsRoot(options.root ?? DEFAULT_DOCS_ROOT);
	const urls = createDocsUrls(root, features.markdownTwin, features.versions !== false);
	const navs = new WeakMap<readonly DocsEntry[], DocsNav>();
	const badges = resolveBadges(options.badges);
	const badgeKeys = Object.keys(badges);
	const definition: ContentCollectionDefinition = {
		contentDir: collection.contentDir ?? 'content/docs',
		schema: collection.schema
			? withDocsFrontmatter(collection.schema, badgeKeys)
			: createDocsFrontmatterSchema(badgeKeys),
		orderBy: collection.orderBy ?? compareBySection(options.sections),
		entryType: collection.entryType ?? '@ecopages/docs-kit/config#DocsFrontmatter',
	};
	return {
		site: resolveSite(options.site),
		root,
		features,
		sections: options.sections,
		badges,
		badge: (key) => (key !== undefined && Object.hasOwn(badges, key) ? badges[key] : undefined),
		labels: { ...DEFAULT_DOCS_LABELS, ...options.labels },
		colorScheme: options.colorScheme ?? {},
		components: options.extract?.components ?? {},
		collectionName,
		collections: { [collectionName]: definition },
		sitemap: { extraUrls: features.llmsTxt ? [urls.llmsTxt()] : [] },
		urls,
		nav(entries) {
			let nav = navs.get(entries);
			if (!nav) {
				nav = buildDocsNav(entries, {
					sections: options.sections,
					href: (entry) => urls.page(entry),
					isLanding: isDocsLanding,
				});
				navs.set(entries, nav);
			}
			return nav;
		},
	};
}
