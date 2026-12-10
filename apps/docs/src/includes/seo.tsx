import { breadcrumbListJsonLd } from '@ecopages/docs-kit/components';
import { docs } from '@/docs.config';
import {
	absoluteImageUrl,
	docsPageHeadLinks,
	homepageSoftwareApplicationJsonLd,
	ogTypeForPathname,
	type DocsPageMetadata,
} from '@/lib/docs/site-meta';

/** A JSON-LD block, or nothing when there is no data. */
function JsonLd({ data }: { data: object | null }) {
	return data ? <script type="application/ld+json">{JSON.stringify(data)}</script> : null;
}

export function Seo({ title, description, url, keywords, image, markdownTwin, breadcrumbs, origin }: DocsPageMetadata) {
	const { canonical, markdownAlternate } = origin
		? docsPageHeadLinks(url, markdownTwin, origin)
		: { canonical: null, markdownAlternate: null };
	const ogImage = origin ? absoluteImageUrl(image, origin) : null;
	const ogType = ogTypeForPathname(url);
	const jsonLd = origin && url === '/' ? homepageSoftwareApplicationJsonLd(description, origin) : null;
	const breadcrumbJsonLd =
		origin && breadcrumbs?.length
			? breadcrumbListJsonLd(breadcrumbs, (path) => docs.urls.absolute(path, origin))
			: null;

	return (
		<>
			<title>{title}</title>
			<link
				rel="icon"
				type="image/svg+xml"
				href={docs.urls.href('/favicon/favicon-dark.svg')}
				media="(prefers-color-scheme: light)"
			/>
			<link
				rel="icon"
				type="image/svg+xml"
				href={docs.urls.href('/favicon/favicon-light.svg')}
				media="(prefers-color-scheme: dark)"
			/>
			<link rel="apple-touch-icon" sizes="180x180" href={docs.urls.href('/favicon/apple-touch-icon.png')} />
			<link rel="manifest" href={docs.urls.href('/favicon/site.webmanifest')} />
			<link rel="robots" href={docs.urls.href('/robots.txt')} />
			<meta name="description" content={description} />
			{keywords?.length ? <meta name="keywords" content={keywords.join(',')} /> : null}
			{canonical ? <link rel="canonical" href={canonical} /> : null}
			{markdownAlternate ? <link rel="alternate" type="text/markdown" href={markdownAlternate} /> : null}
			<meta property="og:title" content={title} />
			<meta property="og:description" content={description} />
			<meta property="og:type" content={ogType} />
			{ogImage ? <meta property="og:image" content={ogImage} /> : null}
			<meta name="twitter:card" content="summary_large_image" />
			<meta name="twitter:title" content={title} />
			<meta name="twitter:description" content={description} />
			{ogImage ? <meta name="twitter:image" content={ogImage} /> : null}
			<JsonLd data={jsonLd} />
			<JsonLd data={breadcrumbJsonLd} />
		</>
	);
}
