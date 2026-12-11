import { path } from '@ecopages/file-system/path';
import type { StandardSchema } from '@ecopages/core';
import type { ContentEntry } from '@ecopages/content-processor/types';
import type { JsxRenderable } from '@ecopages/jsx';
import type { ComponentRules } from '../extract/component-rules.ts';
import type { DocsSearchGroupBy } from '../search/palette-items.ts';
import type { DocsFrontmatter } from './frontmatter.ts';

/** A collection entry as the kit reads it. */
export type DocsEntry = {
	slug: string;
	segments: readonly string[];
	title: string;
	description?: string;
	/** `false` leaves the page out of `llms.txt` and gives it no Markdown twin. */
	llms?: boolean;
	/** `false` leaves the page out of the search index, whatever `llms` says. */
	search?: boolean;
	/** The key of the page's badge in `docs.badges`, from frontmatter `badge`. */
	badge?: string;
};

/**
 * Sidebar sections, keyed by the first segment of an entry's slug: key order is display order, and a section the
 * site does not declare comes after the declared ones, alphabetically, titled by its segment.
 */
export type DocsSections = Readonly<Record<string, DocsSection>>;

/** One sidebar section. */
export type DocsSection = {
	readonly title: string;
	/** Rendered before the title in the sidebar group header. */
	readonly icon?: JsxRenderable;
};

/** What a badge signals; the kit picks its colours from the theme's matching tokens. */
export type DocsBadgeTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

/**
 * A badge a page shows by setting frontmatter `badge: <key>`: beside its sidebar link and its breadcrumb, above its
 * article, in its search results and in its `llms.txt` link.
 *
 * @remarks
 * `label` is the badge's text, and its accessible name where the badge shows only its icon. A badge without `icon`
 * shows only its label. A site badge under a key of the kit's own, `experimental` or `deprecated`, replaces the kit's
 * whole, icon included.
 */
export type DocsBadge = {
	label: string;
	icon?: JsxRenderable;
	/** `neutral` unless set. */
	tone?: DocsBadgeTone;
};

/** The badges every site has unless it removes them: `experimental`, with a flask, and `deprecated`. */
export const DEFAULT_DOCS_BADGES: Readonly<Record<string, DocsBadge>> = {
	experimental: { label: 'Experimental', tone: 'warning' },
	deprecated: { label: 'Deprecated', tone: 'danger' },
};

export type LlmsTxtLink = { title: string; path: string };

export type LlmsTxtOptions = {
	/** The `# ` heading, usually the product name. Defaults to `site.title`. */
	title?: string;
	/** The `> ` line under the heading: what the product is, in one sentence. Defaults to `site.description`. */
	summary?: string;
	/**
	 * A Markdown file the site owns, relative to the app `srcDir` like `collection.contentDir`, whose text goes between
	 * the summary and the page list, such as how to read the docs.
	 *
	 * @remarks
	 * `llms.txt` reads it each time it is generated, so an edit shows on the next request in development.
	 */
	preambleFile?: string;
	/** Sections listed after the docs pages, such as an agent skill index; each path is site-relative. */
	extraSections?: readonly { title: string; links: readonly LlmsTxtLink[] }[];
};

/** The search palette's options. */
export type DocsSearchOptions = {
	/** Groups results under their page, the default, or under their sidebar section. */
	groupBy?: DocsSearchGroupBy;
	/** The localStorage key the palette keeps recent results under. Defaults to `docs-search`. */
	recentStorageKey?: string;
};

/** The search palette's options when the site gives none. */
export const DOCS_SEARCH_DEFAULTS: Readonly<Required<DocsSearchOptions>> = {
	groupBy: 'page',
	recentStorageKey: 'docs-search',
};

/**
 * The features of a docs site. Each is on unless set to `false`, except `mermaid`, which is off unless `true`.
 *
 * @remarks
 * `withDocs()` requires the route file of each feature that has one, and `llmsTxtFile()` and `searchIndexFile()` throw
 * when their feature is off, so the config and the route files cannot disagree; `markdownTwinFile()` lists no path
 * instead. The one interaction: with `markdownTwin` on, `llms.txt` links each page's twin instead of its HTML page.
 */
