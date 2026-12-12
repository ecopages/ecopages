import { toAbsoluteUrl, type PageMetadataProps } from '@ecopages/core';

const absolute = (path: string) => (URL.canParse(path) ? path : toAbsoluteUrl(path));

export function Seo({
	title,
	description,
	image = '/assets/images/default-og.webp',
	url,
	keywords,
}: PageMetadataProps) {
	return (
		<>
			<title>{title}</title>
			<link rel="icon" type="image/svg+xml" href="/assets/favicon.svg" />
			<meta name="description" content={description} />
			{keywords?.length ? <meta name="keywords" content={keywords.join(',')} /> : null}
			<meta property="og:title" content={title} />
			<meta property="og:description" content={description} />
			<meta property="og:image" content={absolute(image)} />
			<meta name="twitter:title" content={title} />
			<meta name="twitter:description" content={description} />
			{url ? <link rel="canonical" href={absolute(url)} /> : null}
		</>
	);
}
