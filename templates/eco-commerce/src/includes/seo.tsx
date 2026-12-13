import { toAbsoluteUrl, toPagePath, type PageMetadataProps } from '@ecopages/core';

export function Seo({ title, description, url, keywords }: PageMetadataProps) {
	const canonical = url?.startsWith('/') && !url.startsWith('//') ? toAbsoluteUrl(toPagePath(url)) : url;
	return (
		<>
			<title>{title}</title>
			<link rel="icon" type="image/svg+xml" href="/favicon.svg" />
			<meta name="description" content={description} />
			{keywords?.length ? <meta name="keywords" content={keywords.join(',')} /> : null}
			<meta property="og:title" content={title} />
			<meta property="og:description" content={description} />
			<meta name="twitter:title" content={title} />
			<meta name="twitter:description" content={description} />
			{canonical ? <link rel="canonical" href={canonical} /> : null}
		</>
	);
}