export type DocsFeatures = {
	/** Renders ```` ```mermaid ```` fences to SVG at build. Off unless `true`. */
	mermaid?: boolean;
	/**
	 * Serves each page as Markdown at `/docs/<section>/<slug>.md`, which the head advertises as the page's alternate and
	 * Copy for LLM fetches.
	 */
	markdownTwin?: boolean;
	/** Writes `/llms.txt`, listing the pages in sidebar order, and adds it to the sitemap. */
	llmsTxt?: boolean | LlmsTxtOptions;
	/** Writes the search index and renders the search palette in the header. */
	search?: boolean | DocsSearchOptions;
	/**
	 * Adds a link to itself to each section heading with an id, which `registerHeadingAnchors()` turns into a copy of
	 * the heading's URL.
	 */
	headingAnchors?: boolean;
};

/** The features with their defaults applied: an object for each that is on, `false` for each that is off. */
export type ResolvedDocsFeatures = {
	readonly mermaid: boolean;
	readonly markdownTwin: boolean;
	readonly llmsTxt: Readonly<LlmsTxtOptions & { title: string }> | false;
	readonly search: Readonly<Required<DocsSearchOptions>> | false;
	readonly headingAnchors: boolean;
};

export type DocsCollectionOptions<TExtra extends Record<string, unknown>> = {
	/** The content collection's name, `ecopages:content/<name>`. Defaults to `docs`. */
	name?: string;
	/** Directory relative to the app `srcDir`. Defaults to `content/docs`. */
	contentDir?: string;
	/**
	 * Frontmatter fields the site adds to the kit's, {@link DocsFrontmatter}. It validates the same frontmatter after the
	 * kit's schema, and its output is merged under the kit's, so it cannot redefine a base field.
	 *
	 * @remarks
	 * A schema that rejects unknown keys, such as a Zod `.strict()` object, rejects the base fields: leave it
	 * non-strict.
	 */
	schema?: StandardSchema<unknown, TExtra>;
	/** Defaults to section order, then `order`, then title. */
	orderBy?(a: ContentEntry<DocsFrontmatter & TExtra>, b: ContentEntry<DocsFrontmatter & TExtra>): number;
	/**
	 * Frontmatter type for the generated module, as `./path/to/file#TypeName` or a package specifier. Defaults to
	 * `@ecopages/docs-kit/config#DocsFrontmatter`; a site with a `schema` names a type that includes its fields.
	 */
	entryType?: string;
};

/**
 * The site's logo: one image, or a `light` and a `dark` variant the header swaps with the colour scheme.
 *
 * @remarks
 * Each path is a Site Path to a file in `public/`, which the header prefixes with the app's `basePath`, or an absolute
 * `http(s)` URL. With `replacesTitle`, the title stays in the header for screen readers only.
 */
export type DocsLogo = ({ src: string } | { light: string; dark: string }) & {
	/** The image's text alternative; empty when the title next to it already names the site. */
	alt?: string;
	replacesTitle?: boolean;
};

/**
 * The tab icon: one image, or one per `prefers-color-scheme`, each a Site Path or an absolute `http(s)` URL.
 *
 * @remarks
 * `light` is the icon a browser in light mode shows, `dark` the one in dark mode. A path ending in `.svg` is
 * declared `image/svg+xml`.
 */
export type DocsFavicon = string | { light: string; dark: string };

/** The icons a social link can show. */
export type DocsSocialIcon = 'github';

/** A link to the project elsewhere, shown as an icon in the header; `label` is its accessible name. */
export type DocsSocialLink = { label: string; href: string; icon: DocsSocialIcon };

/** The breakpoints a header link can hide below: 40rem, 48rem and 64rem. */
export type DocsBreakpoint = 'sm' | 'md' | 'lg';

/** The browsing contexts a header link can open in. */
export type DocsLinkTarget = '_self' | '_blank' | '_parent' | '_top';

/** A link in the header; `href` is a Site Path or an absolute `http(s)` URL. */
export type DocsHeaderLink = {
	/** The link's text, or its accessible name and tooltip when it shows an `icon`. */
	label: string;
	href: string;
	/** The link's `target`, such as `_blank`. */
	target?: DocsLinkTarget;
	/** The link's `rel`; `noopener noreferrer` by default when `target` is `_blank`. */
	rel?: string;
	/** Shows this icon instead of the label. */
	icon?: JsxRenderable;
	/** Hides the link on screens narrower than the breakpoint. */
	hideBelow?: DocsBreakpoint;
};

