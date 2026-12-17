import type { HtmlTemplateProps, PageMetadataProps } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { breadcrumbListJsonLd, type DocsCrumb } from '@ecopages/docs-kit/components';
import type { Docs } from '@ecopages/docs-kit/config';

/**
 * The metadata a docs site's Pages return, which `DocsSeo` renders.
 *
 * @remarks
 * `docsPage()` fills it for every docs page. A Page of the site's own, such as the homepage, returns it from its
 * `metadata` hook, with `jsonLd` for any structured data of its own.
 */
export type DocsPageMetadata = PageMetadataProps & {
	/** The Site Path of the page's Markdown twin, which the head advertises as its alternate. */
	markdownTwin?: string | null;
	/** The page's breadcrumb trail, which the head lists as a `BreadcrumbList`. */
	breadcrumbs?: readonly DocsCrumb[];
	/** `og:type`, `website` unless set. */
	ogType?: 'website' | 'article';
	/** Structured data blocks the head renders after the breadcrumb list, each as one JSON-LD script. */
	jsonLd?: readonly object[];
};

function JsonLd({ data }: { data: object }): JsxRenderable {
	return <script type="application/ld+json">{JSON.stringify(data)}</script>;
}

function iconType(href: string): string | undefined {
	return /\.svg(?:[?#]|$)/u.test(href) ? 'image/svg+xml' : undefined;
}

function Favicons({ docs }: { docs: Docs }): JsxRenderable {
	const { favicon } = docs.site;
	if (!favicon) return null;
	if (typeof favicon === 'string') {
		return <link rel="icon" type={iconType(favicon)} href={docs.urls.href(favicon)} />;
	}
	return (
		<>
			<link
				rel="icon"
				type={iconType(favicon.light)}
				href={docs.urls.href(favicon.light)}
				media="(prefers-color-scheme: light)"
			/>
			<link
				rel="icon"
				type={iconType(favicon.dark)}
				href={docs.urls.href(favicon.dark)}
				media="(prefers-color-scheme: dark)"
			/>
		</>
	);
}

/** The site's `Organization` JSON-LD, with its URLs absolute, or `null` when the site names no organization. */
function organizationJsonLd(docs: Docs): object | null {
	const { organization } = docs.site;
	if (!organization) return null;
	return {
		'@context': 'https://schema.org',
		'@type': 'Organization',
		name: organization.name,
		url: docs.urls.absolute(organization.url),
		...(organization.logo ? { logo: docs.urls.absolute(organization.logo) } : {}),
		...(organization.email ? { email: organization.email } : {}),
		...(organization.telephone ? { telephone: organization.telephone } : {}),
		...(organization.address ? { address: { '@type': 'PostalAddress', ...organization.address } } : {}),
		...(organization.contactPoint
			? { contactPoint: { '@type': 'ContactPoint', ...organization.contactPoint } }
			: {}),
		...(organization.sameAs?.length ? { sameAs: organization.sameAs } : {}),
	};
}

/** The site's agent and trust metadata: the site type, the trust links with a registered relation, and the organization. */
function AgentMetadata({ docs }: { docs: Docs }): JsxRenderable {
	const { agenticSiteType, trust } = docs.site;
	const organization = organizationJsonLd(docs);
	return (
		<>
			{agenticSiteType ? <meta name="is-agentic-site-type" content={agenticSiteType} /> : null}
			{trust?.privacy ? <link rel="privacy-policy" href={docs.urls.absolute(trust.privacy)} /> : null}
			{trust?.terms ? <link rel="terms-of-service" href={docs.urls.absolute(trust.terms)} /> : null}
			{organization ? <JsonLd data={organization} /> : null}
		</>
	);
}

/** The Open Graph and Twitter tags of a page. */
function SocialTags({
	title,
	description,
	ogType,
	ogImage,
}: {
	title: string;
	description: string;
	ogType: string;
	ogImage: string | null;
}): JsxRenderable {
	return (
		<>
			<meta property="og:title" content={title} />
			<meta property="og:description" content={description} />
			<meta property="og:type" content={ogType} />
			{ogImage ? <meta property="og:image" content={ogImage} /> : null}
			<meta name="twitter:card" content="summary_large_image" />
			<meta name="twitter:title" content={title} />
			<meta name="twitter:description" content={description} />
			{ogImage ? <meta name="twitter:image" content={ogImage} /> : null}
		</>
	);
}

/** The Site Path of the page's Markdown alternate: the one it names, or `/index.md` for the home page. */
function markdownTwinOf(docs: Docs, { markdownTwin, url }: DocsPageMetadata): string | null {
	if (markdownTwin !== undefined) return markdownTwin;
	return url === '/' && docs.features.homeTwin ? docs.urls.homeTwin() : null;
}

export type DocsSeoProps = {
	docs: Docs;
	metadata: DocsPageMetadata;
};

/**
 * The page's title, icons, description, canonical URL, Markdown alternate, Open Graph and Twitter tags, the site's
 * agent and trust metadata, and JSON-LD.
 *
 * @remarks
 * Absolute URLs are built with `docs.urls.absolute()`, on the app's `baseUrl`. The home page, whose `url` is `/`,
 * advertises its Markdown twin `/index.md` unless it names another or `features.homeTwin` is off. The canonical URL
 * needs the page's `url`, so a page without one, such as an error page, has none; on a snapshot of the `versions` feature it is the
 * same page on the current docs (`docs.urls.canonical()`). The image is `metadata.image`, or `site.image`.
 * Every page carries the `is-agentic-site-type` meta tag unless `site.agenticSiteType` is `false`, the trust links
 * that have a registered relation (`privacy-policy`, `terms-of-service`), and the site's `Organization` JSON-LD
 * before the breadcrumb list.
 */
export function DocsSeo({ docs, metadata }: DocsSeoProps): JsxRenderable {
	const { title, description, url, keywords, breadcrumbs, ogType = 'website', jsonLd } = metadata;
	const markdownTwin = markdownTwinOf(docs, metadata);
	const image = metadata.image ?? docs.site.image;
	const ogImage = image ? docs.urls.absolute(image) : null;
	const { appleTouchIcon, manifest } = docs.site;

	return (
		<>
			<title>{title}</title>
			<Favicons docs={docs} />
			{appleTouchIcon ? (
				<link rel="apple-touch-icon" sizes="180x180" href={docs.urls.href(appleTouchIcon)} />
			) : null}
			{manifest ? <link rel="manifest" href={docs.urls.href(manifest)} /> : null}
			<meta name="description" content={description} />
			{keywords?.length ? <meta name="keywords" content={keywords.join(',')} /> : null}
			{url ? <link rel="canonical" href={docs.urls.canonical(url)} /> : null}
			{markdownTwin ? (
				<link rel="alternate" type="text/markdown" href={docs.urls.absolute(markdownTwin)} />
			) : null}
			<SocialTags title={title} description={description} ogType={ogType} ogImage={ogImage} />
			<AgentMetadata docs={docs} />
			{breadcrumbs?.length ? <JsonLd data={breadcrumbListJsonLd(breadcrumbs)} /> : null}
			{(jsonLd ?? []).map((data) => (
				<JsonLd data={data} />
			))}
		</>
	);
}

export type DocsHeadProps = DocsSeoProps & { children?: JsxRenderable };

/** The `<head>` of a docs page: the charset, the viewport, {@link DocsSeo}, then what core injects. */
export function DocsHead({ docs, metadata, children }: DocsHeadProps): JsxRenderable {
	return (
		<head>
			<meta charset="UTF-8" />
			<meta name="viewport" content="width=device-width, initial-scale=1" />
			<DocsSeo docs={docs} metadata={metadata} />
			{children}
		</head>
	);
}

export type DocsHtmlProps = HtmlTemplateProps<JsxRenderable> & { docs: Docs };

/**
 * The document of a docs site, for the site's Html shell to render.
 *
 * @remarks
 * The Html file stays in the site, at `src/includes/html.tsx`, since core looks for it there. Its `eco.html()`
 * declares the colour-scheme boot script, the kit's elements and its Browser Script, and renders this:
 *
 * ```tsx
 * export default eco.html<JsxRenderable>({
 * 	dependencies: { scripts: [{ content: docsColorSchemeBootScript(docs) }, { src: '@ecopages/docs-kit/elements', ssr: true }, '@ecopages/docs-kit/client'] },
 * 	render: (props) => <DocsHtml docs={docs} {...props} />,
 * });
 * ```
 */
export function DocsHtml({ docs, metadata, headContent, language = 'en', children }: DocsHtmlProps): JsxRenderable {
	return (
		<html lang={language}>
			<DocsHead docs={docs} metadata={metadata}>
				{headContent}
			</DocsHead>
			{children}
		</html>
	);
}