/**
 * How the visitor's colour scheme is saved and marked on `<html>`, which the boot script and the theme toggle share.
 *
 * @remarks
 * radiant-ui's defaults apply to what is left out: the `rui-color-scheme` storage key and the `.dark` and `.light`
 * classes. `color-scheme` is always set, which radiant-ui's colours read; a marker serves markup that selects on
 * something else, such as a Tailwind `@custom-variant` that reads `data-theme`.
 */
export type DocsColorSchemeOptions = {
	/** The `localStorage` key of the saved choice. */
	storageKey?: string;
	/** The classes set for the dark and the light scheme, `dark` and `light` by default; `false` sets none. */
	classes?: { dark: string; light: string } | false;
	/** An attribute set to `dark` or `light`, such as `data-theme`. */
	attribute?: string;
	/**
	 * A query parameter that picks the scheme for the page it loads with, such as `?theme=dark` on a shared link,
	 * without changing the saved choice.
	 */
	queryKey?: string;
};

/** The site's identity, which the kit's header and head render on every page. */
export type DocsSite = {
	title: string;
	/** What the site is, in one sentence: the default page description and the `llms.txt` summary. */
	description: string;
	logo?: DocsLogo;
	nav?: readonly DocsHeaderLink[];
	social?: readonly DocsSocialLink[];
	favicon?: DocsFavicon;
	/** A Site Path or an absolute `http(s)` URL. */
	appleTouchIcon?: string;
	/** The web app manifest: a Site Path or an absolute `http(s)` URL. */
	manifest?: string;
	/** The default `og:image`: a Site Path or an absolute `http(s)` URL. */
	image?: string;
};

export type DefineDocsOptions<TExtra extends Record<string, unknown> = Record<string, unknown>> = {
	site: DocsSite;
	collection?: DocsCollectionOptions<TExtra>;
	/**
	 * Sidebar sections, keyed by the first slug segment, in display order. A site that keeps more fields on a section
	 * defines the object in a typed variable of its own and passes it.
	 */
	sections: DocsSections;
	features?: DocsFeatures;
	extract?: {
		/** Rules for the site's own components, merged over the kit's. */
		components?: ComponentRules;
	};
	/**
	 * The badges pages can name in frontmatter `badge`, keyed by name, added to {@link DEFAULT_DOCS_BADGES}. A badge
	 * under a kit key replaces the kit's, and `false` removes it. A page naming a key no badge has fails the build.
	 */
	badges?: Readonly<Record<string, DocsBadge | false>>;
	/** How the colour scheme is saved and marked, for the boot script and the theme toggle alike. */
	colorScheme?: DocsColorSchemeOptions;
};

/** The option names of `T`, listed once and checked against its type, so a new option cannot be left out. */
function keysOf<T>(keys: Record<keyof T, true>): readonly string[] {
	return Object.keys(keys);
}

type Defined<T> = Exclude<T, undefined>;

const TOP_LEVEL_KEYS = keysOf<DefineDocsOptions>({
	site: true,
	collection: true,
	sections: true,
	features: true,
	extract: true,
	badges: true,
	colorScheme: true,
});
const COLLECTION_KEYS = keysOf<DocsCollectionOptions<Record<string, unknown>>>({
	name: true,
	contentDir: true,
	schema: true,
	orderBy: true,
	entryType: true,
});
const FEATURE_KEYS = keysOf<DocsFeatures>({
	mermaid: true,
	markdownTwin: true,
	llmsTxt: true,
	search: true,
	headingAnchors: true,
});
const SEARCH_KEYS = keysOf<DocsSearchOptions>({ groupBy: true, recentStorageKey: true });
const SEARCH_GROUP_BY: readonly DocsSearchGroupBy[] = ['page', 'section'];
const LLMS_TXT_KEYS = keysOf<LlmsTxtOptions>({ title: true, summary: true, preambleFile: true, extraSections: true });
const SITE_KEYS = keysOf<DocsSite>({
	title: true,
	description: true,
	logo: true,
	nav: true,
	social: true,
	favicon: true,
	appleTouchIcon: true,
	manifest: true,
	image: true,
});
const LOGO_KEYS = ['src', 'light', 'dark', 'alt', 'replacesTitle'] as const;
const HEADER_LINK_KEYS = keysOf<DocsHeaderLink>({
	label: true,
	href: true,
	target: true,
	rel: true,
	icon: true,
	hideBelow: true,
});
const LINK_TARGETS = keysOf<Record<DocsLinkTarget, true>>({ _self: true, _blank: true, _parent: true, _top: true });
const BREAKPOINTS = keysOf<Record<DocsBreakpoint, true>>({ sm: true, md: true, lg: true });
const SOCIAL_LINK_KEYS = keysOf<DocsSocialLink>({ label: true, href: true, icon: true });
const SOCIAL_ICONS = keysOf<Record<DocsSocialIcon, true>>({ github: true });
const BADGE_KEYS = keysOf<DocsBadge>({ label: true, icon: true, tone: true });
const BADGE_TONES = keysOf<Record<DocsBadgeTone, true>>({
	neutral: true,
	info: true,
	success: true,
	warning: true,
	danger: true,
});
const COLOR_SCHEME_KEYS = keysOf<DocsColorSchemeOptions>({
	storageKey: true,
	classes: true,
	attribute: true,
	queryKey: true,
});
const EXTRACT_KEYS = keysOf<Defined<DefineDocsOptions['extract']>>({ components: true });

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(key: string, problem: string): never {
	throw new TypeError(`[@ecopages/docs-kit] defineDocs(): ${key} ${problem}`);
}

function checkObject(value: unknown, key: string, allowed: readonly string[]): Record<string, unknown> {
	if (!isRecord(value)) fail(key, 'must be an object.');
	for (const name of Object.keys(value)) {
		if (!allowed.includes(name)) fail(`${key}.${name}`, `is not an option. Known options: ${allowed.join(', ')}.`);
	}
	return value;
}

function checkOptional(
	value: Record<string, unknown>,
	key: string,
	name: string,
	type: 'string' | 'boolean' | 'function',
) {
	if (value[name] !== undefined && typeof value[name] !== type) fail(`${key}.${name}`, `must be a ${type}.`);
}

function checkLlmsTxt(value: unknown) {
	if (typeof value === 'boolean') return;
	const llmsTxt = checkObject(value, 'features.llmsTxt', LLMS_TXT_KEYS);
	if (llmsTxt.title !== undefined) checkNonEmptyString(llmsTxt.title, 'features.llmsTxt.title');
	checkOptional(llmsTxt, 'features.llmsTxt', 'summary', 'string');
	const { preambleFile } = llmsTxt;
	if (
		preambleFile !== undefined &&
		(typeof preambleFile !== 'string' || preambleFile === '' || path.isAbsolute(preambleFile))
	)
		fail('features.llmsTxt.preambleFile', 'must be a path relative to the app srcDir.');
	const extraSections = llmsTxt.extraSections;
	if (extraSections === undefined) return;
	if (!Array.isArray(extraSections)) fail('features.llmsTxt.extraSections', 'must be an array.');
	extraSections.forEach((section: unknown, index) => {
		const key = `features.llmsTxt.extraSections[${index}]`;
		const checked = checkObject(section, key, ['title', 'links']);
		if (typeof checked.title !== 'string') fail(`${key}.title`, 'must be a string.');
		const links = checked.links;
		if (!Array.isArray(links)) fail(`${key}.links`, 'must be an array.');
		links.forEach((link: unknown, linkIndex) => {
			const linkKey = `${key}.links[${linkIndex}]`;
			const checkedLink = checkObject(link, linkKey, ['title', 'path']);
			if (typeof checkedLink.title !== 'string') fail(`${linkKey}.title`, 'must be a string.');
			if (typeof checkedLink.path !== 'string' || !checkedLink.path.startsWith('/')) {
				fail(`${linkKey}.path`, 'must be a site-relative path that starts with "/".');
			}
		});
	});
}

function isHttpUrl(value: string): boolean {
	return /^https?:\/\//u.test(value);
}

/** Whether `value` is a Site Path (`/x`, not `//host`) or an absolute `http(s)` URL. */
function isLinkTarget(value: unknown): value is string {
	return typeof value === 'string' && ((value.startsWith('/') && !value.startsWith('//')) || isHttpUrl(value));
}

function checkLinkTarget(value: unknown, key: string) {
	if (!isLinkTarget(value)) fail(key, 'must be a Site Path that starts with "/" or an absolute http(s) URL.');
}

function checkNonEmptyString(value: unknown, key: string) {
	if (typeof value !== 'string' || value === '') fail(key, 'must be a non-empty string.');
}

function checkLinks(
	value: unknown,
	key: string,
	allowed: readonly string[],
	check: (link: Record<string, unknown>, linkKey: string) => void,
) {
	if (!Array.isArray(value)) fail(key, 'must be an array.');
	value.forEach((link: unknown, index) => {
		const linkKey = `${key}[${index}]`;
		const checked = checkObject(link, linkKey, allowed);
		checkNonEmptyString(checked.label, `${linkKey}.label`);
		check(checked, linkKey);
	});
}

function checkSite(value: unknown) {
	const site = checkObject(value, 'site', SITE_KEYS);
	checkNonEmptyString(site.title, 'site.title');
	checkNonEmptyString(site.description, 'site.description');
	if (typeof site.favicon === 'string') {
		checkLinkTarget(site.favicon, 'site.favicon');
	} else if (site.favicon !== undefined) {
		const favicon = checkObject(site.favicon, 'site.favicon', ['light', 'dark']);
		checkLinkTarget(favicon.light, 'site.favicon.light');
		checkLinkTarget(favicon.dark, 'site.favicon.dark');
	}
	for (const name of ['appleTouchIcon', 'manifest', 'image'] as const) {
		if (site[name] !== undefined) checkLinkTarget(site[name], `site.${name}`);
	}
	if (site.logo !== undefined) {
		const logo = checkObject(site.logo, 'site.logo', LOGO_KEYS);
		const variants = logo.light !== undefined || logo.dark !== undefined;
		if (logo.src !== undefined && variants) fail('site.logo', 'takes either src or light and dark, not both.');
		if (variants) {
			checkLinkTarget(logo.light, 'site.logo.light');
			checkLinkTarget(logo.dark, 'site.logo.dark');
		} else {
			checkLinkTarget(logo.src, 'site.logo.src');
		}
		checkOptional(logo, 'site.logo', 'alt', 'string');
		checkOptional(logo, 'site.logo', 'replacesTitle', 'boolean');
	}
	if (site.nav !== undefined) {
		checkLinks(site.nav, 'site.nav', HEADER_LINK_KEYS, (link, key) => {
			checkLinkTarget(link.href, `${key}.href`);
			if (link.target !== undefined && !LINK_TARGETS.includes(link.target as string)) {
				fail(`${key}.target`, `must be one of: ${LINK_TARGETS.join(', ')}.`);
			}
			if (link.rel !== undefined) checkNonEmptyString(link.rel, `${key}.rel`);
			if (link.hideBelow !== undefined && !BREAKPOINTS.includes(link.hideBelow as string)) {
				fail(`${key}.hideBelow`, `must be one of: ${BREAKPOINTS.join(', ')}.`);
			}
		});
	}
	if (site.social !== undefined) {
		checkLinks(site.social, 'site.social', SOCIAL_LINK_KEYS, (link, key) => {
			if (typeof link.href !== 'string' || !isHttpUrl(link.href))
				fail(`${key}.href`, 'must be an absolute http(s) URL.');
			if (typeof link.icon !== 'string' || !SOCIAL_ICONS.includes(link.icon)) {
				fail(`${key}.icon`, `must be one of: ${SOCIAL_ICONS.join(', ')}.`);
			}
		});
	}
}

function checkCollection(value: unknown) {
	const collection = checkObject(value, 'collection', COLLECTION_KEYS);
	checkOptional(collection, 'collection', 'name', 'string');
	if (collection.contentDir !== undefined) checkNonEmptyString(collection.contentDir, 'collection.contentDir');
	if (collection.schema !== undefined && (!isRecord(collection.schema) || !('~standard' in collection.schema))) {
		fail('collection.schema', 'must be a Standard Schema, such as a Zod object.');
	}
	checkOptional(collection, 'collection', 'orderBy', 'function');
	checkOptional(collection, 'collection', 'entryType', 'string');
}

function checkSections(value: unknown) {
	if (!isRecord(value)) fail('sections', 'must be an object of { title, icon? } keyed by section.');
	for (const [section, config] of Object.entries(value)) {
		if (!isRecord(config) || typeof config.title !== 'string')
			fail(`sections.${section}.title`, 'must be a string.');
	}
}

function checkFeatures(value: unknown) {
	const features = checkObject(value, 'features', FEATURE_KEYS);
	checkOptional(features, 'features', 'mermaid', 'boolean');
	checkOptional(features, 'features', 'markdownTwin', 'boolean');
	checkOptional(features, 'features', 'headingAnchors', 'boolean');
	if (features.llmsTxt !== undefined) checkLlmsTxt(features.llmsTxt);
	if (features.search !== undefined && typeof features.search !== 'boolean') {
		const search = checkObject(features.search, 'features.search', SEARCH_KEYS);
		if (search.groupBy !== undefined && !SEARCH_GROUP_BY.includes(search.groupBy as DocsSearchGroupBy)) {
			fail('features.search.groupBy', `must be one of: ${SEARCH_GROUP_BY.join(', ')}.`);
		}
		if (search.recentStorageKey !== undefined) {
			checkNonEmptyString(search.recentStorageKey, 'features.search.recentStorageKey');
		}
	}
}

function checkExtract(value: unknown) {
	const components = checkObject(value, 'extract', EXTRACT_KEYS).components;
	if (components === undefined) return;
	if (!isRecord(components)) fail('extract.components', 'must be an object of rules keyed by module specifier.');
	for (const [source, rules] of Object.entries(components)) {
		const key = `extract.components[${JSON.stringify(source)}]`;
		if (!isRecord(rules)) fail(key, 'must be an object of rules keyed by export name.');
		for (const [name, rule] of Object.entries(rules)) {
			if (typeof rule !== 'function') fail(`${key}.${name}`, 'must be a rule function.');
		}
	}
}

function checkBadges(value: unknown) {
	if (!isRecord(value)) fail('badges', 'must be an object of { label, icon?, tone? } or false, keyed by name.');
	for (const [name, badge] of Object.entries(value)) {
		if (badge === false) continue;
		const key = `badges.${name}`;
		const checked = checkObject(badge, key, BADGE_KEYS);
		checkNonEmptyString(checked.label, `${key}.label`);
		if (checked.tone !== undefined && !BADGE_TONES.includes(checked.tone as string)) {
			fail(`${key}.tone`, `must be one of: ${BADGE_TONES.join(', ')}.`);
		}
	}
}

function checkColorScheme(value: unknown) {
	const colorScheme = checkObject(value, 'colorScheme', COLOR_SCHEME_KEYS);
	for (const name of ['storageKey', 'attribute', 'queryKey'] as const) {
		if (colorScheme[name] !== undefined) checkNonEmptyString(colorScheme[name], `colorScheme.${name}`);
	}
	if (colorScheme.classes !== undefined && colorScheme.classes !== false) {
		const classes = checkObject(colorScheme.classes, 'colorScheme.classes', ['dark', 'light']);
		checkNonEmptyString(classes.dark, 'colorScheme.classes.dark');
		checkNonEmptyString(classes.light, 'colorScheme.classes.light');
	}
}

/**
 * Checks `defineDocs()` options when the config loads, so a typo fails the build naming the key instead of turning
 * a feature off without a word.
 *
 * @throws A `TypeError` naming the first key that is unknown or has the wrong type.
 */
export function validateDocsOptions(options: unknown): void {
	const root = checkObject(options, 'options', TOP_LEVEL_KEYS);
	checkSite(root.site);
	if (root.collection !== undefined) checkCollection(root.collection);
	checkSections(root.sections);
	if (root.features !== undefined) checkFeatures(root.features);
	if (root.extract !== undefined) checkExtract(root.extract);
	if (root.badges !== undefined) checkBadges(root.badges);
	if (root.colorScheme !== undefined) checkColorScheme(root.colorScheme);
}
